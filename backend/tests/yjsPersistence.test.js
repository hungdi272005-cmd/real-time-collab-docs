import { jest } from '@jest/globals';
import { createRequire } from 'node:module';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import Document from '../src/models/Document.js';
import DocumentState from '../src/models/DocumentState.js';
import DocumentUpdate from '../src/models/DocumentUpdate.js';
import WorkspaceMember from '../src/models/WorkspaceMember.js';
import Workspace from '../src/models/Workspace.js';
import User from '../src/models/User.js';
import { createRealtimeConnection } from '../../frontend/src/pages/Editor/realtimeConnection.js';

const require = createRequire(import.meta.url);
const Y = require('yjs');
const { WebsocketProvider } = require('y-websocket');
const { WebSocket } = require('ws');
const { readVarString } = require('lib0/decoding');
const { yDocToProsemirrorJSON } = require('y-prosemirror');
jest.setTimeout(60000);
process.env.MONGOMS_DOWNLOAD_DIR = path.resolve('test-cache/mongodb-binaries');
let mongoServer;
let mongoUri;
let documentId;
let workspaceId;
let userId;
let children;
let clients;
const secret = 'persistence-integration-test';

const waitUntil = async (condition) => {
  const deadline = Date.now() + 10000;
  while (!condition()) {
    if (Date.now() > deadline)
      throw new Error('Timed out waiting for Yjs server');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
};
const startServer = async (requestedPort = 0) => {
  const reservation = net.createServer();
  reservation.listen(requestedPort, '127.0.0.1');
  await once(reservation, 'listening');
  const port = reservation.address().port;
  await new Promise((resolve) => reservation.close(resolve));
  const child = fork(
    fileURLToPath(new URL('./unifiedServer.fixture.js', import.meta.url)),
    [],
    {
      env: {
        ...process.env,
        JWT_SECRET: secret,
        MONGODB_URI: mongoUri,
        HOST: '127.0.0.1',
        PORT: String(port),
      },
      silent: true,
      execArgv: [],
    }
  );
  children.push(child);
  let output = '';
  child.stdout.on('data', (data) => {
    output += data.toString();
  });
  child.stderr.on('data', (data) => {
    output += data.toString();
  });
  await waitUntil(() => {
    if (child.exitCode !== null) throw new Error(output);
    return output.includes('Unified API/chat/Yjs server listening');
  });
  return { child, port };
};
const connect = async (port, subject = userId, role = 'owner') => {
  await User.updateOne(
    { _id: subject },
    {
      $setOnInsert: { name: 'Realtime test', email: `${subject}@test.invalid` },
    },
    { upsert: true }
  );
  const doc = new Y.Doc();
  const ticket = jwt.sign(
    { purpose: 'yjs-connect', workspaceId, documentId, role },
    secret,
    {
      subject,
      audience: 'yjs-websocket',
      issuer: 'collab-backend',
      expiresIn: '60s',
    }
  );
  const provider = new WebsocketProvider(
    `ws://127.0.0.1:${port}/yjs`,
    `document:${documentId}`,
    doc,
    {
      connect: false,
      maxBackoffTime: 50,
      disableBc: true,
      WebSocketPolyfill: WebSocket,
      params: { ticket },
    }
  );
  const statuses = [];
  provider.messageHandlers[4] = (_encoder, decoder) =>
    statuses.push(JSON.parse(readVarString(decoder)));
  provider.connect();
  const client = { doc, provider, statuses };
  clients.push(client);
  await waitUntil(() => provider.synced && statuses.length > 0);
  return client;
};
const saved = (client) =>
  client.statuses.at(-1)?.status === 'saved' &&
  Y.equalSnapshots(
    Y.decodeSnapshot(Buffer.from(client.statuses.at(-1).checkpoint, 'base64')),
    Y.snapshot(client.doc)
  );

beforeAll(async () => {
  mongoUri = process.env.TEST_MONGODB_URI;
  if (!mongoUri) {
    mongoServer = await MongoMemoryServer.create();
    mongoUri = mongoServer.getUri();
  }
  await mongoose.connect(mongoUri);
});
beforeEach(async () => {
  children = [];
  clients = [];
  workspaceId = String(new mongoose.Types.ObjectId());
  userId = String(new mongoose.Types.ObjectId());
  await Workspace.create({
    _id: workspaceId,
    name: 'Realtime test workspace',
    ownerId: userId,
  });
  await WorkspaceMember.create({ workspaceId, userId, role: 'owner' });
  const document = await Document.create({
    workspaceId,
    createdBy: userId,
    title: 'Restart test',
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
  documentId = String(document._id);
});
afterEach(async () => {
  clients.forEach(({ provider, doc }) => {
    provider.destroy();
    doc.destroy();
  });
  for (const child of children) {
    if (child.exitCode === null && child.signalCode === null) {
      const closed = once(child, 'exit');
      child.kill('SIGKILL');
      await closed;
    }
  }
  await Promise.all([
    Document.deleteOne({ _id: documentId }),
    DocumentState.deleteMany({ documentId }),
    DocumentUpdate.deleteMany({ documentId }),
    WorkspaceMember.deleteMany({ workspaceId }),
    Workspace.deleteOne({ _id: workspaceId }),
  ]);
});
afterAll(async () => {
  await mongoose.disconnect();
  if (mongoServer) await mongoServer.stop();
});

test('a confirmed edit and delete survive an abrupt Yjs process restart', async () => {
  const { child, port } = await startServer();
  const client = await connect(port);
  const paragraph = client.doc.getXmlFragment('prosemirror').get(0);
  paragraph.get(0).insert(0, 'Persisted ');
  paragraph.get(0).delete(12, 3);
  await waitUntil(() => saved(client));
  const expected = client.doc.getXmlFragment('prosemirror').toString();
  expect(await DocumentUpdate.countDocuments({ documentId })).toBeGreaterThan(
    0
  );
  client.provider.shouldConnect = false;
  const exited = once(child, 'exit');
  child.kill('SIGKILL');
  await exited;
  client.provider.destroy();
  const restarted = await startServer();
  const restored = await connect(restarted.port);
  await waitUntil(() => saved(restored));
  expect(restored.doc.getXmlFragment('prosemirror').toString()).toBe(expected);
});

test('two editors update table cells and column widths, then reopen the saved table', async () => {
  const cell = (type, text, attrs = {}) => ({
    type,
    attrs: { colspan: 1, rowspan: 1, colwidth: null, ...attrs },
    content: [
      {
        type: 'paragraph',
        content: [{ type: 'text', text }],
      },
    ],
  });
  await Document.updateOne(
    { _id: documentId },
    {
      content: {
        type: 'doc',
        content: [
          {
            type: 'table',
            content: [
              {
                type: 'tableRow',
                content: [
                  cell('tableHeader', 'Tên', { colwidth: [140] }),
                  cell('tableHeader', 'Ghi chú', { colwidth: [200] }),
                ],
              },
              {
                type: 'tableRow',
                content: [
                  cell('tableCell', 'Hàng một', {
                    rowspan: 2,
                    colwidth: [140],
                  }),
                  cell('tableCell', 'Ô bên phải', { colwidth: [200] }),
                ],
              },
              {
                type: 'tableRow',
                content: [cell('tableCell', 'Hàng cuối', { colwidth: [200] })],
              },
            ],
          },
          { type: 'paragraph' },
        ],
      },
    }
  );
  const secondUserId = String(new mongoose.Types.ObjectId());
  await WorkspaceMember.create({
    workspaceId,
    userId: secondUserId,
    role: 'editor',
  });

  const { child, port } = await startServer();
  const first = await connect(port);
  const second = await connect(port, secondUserId, 'editor');
  const table = (client) => client.doc.getXmlFragment('prosemirror').get(0);
  first.doc.transact(() => {
    table(first).get(1).get(0).get(0).get(0).insert(0, 'Người A: ');
    table(first).get(0).get(0).setAttribute('colwidth', [160]);
  });
  second.doc.transact(() => {
    table(second).get(1).get(1).get(0).get(0).insert(0, 'Người B: ');
  });
  await waitUntil(() => saved(first) && saved(second));
  const live = yDocToProsemirrorJSON(first.doc, 'prosemirror');
  await waitUntil(
    () =>
      JSON.stringify(yDocToProsemirrorJSON(second.doc, 'prosemirror')) ===
      JSON.stringify(live)
  );
  expect(live.content[0].content[1].content[0].content[0].content[0].text).toBe(
    'Người A: Hàng một'
  );
  expect(live.content[0].content[1].content[1].content[0].content[0].text).toBe(
    'Người B: Ô bên phải'
  );
  expect(live.content[0].content[0].content[0].attrs.colwidth).toEqual([160]);
  expect(live.content[0].content[1].content[0].attrs.rowspan).toBe(2);

  const exited = once(child, 'exit');
  child.send('shutdown');
  expect((await exited)[0]).toBe(0);
  const projected = (await Document.findById(documentId)).content;
  expect(projected).toEqual(live);
  expect(await DocumentState.findOne({ documentId })).not.toBeNull();
  const restarted = await startServer();
  const reopened = await connect(restarted.port);
  expect(yDocToProsemirrorJSON(reopened.doc, 'prosemirror')).toEqual(live);
});

test('graceful shutdown drains an accepted last edit and compacts before exiting', async () => {
  const { child, port } = await startServer();
  const client = await connect(port);
  client.doc
    .getXmlFragment('prosemirror')
    .get(0)
    .get(0)
    .insert(0, 'Last edit ');
  // Pong is sent after preceding data frames have been consumed by the server.
  const pong = once(client.provider.ws, 'pong');
  client.provider.ws.ping();
  await pong;
  client.provider.shouldConnect = false;
  const exited = once(child, 'exit');
  child.send('shutdown');
  const [code] = await exited;
  expect(code).toBe(0);
  const snapshot = await DocumentState.findOne({ documentId });
  expect(snapshot).not.toBeNull();
  const restored = new Y.Doc();
  Y.applyUpdate(restored, snapshot.snapshot);
  expect(restored.getXmlFragment('prosemirror').toString()).toBe(
    client.doc.getXmlFragment('prosemirror').toString()
  );
  expect(
    JSON.stringify((await Document.findById(documentId)).content)
  ).toContain('Last edit ');
  expect(await DocumentUpdate.countDocuments({ documentId })).toBe(0);
  restored.destroy();
});

test('reconnection refreshes an expired ticket and merges buffered edits after server restart', async () => {
  const { child, port } = await startServer();
  const client = await connect(port);
  client.provider.disconnect();
  let tickets = 0;
  const manager = createRealtimeConnection({
    provider: client.provider,
    environment: new EventTarget(),
    isOnline: () => true,
    retryDelayMs: 30,
    maxRetryDelayMs: 100,
    attemptTimeoutMs: 3000,
    authorize: async () => ({
      ticket: jwt.sign(
        { purpose: 'yjs-connect', workspaceId, documentId, role: 'owner' },
        secret,
        {
          subject: userId,
          audience: 'yjs-websocket',
          issuer: 'collab-backend',
          expiresIn: ++tickets === 1 ? -1 : 60,
        }
      ),
    }),
  });
  try {
    manager.start();
    await waitUntil(() => manager.getSnapshot().phase === 'connected');
    expect(tickets).toBeGreaterThanOrEqual(2);
    const exited = once(child, 'exit');
    child.kill('SIGKILL');
    await exited;
    await waitUntil(() => manager.getSnapshot().phase !== 'connected');
    // Simulate edits already in memory when the transport fails. The UI locks
    // new input offline, but pending updates must still survive reconnect.
    client.doc
      .getXmlFragment('prosemirror')
      .get(0)
      .get(0)
      .insert(0, 'Buffered ');
    await startServer(port);
    const peer = await connect(port);
    peer.doc.getXmlFragment('prosemirror').get(0).get(0).insert(0, 'Peer ');
    await waitUntil(
      () => manager.getSnapshot().phase === 'connected' && saved(client)
    );
    await waitUntil(
      () =>
        saved(peer) &&
        peer.doc.getXmlFragment('prosemirror').toString() ===
          client.doc.getXmlFragment('prosemirror').toString()
    );
    const content = client.doc.getXmlFragment('prosemirror').toString();
    expect(content.match(/Buffered /g)).toHaveLength(1);
    expect(content.match(/Peer /g)).toHaveLength(1);
    expect(content.match(/Initial content/g)).toHaveLength(1);
  } finally {
    manager.destroy();
  }
});

test('an open editor cannot write after downgrade; promotion reconnects with current permissions', async () => {
  await WorkspaceMember.updateOne({ workspaceId, userId }, { role: 'editor' });
  const observerId = String(new mongoose.Types.ObjectId());
  await WorkspaceMember.create({
    workspaceId,
    userId: observerId,
    role: 'viewer',
  });
  const { port } = await startServer();
  const writer = await connect(port);
  const observer = await connect(port, observerId);
  writer.provider.shouldConnect = false;
  const closed = once(writer.provider.ws, 'close');
  await WorkspaceMember.updateOne({ workspaceId, userId }, { role: 'viewer' });
  writer.doc.getXmlFragment('prosemirror').get(0).get(0).insert(0, 'DENIED ');
  const [code, reason] = await closed;
  expect(code).toBe(4003);
  expect(String(reason)).toBe('role-changed');
  // A fresh client reads what the server actually accepted, not the local draft.
  const viewer = await connect(port);
  expect(viewer.doc.getXmlFragment('prosemirror').toString()).not.toContain(
    'DENIED'
  );
  expect(observer.doc.getXmlFragment('prosemirror').toString()).not.toContain(
    'DENIED'
  );
  viewer.provider.shouldConnect = false;
  const promoted = once(viewer.provider.ws, 'close');
  await WorkspaceMember.updateOne({ workspaceId, userId }, { role: 'editor' });
  expect((await promoted)[0]).toBe(4003);
  const editor = await connect(port);
  editor.doc.getXmlFragment('prosemirror').get(0).get(0).insert(0, 'Allowed ');
  await waitUntil(
    () =>
      saved(editor) &&
      observer.doc.getXmlFragment('prosemirror').toString().includes('Allowed ')
  );
});

test('removing an idle member closes all of their existing sockets', async () => {
  const { port } = await startServer();
  const first = await connect(port);
  const second = await connect(port);
  const closed = [first, second].map(({ provider }) => {
    provider.shouldConnect = false;
    return once(provider.ws, 'close');
  });
  await WorkspaceMember.updateOne({ workspaceId, userId }, { isActive: false });
  for (const [code, reason] of await Promise.all(closed)) {
    expect(code).toBe(4003);
    expect(String(reason)).toBe('access-revoked');
  }
});

test('deleting a document closes existing sockets and rejects further updates', async () => {
  const { port } = await startServer();
  const client = await connect(port);
  client.provider.shouldConnect = false;
  const closed = once(client.provider.ws, 'close');
  await Document.updateOne({ _id: documentId }, { isDeleted: true });
  client.doc.getXmlFragment('prosemirror').get(0).get(0).insert(0, 'DENIED ');
  const [code, reason] = await closed;
  expect(code).toBe(4004);
  expect(String(reason)).toBe('document-deleted');
  expect(
    JSON.stringify((await Document.findById(documentId)).content)
  ).not.toContain('DENIED');
});

test('soft-deleting a workspace closes its existing realtime connections', async () => {
  const { port } = await startServer();
  const client = await connect(port);
  client.provider.shouldConnect = false;
  const closed = once(client.provider.ws, 'close');
  await Workspace.updateOne(
    { _id: workspaceId },
    { isDeleted: true, deletedAt: new Date() }
  );
  client.doc.getXmlFragment('prosemirror').get(0).get(0).insert(0, 'DENIED ');
  const [code, reason] = await closed;
  expect(code).toBe(4003);
  expect(String(reason)).toBe('workspace-deleted');
  expect(
    JSON.stringify((await Document.findById(documentId)).content)
  ).not.toContain('DENIED');
});

test('password session generation change closes open Yjs connections', async () => {
  const { port } = await startServer();
  const client = await connect(port);
  const closed = [];
  client.provider.shouldConnect = false;
  client.provider.on('connection-close', (event) => closed.push(event));
  await User.updateOne({ _id: userId }, { $inc: { sessionVersion: 1 } });
  await waitUntil(() => closed.length > 0);
  expect(closed[0].code).toBe(4003);
  expect(closed[0].reason).toBe('session-revoked');
});
