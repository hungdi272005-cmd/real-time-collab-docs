import { jest } from '@jest/globals';
import { once } from 'node:events';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import Document from '../src/models/Document.js';
import WorkspaceMember from '../src/models/WorkspaceMember.js';
import { setupDocumentConnection } from '../src/utils/readOnlyYjsConnection.js';
import {
  CLOSE_ACCESS_REVOKED,
  CLOSE_ROLE_CHANGED,
  checkDocumentAccess,
  createConnectionRegistry,
  handleAccessChangedRequest,
  signAccessChangedToken,
} from '../src/utils/yjsAccessControl.js';
import { notifyAccessChanged } from '../src/utils/yjsAccessNotifier.js';

const require = createRequire(import.meta.url);
const Y = require('yjs');
const { WebSocket, WebSocketServer } = require('ws');
const { docs, getYDoc } = require('y-websocket/bin/utils');
const encoding = require('lib0/encoding');
const sync = require('y-protocols/sync');

jest.setTimeout(60000);
process.env.MONGOMS_DOWNLOAD_DIR = path.resolve('test-cache/mongodb-binaries');
process.env.JWT_SECRET = 'test-secret';

const ROOM = 'access-test';
const WORKSPACE = 'w1';
const DOCUMENT = 'd1';

let wsServer;
let url;
let roles; // userId -> 'editor' | 'viewer' | undefined (= no access)
let checkAccess;
let registry;
let serverAccess; // userId -> access object returned by setupDocumentConnection
let clients;

const roomText = () => getYDoc(ROOM).getText('text').toString();

const sendInsert = (socket, text) => {
  const draft = new Y.Doc();
  Y.applyUpdate(draft, Y.encodeStateAsUpdate(getYDoc(ROOM)));
  draft.getText('text').insert(0, text);
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, 0);
  sync.writeUpdate(encoder, Y.encodeStateAsUpdate(draft));
  draft.destroy();
  socket.send(encoding.toUint8Array(encoder));
};

const connect = async (userId) => {
  const socket = new WebSocket(`${url}/?user=${userId}`);
  clients.push(socket);
  await once(socket, 'open');
  return socket;
};

// Một ping/pong chứng minh server đã xử lý mọi message gửi trước nó.
const flush = async (socket) => {
  socket.ping();
  await once(socket, 'pong');
};

beforeEach(async () => {
  roles = { alice: 'editor', bob: 'viewer' };
  serverAccess = {};
  clients = [];
  checkAccess = jest.fn(async ({ userId }) =>
    roles[userId] ? { readOnly: roles[userId] === 'viewer' } : null
  );
  registry = createConnectionRegistry({ checkAccess, logger: { error() {} } });
  getYDoc(ROOM).getText('text').insert(0, 'Initial');

  wsServer = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  wsServer.on('connection', (socket, request) => {
    const userId = new URL(request.url, 'http://x').searchParams.get('user');
    const access = setupDocumentConnection(socket, request, {
      docName: ROOM,
      readOnly: roles[userId] === 'viewer',
    });
    serverAccess[userId] = access;
    registry.register(
      socket,
      { workspaceId: WORKSPACE, userId, documentId: DOCUMENT },
      access
    );
  });
  await once(wsServer, 'listening');
  url = `ws://127.0.0.1:${wsServer.address().port}`;
});

afterEach(async () => {
  await Promise.all(
    clients
      .filter((socket) => socket.readyState !== WebSocket.CLOSED)
      .map((socket) => {
        const closed = once(socket, 'close');
        socket.terminate();
        return closed;
      })
  );
  await new Promise((resolve) => wsServer.close(resolve));
  docs.forEach((doc) => doc.destroy());
  docs.clear();
});

test('editor downgraded to viewer stops writing at once and is asked to reconnect', async () => {
  const alice = await connect('alice');
  sendInsert(alice, 'A ');
  await flush(alice);
  expect(roomText()).toBe('A Initial');

  roles.alice = 'viewer';
  const closed = once(alice, 'close');
  expect(
    await registry.revalidate({ workspaceId: WORKSPACE, userId: 'alice' })
  ).toBe(1);
  expect(serverAccess.alice.readOnly).toBe(true);

  const [code] = await closed;
  expect(code).toBe(CLOSE_ROLE_CHANGED);
  expect(roomText()).toBe('A Initial');
});

test('access changes on an open socket are enforced before it closes', async () => {
  const alice = await connect('alice');
  serverAccess.alice.readOnly = true;
  sendInsert(alice, 'Blocked ');
  await flush(alice);
  expect(roomText()).toBe('Initial');

  serverAccess.alice.readOnly = false;
  serverAccess.alice.revoked = true;
  sendInsert(alice, 'Revoked ');
  await flush(alice);
  expect(roomText()).toBe('Initial');
});

test('removed member is disconnected with an access-revoked code', async () => {
  const bob = await connect('bob');
  delete roles.bob;
  const closed = once(bob, 'close');
  await registry.revalidate({ workspaceId: WORKSPACE, userId: 'bob' });
  const [code] = await closed;
  expect(code).toBe(CLOSE_ACCESS_REVOKED);
  expect(serverAccess.bob.revoked).toBe(true);
});

test('viewer promoted to editor reconnects to get write access', async () => {
  const bob = await connect('bob');
  roles.bob = 'editor';
  const closed = once(bob, 'close');
  await registry.revalidate({ workspaceId: WORKSPACE, userId: 'bob' });
  const [code] = await closed;
  expect(code).toBe(CLOSE_ROLE_CHANGED);
  // Không được nâng quyền trên kết nối cũ; chỉ khi kết nối lại.
  expect(serverAccess.bob.readOnly).toBe(true);
});

test('unaffected, filtered-out and unverifiable connections stay open', async () => {
  const alice = await connect('alice');
  const bob = await connect('bob');

  delete roles.bob;
  await registry.revalidate({ workspaceId: WORKSPACE, userId: 'alice' });
  expect(checkAccess).toHaveBeenCalledTimes(1);

  checkAccess.mockRejectedValueOnce(new Error('MongoDB unavailable'));
  expect(await registry.revalidate({ userId: 'bob' })).toBe(0);

  await flush(alice);
  await flush(bob);
  expect(alice.readyState).toBe(WebSocket.OPEN);
  expect(bob.readyState).toBe(WebSocket.OPEN);
  expect(registry.size()).toBe(2);
});

describe('internal access-changed endpoint', () => {
  let httpServer;
  let fakeRegistry;

  beforeEach(async () => {
    fakeRegistry = { revalidate: jest.fn(async () => 1) };
    httpServer = http.createServer((request, response) =>
      handleAccessChangedRequest(request, response, fakeRegistry)
    );
    httpServer.listen(0, '127.0.0.1');
    await once(httpServer, 'listening');
    process.env.YJS_INTERNAL_URL = `http://127.0.0.1:${httpServer.address().port}`;
  });

  afterEach(async () => {
    delete process.env.YJS_INTERNAL_URL;
    await new Promise((resolve) => httpServer.close(resolve));
  });

  test('API notification triggers a recheck scoped to the change', async () => {
    const userId = new mongoose.Types.ObjectId();
    await notifyAccessChanged({ workspaceId: 'w1', userId });
    expect(fakeRegistry.revalidate).toHaveBeenCalledWith({
      workspaceId: 'w1',
      userId: String(userId),
      documentId: undefined,
    });
  });

  test('rejects requests without a valid internal token', async () => {
    const post = (headers) =>
      fetch(`${process.env.YJS_INTERNAL_URL}/internal/access-changed`, {
        method: 'POST',
        headers,
      });
    expect((await post({})).status).toBe(401);
    const wrongPurpose = signAccessChangedToken({ purpose: 'other' });
    expect(
      (await post({ Authorization: `Bearer ${wrongPurpose}` })).status
    ).toBe(400);
    expect(fakeRegistry.revalidate).not.toHaveBeenCalled();
  });

  test('notifier never throws when the Yjs server is unreachable', async () => {
    process.env.YJS_INTERNAL_URL = 'http://127.0.0.1:1';
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    await expect(
      notifyAccessChanged({ workspaceId: 'w1' })
    ).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe('checkDocumentAccess', () => {
  let mongoServer;

  beforeAll(async () => {
    if (process.env.TEST_MONGODB_URI) {
      await mongoose.connect(process.env.TEST_MONGODB_URI);
    } else {
      mongoServer = await MongoMemoryServer.create();
      await mongoose.connect(mongoServer.getUri());
    }
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongoServer) await mongoServer.stop();
  });

  test('reflects current role, removal and document deletion', async () => {
    await Promise.all([
      Document.deleteMany({}),
      WorkspaceMember.deleteMany({}),
    ]);
    const workspaceId = new mongoose.Types.ObjectId();
    const userId = new mongoose.Types.ObjectId();
    const document = await Document.create({
      workspaceId,
      createdBy: userId,
      title: 'Access',
    });
    const membership = await WorkspaceMember.create({
      workspaceId,
      userId,
      role: 'editor',
    });
    const identity = { workspaceId, userId, documentId: document._id };

    expect(await checkDocumentAccess(identity)).toEqual({ readOnly: false });

    membership.role = 'viewer';
    await membership.save();
    expect(await checkDocumentAccess(identity)).toEqual({ readOnly: true });

    membership.isActive = false;
    await membership.save();
    expect(await checkDocumentAccess(identity)).toBeNull();

    membership.isActive = true;
    await membership.save();
    document.isDeleted = true;
    await document.save();
    expect(await checkDocumentAccess(identity)).toBeNull();
  });
});
