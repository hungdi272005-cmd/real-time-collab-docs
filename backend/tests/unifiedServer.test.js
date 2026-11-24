import { jest } from '@jest/globals';
import { createRequire } from 'node:module';
import { once } from 'node:events';
import request from 'supertest';
import mongoose from 'mongoose';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { io as connectChat } from 'socket.io-client';
import { createUnifiedServer } from '../src/unifiedServer.js';
import { getRealtimeAccess } from '../src/services/realtimeAuthorization.js';
import User from '../src/models/User.js';
import Workspace from '../src/models/Workspace.js';
import WorkspaceMember from '../src/models/WorkspaceMember.js';
import Document from '../src/models/Document.js';
import DocumentState from '../src/models/DocumentState.js';
import DocumentUpdate from '../src/models/DocumentUpdate.js';
import DocumentTab from '../src/models/DocumentTab.js';
import Message from '../src/models/Message.js';

const require = createRequire(import.meta.url);
const Y = require('yjs');
const { WebsocketProvider } = require('y-websocket');
const { WebSocket } = require('ws');
const { readVarString } = require('lib0/decoding');
jest.setTimeout(60000);
let mongo;
let instance;
let base;
let workspace;
let doc;
let users;
let passwordHash;
let mongoUri;
const password = 'Unified@123';
const clients = [];
const chats = [];
const waitUntil = async (check) => {
  const until = Date.now() + 10000;
  while (!check()) {
    if (Date.now() > until)
      throw new Error('Timed out waiting for unified server');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
};
const start = async (options) => {
  instance = createUnifiedServer({
    chatOptions: { sweepIntervalMs: 50 },
    ...options,
  });
  instance.server.listen(0, '127.0.0.1');
  await once(instance.server, 'listening');
  base = `http://127.0.0.1:${instance.server.address().port}`;
};
const api = () => request(base);
const ticket = async (role = 'owner', tabId) => {
  const response = await api()
    .post(`/api/workspaces/${workspace._id}/documents/${doc._id}/yjs-ticket`)
    .set('Authorization', `Bearer ${users[role].token}`)
    .send(tabId ? { tabId } : undefined)
    .expect(200);
  return response.body.ticket;
};
const yjs = async (role = 'owner', tabId) => {
  const state = new Y.Doc();
  const provider = new WebsocketProvider(
    base.replace('http:', 'ws:') + '/yjs',
    tabId ? `document:${doc._id}:tab:${tabId}` : `document:${doc._id}`,
    state,
    {
      connect: false,
      disableBc: true,
      WebSocketPolyfill: WebSocket,
      params: { ticket: await ticket(role, tabId) },
    }
  );
  const statuses = [];
  const errors = [];
  const tabEvents = [];
  const closes = [];
  provider.messageHandlers[4] = (_encoder, decoder) =>
    statuses.push(JSON.parse(readVarString(decoder)));
  provider.messageHandlers[5] = (_encoder, decoder) =>
    tabEvents.push(JSON.parse(readVarString(decoder)));
  provider.on('connection-error', (error) => errors.push(error));
  provider.on('connection-close', (event) =>
    closes.push({ code: event?.code, reason: String(event?.reason || '') })
  );
  const client = { provider, state, statuses, errors, tabEvents, closes };
  clients.push(client);
  provider.connect();
  await waitUntil(() => provider.synced && statuses.length > 0);
  return client;
};
const text = (client) => client.state.getXmlFragment('prosemirror').toString();
const saved = (client) =>
  client.statuses.at(-1)?.status === 'saved' &&
  Y.equalSnapshots(
    Y.decodeSnapshot(Buffer.from(client.statuses.at(-1).checkpoint, 'base64')),
    Y.snapshot(client.state)
  );
const chat = async (role, transports) => {
  const socket = connectChat(base, {
    auth: { token: users[role].token },
    transports,
    reconnection: false,
    forceNew: true,
  });
  chats.push(socket);
  const messages = [];
  socket.on('chat:message', (message) => messages.push(message));
  await once(socket, 'connect');
  expect(
    await socket
      .timeout(5000)
      .emitWithAck('chat:join', { workspaceId: String(workspace._id) })
  ).toEqual({ ok: true });
  return { socket, messages };
};
const rejected = (path) =>
  new Promise((resolve, reject) => {
    const socket = new WebSocket(base.replace('http:', 'ws:') + path, {
      handshakeTimeout: 5000,
    });
    socket.on('error', () => {});
    socket.once('open', () => {
      socket.terminate();
      reject(new Error('Unexpectedly accepted invalid upgrade'));
    });
    socket.once('unexpected-response', (_req, response) => {
      response.resume();
      socket.terminate();
      resolve(response.statusCode);
    });
  });
beforeAll(async () => {
  process.env.JWT_SECRET = 'unified-server-test-secret';
  if (process.env.TEST_MONGODB_URI)
    await mongoose.connect(process.env.TEST_MONGODB_URI);
  else {
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
  }
  mongoUri = process.env.TEST_MONGODB_URI || mongo.getUri();
  passwordHash = await bcrypt.hash(password, 10);
  await Message.init();
});
beforeEach(async () => {
  await Promise.all([
    User.deleteMany({}),
    Workspace.deleteMany({}),
    WorkspaceMember.deleteMany({}),
    Document.deleteMany({}),
    DocumentState.deleteMany({}),
    DocumentUpdate.deleteMany({}),
    DocumentTab.deleteMany({}),
    Message.deleteMany({}),
  ]);
  users = {};
  for (const role of ['owner', 'viewer', 'stranger']) {
    const user = await User.create({
      name: role,
      email: `${role}@unified.test`,
      passwordHash,
    });
    users[role] = {
      id: String(user._id),
      token: jwt.sign(
        { userId: String(user._id), sessionVersion: 0 },
        process.env.JWT_SECRET,
        { expiresIn: '1h' }
      ),
    };
  }
  workspace = await Workspace.create({
    name: 'Unified test',
    ownerId: users.owner.id,
  });
  await WorkspaceMember.create(
    ['owner', 'viewer'].map((role) => ({
      workspaceId: workspace._id,
      userId: users[role].id,
      role,
    }))
  );
  doc = await Document.create({
    title: 'Unified doc',
    workspaceId: workspace._id,
    createdBy: users.owner.id,
    content: {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'Initial content' }],
        },
      ],
    },
  });
});
afterEach(async () => {
  chats.splice(0).forEach((socket) => socket.disconnect());
  clients.splice(0).forEach(({ provider, state }) => {
    provider.destroy();
    state.destroy();
  });
  if (instance) await instance.close();
  instance = undefined;
  jest.restoreAllMocks();
});
afterAll(async () => {
  await mongoose.disconnect();
  if (mongo) await mongo.stop();
});

test('health, login and document APIs are served on the one listening port', async () => {
  await start();
  await api().get('/health').expect(200, { status: 'ok' });
  const login = await api()
    .post('/api/auth/login')
    .send({ email: 'owner@unified.test', password })
    .expect(200);
  await api()
    .get(`/api/workspaces/${workspace._id}/documents`)
    .set('Authorization', `Bearer ${login.body.token}`)
    .expect(200);
  const claims = jwt.decode(await ticket());
  expect(claims.documentId).toBe(String(doc._id));
});

test('Socket.IO WebSocket, polling upgrade, Yjs updates and presence coexist on one port', async () => {
  await start();
  const first = await chat('owner', ['websocket']);
  const second = await chat('viewer', ['polling', 'websocket']);
  await waitUntil(() => second.socket.io.engine.transport.name === 'websocket');
  const writer = await yjs();
  const reader = await yjs('viewer');
  writer.state
    .getXmlFragment('prosemirror')
    .get(0)
    .get(0)
    .insert(0, 'Together ');
  writer.provider.awareness.setLocalStateField('user', {
    name: 'Owner presence',
  });
  const reply = await first.socket.timeout(5000).emitWithAck('chat:send', {
    workspaceId: String(workspace._id),
    content: 'Hello from shared port',
    clientId: 'unified-message-0001',
  });
  expect(reply.ok).toBe(true);
  await waitUntil(() => text(reader) === text(writer) && saved(writer));
  await waitUntil(
    () => first.messages.length === 1 && second.messages.length === 1
  );
  await waitUntil(() =>
    [...reader.provider.awareness.getStates().values()].some(
      (state) => state.user?.name === 'Owner presence'
    )
  );
  expect(writer.errors).toHaveLength(0);
  expect(await Message.countDocuments()).toBe(1);
});

test('slow Yjs authorization is not killed by the Engine.IO unmatched-upgrade timer', async () => {
  let delayed = false;
  await start({
    yjsOptions: {
      authorize: async (identity) => {
        if (!delayed) {
          delayed = true;
          await new Promise((resolve) => setTimeout(resolve, 1300));
        }
        return getRealtimeAccess(identity);
      },
    },
  });
  const client = await yjs();
  expect(client.errors).toHaveLength(0);
  expect(text(client)).toContain('Initial content');
});

test('upgrade routing rejects unknown paths, malformed rooms, missing or expired/wrong tickets', async () => {
  await start();
  const path = `/yjs/document:${doc._id}`;
  expect(await rejected(`/document:${doc._id}`)).toBe(404);
  expect(await rejected('/yjs/')).toBe(400);
  expect(await rejected('/yjs/%ZZ')).toBe(400);
  expect(await rejected(path)).toBe(403);
  const wrong = jwt.sign(
    {
      purpose: 'yjs-connect',
      documentId: String(new mongoose.Types.ObjectId()),
      workspaceId: String(workspace._id),
    },
    process.env.JWT_SECRET,
    {
      subject: users.owner.id,
      audience: 'yjs-websocket',
      issuer: 'collab-backend',
      expiresIn: 60,
    }
  );
  expect(await rejected(path + '?ticket=' + wrong)).toBe(403);
  const expired = jwt.sign(
    {
      purpose: 'yjs-connect',
      documentId: String(doc._id),
      workspaceId: String(workspace._id),
    },
    process.env.JWT_SECRET,
    {
      subject: users.owner.id,
      audience: 'yjs-websocket',
      issuer: 'collab-backend',
      expiresIn: -1,
    }
  );
  expect(await rejected(path + '?ticket=' + expired)).toBe(403);
  const strangerTicket = jwt.sign(
    {
      purpose: 'yjs-connect',
      documentId: String(doc._id),
      workspaceId: String(workspace._id),
    },
    process.env.JWT_SECRET,
    {
      subject: users.stranger.id,
      audience: 'yjs-websocket',
      issuer: 'collab-backend',
      expiresIn: 60,
    }
  );
  expect(await rejected(path + '?ticket=' + strangerTicket)).toBe(403);
});

test('viewers can chat but their forged Yjs content never reaches other clients', async () => {
  await start();
  const reader = await yjs('viewer');
  reader.state.getXmlFragment('prosemirror').get(0).get(0).insert(0, 'FORGED ');
  const viewerChat = await chat('viewer', ['websocket']);
  expect(
    (
      await viewerChat.socket.timeout(5000).emitWithAck('chat:send', {
        workspaceId: String(workspace._id),
        content: 'Allowed viewer chat',
        clientId: 'unified-viewer-0001',
      })
    ).ok
  ).toBe(true);
  const fresh = await yjs();
  expect(text(fresh)).toContain('Initial content');
  expect(text(fresh)).not.toContain('FORGED');
});

test('password changes revoke both protocols and the API on the shared server', async () => {
  await start();
  const writer = await yjs();
  const ownerChat = await chat('owner', ['websocket']);
  const closed = [];
  writer.provider.shouldConnect = false;
  writer.provider.on('connection-close', (event) => closed.push(event));
  await api()
    .post('/api/auth/change-password')
    .set('Authorization', `Bearer ${users.owner.token}`)
    .send({ currentPassword: password, newPassword: 'Updated@123' })
    .expect(200);
  await waitUntil(() => !ownerChat.socket.connected && closed.length > 0);
  expect(closed[0].code).toBe(4003);
  expect(closed[0].reason).toBe('session-revoked');
  await api()
    .get('/api/workspaces')
    .set('Authorization', `Bearer ${users.owner.token}`)
    .expect(401);
});

test('shutdown finishes an accepted chat write before resolving and preserves document snapshot', async () => {
  await start();
  const writer = await yjs();
  const ownerChat = await chat('owner', ['websocket']);
  writer.state
    .getXmlFragment('prosemirror')
    .get(0)
    .get(0)
    .insert(0, 'Before stop ');
  await waitUntil(() => saved(writer));
  const original = Message.create.bind(Message);
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  let writing = false;
  const spy = jest
    .spyOn(Message, 'create')
    .mockImplementationOnce(async (...args) => {
      writing = true;
      await gate;
      return original(...args);
    });
  try {
    const sent = ownerChat.socket
      .timeout(5000)
      .emitWithAck('chat:send', {
        workspaceId: String(workspace._id),
        content: 'Accepted before shutdown',
        clientId: 'unified-close-0001',
      })
      .catch(() => {});
    await waitUntil(() => writing);
    writer.provider.shouldConnect = false;
    const closing = instance.close();
    expect(instance.close()).toBe(closing);
    await api().get('/health').expect(503, { status: 'unavailable' });
    release();
    await closing;
    await sent;
    expect(
      await Message.countDocuments({ content: 'Accepted before shutdown' })
    ).toBe(1);
    expect(
      (await Document.findById(doc._id)).content.content[0].content[0].text
    ).toContain('Before stop');
    const snapshot = await DocumentState.findOne({ documentId: doc._id });
    expect(snapshot.snapshot.length).toBeGreaterThan(0);
    await start();
    const restored = await yjs();
    expect(text(restored)).toContain('Before stop');
  } finally {
    release();
    spy.mockRestore();
  }
});

test('health check is unavailable when Mongo disconnects', async () => {
  await start();
  try {
    await mongoose.disconnect();
    await api().get('/health').expect(503, { status: 'unavailable' });
  } finally {
    await mongoose.connect(mongoUri);
  }
  await api().get('/health').expect(200, { status: 'ok' });
});

test('each tab is a separate room; deleting a tab notifies and closes only its room', async () => {
  await start();
  const tabs = `/api/workspaces/${workspace._id}/documents/${doc._id}/tabs`;
  const created = await api()
    .post(tabs)
    .set('Authorization', `Bearer ${users.owner.token}`)
    .send({ title: 'Second' })
    .expect(201);
  const tabId = created.body.tab._id;
  const main = await yjs();
  const second = await yjs('owner', tabId);
  const reader = await yjs('viewer', tabId);
  expect(text(second)).not.toContain('Initial content');

  const paragraph = new Y.XmlElement('paragraph');
  paragraph.insert(0, [new Y.XmlText('Only in second tab')]);
  second.state.getXmlFragment('prosemirror').insert(0, [paragraph]);
  await waitUntil(() => saved(second) && text(reader).includes('Only in'));
  expect(text(main)).not.toContain('Only in second tab');

  // Vé của tab này không mở được phòng của tab khác.
  const secondTicket = await ticket('owner', tabId);
  expect(
    await rejected(`/yjs/document:${doc._id}?ticket=${secondTicket}`)
  ).toBe(403);

  main.provider.shouldConnect = false;
  second.provider.shouldConnect = false;
  reader.provider.shouldConnect = false;
  await api()
    .delete(`${tabs}/${tabId}`)
    .set('Authorization', `Bearer ${users.owner.token}`)
    .expect(200);
  await waitUntil(
    () =>
      main.tabEvents.length > 0 &&
      second.closes.length > 0 &&
      reader.closes.length > 0
  );
  expect(main.tabEvents.at(-1)).toEqual({ version: 1, deletedTabId: tabId });
  expect(second.closes[0]).toEqual({ code: 4004, reason: 'tab-deleted' });
  expect(reader.closes[0]).toEqual({ code: 4004, reason: 'tab-deleted' });
  expect(main.closes).toHaveLength(0);
  expect(main.provider.wsconnected).toBe(true);
  expect(
    await rejected(
      `/yjs/document:${doc._id}:tab:${tabId}?ticket=${secondTicket}`
    )
  ).toBe(403);
  const stored = await DocumentTab.findById(tabId);
  expect(JSON.stringify(stored.content)).toContain('Only in second tab');
});
