import { jest } from '@jest/globals';
import http from 'node:http';
import path from 'node:path';
import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { io as connect } from 'socket.io-client';
import app from '../src/app.js';
import { attachChatSocket } from '../src/socket/chatSocket.js';
import Message from '../src/models/Message.js';
import User from '../src/models/User.js';
import Workspace from '../src/models/Workspace.js';
import WorkspaceMember from '../src/models/WorkspaceMember.js';
import Activity from '../src/models/Activity.js';

jest.setTimeout(60000);
process.env.MONGOMS_DOWNLOAD_DIR = path.resolve('test-cache/mongodb-binaries');

let mongoServer;
let server;
let chat;
let url;
let workspaceId;
const users = {};
const sockets = [];

const register = async (key) => {
  const credentials = {
    name: `Chat ${key}`,
    email: `chat.${key}@example.com`,
    password: 'Chat@1234',
  };
  await request(app).post('/api/auth/register').send(credentials).expect(201);
  const login = await request(app).post('/api/auth/login').send(credentials);
  const user = await User.findOne({ email: credentials.email });
  users[key] = { id: user._id.toString(), token: login.body.token };
};

const api = (method, route, key) =>
  request(app)
    [method](`/api/workspaces/${workspaceId}${route}`)
    .set('Authorization', `Bearer ${users[key].token}`);

const openSocket = (token) =>
  new Promise((resolve, reject) => {
    const socket = connect(url, {
      auth: { token },
      transports: ['websocket'],
      reconnection: false,
    });
    sockets.push(socket);
    socket.received = [];
    socket.revoked = [];
    socket.on('chat:message', (message) => socket.received.push(message));
    socket.on('chat:revoked', (info) => socket.revoked.push(info));
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', reject);
  });

const emit = (socket, event, payload) =>
  socket.timeout(5000).emitWithAck(event, payload);

const joined = async (key) => {
  const socket = await openSocket(users[key].token);
  expect(await emit(socket, 'chat:join', { workspaceId })).toEqual({
    ok: true,
  });
  return socket;
};

const waitUntil = async (condition) => {
  const deadline = Date.now() + 5000;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error('Timed out waiting');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
};

const send = (socket, content, clientId) =>
  emit(socket, 'chat:send', { workspaceId, content, clientId });

beforeAll(async () => {
  process.env.JWT_SECRET = 'test-secret';
  if (process.env.TEST_MONGODB_URI) {
    await mongoose.connect(process.env.TEST_MONGODB_URI);
  } else {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
  }
  await Promise.all([User.deleteMany({ email: /^chat\./ }), Message.init()]);
  for (const key of ['owner', 'member', 'outsider']) await register(key);

  server = http.createServer(app);
  chat = attachChatSocket(server, {
    sweepIntervalMs: 50,
    rateLimit: { limit: 8, windowMs: 60000 },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  url = `http://127.0.0.1:${server.address().port}`;
});

beforeEach(async () => {
  await Promise.all([
    Activity.deleteMany({}),
    Message.deleteMany({}),
    WorkspaceMember.deleteMany({}),
    Workspace.deleteMany({}),
  ]);
  const created = await request(app)
    .post('/api/workspaces')
    .set('Authorization', `Bearer ${users.owner.token}`)
    .send({ name: 'Chat Workspace' });
  workspaceId = created.body.workspace._id;
  await api('post', '/members', 'owner')
    .send({ userId: users.member.id })
    .expect(201);
});

afterEach(() => {
  sockets.splice(0).forEach((socket) => socket.disconnect());
});

afterAll(async () => {
  await chat.close();
  await mongoose.disconnect();
  if (mongoServer) await mongoServer.stop();
});

describe('Chat history API', () => {
  const seed = (count) =>
    Message.insertMany(
      Array.from({ length: count }, (_value, index) => ({
        workspaceId,
        userId: users.owner.id,
        content: `m${index}`,
      }))
    );
  const contents = (response) =>
    response.body.messages.map((message) => message.content);

  test('only active members can read history', async () => {
    await seed(1);
    await request(app)
      .get(`/api/workspaces/${workspaceId}/messages`)
      .expect(401);
    await api('get', '/messages', 'outsider').expect(403);

    const response = await api('get', '/messages', 'member').expect(200);
    expect(response.body.messages).toHaveLength(1);
    expect(response.body.messages[0]).toMatchObject({
      workspaceId,
      content: 'm0',
      user: { id: users.owner.id, name: 'Chat owner' },
    });

    await api('delete', `/members/${users.member.id}`, 'owner').expect(200);
    await api('get', '/messages', 'member').expect(403);
  });

  test('pages backwards with before and forwards with after', async () => {
    await seed(7);

    const latest = await api('get', '/messages?limit=3', 'member').expect(200);
    expect(contents(latest)).toEqual(['m4', 'm5', 'm6']);
    expect(latest.body.hasMore).toBe(true);

    const older = await api(
      'get',
      `/messages?limit=5&before=${latest.body.messages[0].id}`,
      'member'
    ).expect(200);
    expect(contents(older)).toEqual(['m0', 'm1', 'm2', 'm3']);
    expect(older.body.hasMore).toBe(false);

    const newer = await api(
      'get',
      `/messages?limit=2&after=${older.body.messages[1].id}`,
      'member'
    ).expect(200);
    expect(contents(newer)).toEqual(['m2', 'm3']);
    expect(newer.body.hasMore).toBe(true);
  });

  test('does not return messages of another workspace', async () => {
    await Message.create({
      workspaceId: new mongoose.Types.ObjectId(),
      userId: users.owner.id,
      content: 'other',
    });
    const response = await api('get', '/messages', 'owner').expect(200);
    expect(response.body).toMatchObject({ messages: [], hasMore: false });
  });

  test.each([
    'before=abc',
    'after[$gt]=',
    'limit=0',
    'limit=abc',
    `before=${'a'.repeat(24)}&after=${'b'.repeat(24)}`,
  ])('rejects invalid query %s', async (query) => {
    await api('get', `/messages?${query}`, 'owner').expect(400);
  });

  test('caps the page size', async () => {
    await seed(101);
    const response = await api('get', '/messages?limit=500', 'owner');
    expect(response.body.messages).toHaveLength(100);
  });
});

describe('Chat socket', () => {
  test('rejects connections without a valid token', async () => {
    await expect(openSocket(undefined)).rejects.toThrow('unauthorized');
    await expect(openSocket('not-a-token')).rejects.toThrow('unauthorized');
  });

  test('delivers a message to every member in the room and stores it', async () => {
    const owner = await joined('owner');
    const member = await joined('member');

    const reply = await send(owner, '  xin chào  ', 'client-0001');
    expect(reply).toMatchObject({
      ok: true,
      message: {
        workspaceId,
        content: 'xin chào',
        clientId: 'client-0001',
        user: { id: users.owner.id, name: 'Chat owner' },
      },
    });

    await waitUntil(() => member.received.length && owner.received.length);
    expect(member.received).toEqual([reply.message]);
    expect(owner.received).toEqual([reply.message]);

    const history = await api('get', '/messages', 'member').expect(200);
    expect(history.body.messages).toEqual([reply.message]);
  });

  test('viewers can send messages', async () => {
    const member = await joined('member');
    expect(await send(member, 'từ viewer', 'client-0002')).toMatchObject({
      ok: true,
    });
  });

  test('non-members cannot join, send or receive', async () => {
    const outsider = await openSocket(users.outsider.token);
    expect(await emit(outsider, 'chat:join', { workspaceId })).toMatchObject({
      ok: false,
      code: 'forbidden',
    });
    expect(await send(outsider, 'hello', 'client-0003')).toMatchObject({
      ok: false,
      code: 'forbidden',
    });

    const owner = await joined('owner');
    await send(owner, 'bí mật', 'client-0004');
    await waitUntil(() => owner.received.length === 1);
    expect(outsider.received).toEqual([]);
    expect(await Message.countDocuments()).toBe(1);
  });

  test('rejects malformed payloads', async () => {
    const owner = await joined('owner');
    const invalid = [
      ['', 'client-0005'],
      ['   ', 'client-0005'],
      [{ $ne: null }, 'client-0005'],
      ['a'.repeat(2001), 'client-0005'],
      ['hello', undefined],
      ['hello', 'short'],
      ['hello', { $ne: null }],
    ];
    for (const [content, clientId] of invalid) {
      expect(await send(owner, content, clientId)).toMatchObject({
        ok: false,
        code: 'invalid',
      });
    }
    for (const payload of [undefined, {}, { workspaceId: { $ne: null } }]) {
      expect(await emit(owner, 'chat:send', payload)).toMatchObject({
        ok: false,
      });
    }
    expect(await Message.countDocuments()).toBe(0);
  });

  test('resending the same clientId stores and broadcasts one message', async () => {
    const owner = await joined('owner');
    const member = await joined('member');

    const [first, second] = await Promise.all([
      send(owner, 'một lần', 'client-0006'),
      send(owner, 'một lần', 'client-0006'),
    ]);
    const third = await send(owner, 'một lần', 'client-0006');

    expect(first.ok && second.ok && third.ok).toBe(true);
    expect(second.message.id).toBe(first.message.id);
    expect(third.message.id).toBe(first.message.id);
    expect(await Message.countDocuments()).toBe(1);

    // Một tin khác đi sau cho biết không còn bản phát trùng nào đang chờ.
    await send(owner, 'kết thúc', 'client-0007');
    await waitUntil(() => member.received.at(-1)?.content === 'kết thúc');
    expect(member.received).toHaveLength(2);

    // Cùng clientId nhưng của người khác là một tin nhắn khác.
    const other = await send(member, 'của tôi', 'client-0006');
    expect(other.message.id).not.toBe(first.message.id);
  });

  test('overlapping room checks revoke a removed member only once', async () => {
    const owner = await joined('owner');
    const member = await joined('member');
    const serverMember = chat.io.sockets.sockets.get(member.id);
    const emitEvent = jest.spyOn(serverMember, 'emit');
    const originalExec = mongoose.Query.prototype.exec;
    let pending = 0;
    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    const exec = jest
      .spyOn(mongoose.Query.prototype, 'exec')
      .mockImplementation(async function (...args) {
        const filter = this.getFilter();
        if (
          this.model === WorkspaceMember &&
          this.op === 'find' &&
          filter.userId?.$in?.length === 2
        ) {
          pending += 1;
          if (pending === 2) release();
          await gate;
        }
        return originalExec.apply(this, args);
      });
    try {
      await api('delete', `/members/${users.member.id}`, 'owner').expect(200);
      const results = await Promise.all([
        send(owner, 'first after removal', 'race-message-0001'),
        send(owner, 'second after removal', 'race-message-0002'),
      ]);
      expect(results.every((result) => result.ok)).toBe(true);
      await waitUntil(() => owner.received.length === 2);
      await waitUntil(() => member.revoked.length >= 1);
      expect(pending).toBeGreaterThanOrEqual(2);
      expect(
        emitEvent.mock.calls.filter(([event]) => event === 'chat:revoked')
      ).toEqual([['chat:revoked', { workspaceId }]]);
      expect(member.revoked).toEqual([{ workspaceId }]);
      expect(member.received).toEqual([]);
      expect(
        await send(member, 'forbidden', 'race-message-0003')
      ).toMatchObject({ ok: false, code: 'forbidden' });
    } finally {
      release();
      exec.mockRestore();
      emitEvent.mockRestore();
    }
  });

  test('a removed member stops receiving and cannot send', async () => {
    const owner = await joined('owner');
    const member = await joined('member');

    await api('delete', `/members/${users.member.id}`, 'owner').expect(200);
    // Gửi ngay, trước khi chu kỳ kiểm tra kịp chạy.
    await send(owner, 'sau khi xoá', 'client-0008');
    await waitUntil(() => owner.received.length === 1);
    await waitUntil(() => member.revoked.length === 1);
    expect(member.revoked).toEqual([{ workspaceId }]);
    expect(member.received).toEqual([]);

    expect(await send(member, 'vẫn gửi', 'client-0009')).toMatchObject({
      ok: false,
      code: 'forbidden',
    });
    expect(await emit(member, 'chat:join', { workspaceId })).toMatchObject({
      ok: false,
      code: 'forbidden',
    });
    expect(await Message.countDocuments()).toBe(1);
  });

  test('an idle removed member is told that access was revoked', async () => {
    const member = await joined('member');
    await api('delete', `/members/${users.member.id}`, 'owner').expect(200);
    await waitUntil(() => member.revoked.length === 1);
  });

  test('limits how fast one connection can send', async () => {
    const owner = await joined('owner');
    for (let index = 0; index < 8; index++) {
      expect(await send(owner, 'spam', `client-10${index}0`)).toMatchObject({
        ok: true,
      });
    }
    expect(await send(owner, 'spam', 'client-1060')).toMatchObject({
      ok: false,
      code: 'rate-limited',
    });
    expect(await Message.countDocuments()).toBe(8);
  });
});
