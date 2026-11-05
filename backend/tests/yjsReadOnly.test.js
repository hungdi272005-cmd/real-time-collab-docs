import { createRequire } from 'node:module';
import { once } from 'node:events';
import { setupDocumentConnection } from '../src/utils/readOnlyYjsConnection.js';

const require = createRequire(import.meta.url);
const Y = require('yjs');
const { WebsocketProvider } = require('y-websocket');
const { WebSocket, WebSocketServer } = require('ws');
const { docs, getYDoc } = require('y-websocket/bin/utils');
const encoding = require('lib0/encoding');
const decoding = require('lib0/decoding');
const sync = require('y-protocols/sync');

let server;
let url;
let room;
let clients;
let sockets;

const waitForSync = (provider) =>
  new Promise((resolve, reject) => {
    if (provider.synced) {
      resolve();
      return;
    }
    const timeout = setTimeout(() => {
      provider.off('sync', handler);
      reject(new Error('Timed out syncing document'));
    }, 4000);
    const handler = (synced) => {
      if (!synced) return;
      clearTimeout(timeout);
      provider.off('sync', handler);
      resolve();
    };
    provider.on('sync', handler);
  });

const connect = async (role, initialDoc = new Y.Doc()) => {
  const provider = new WebsocketProvider(url, room, initialDoc, {
    WebSocketPolyfill: WebSocket,
    disableBc: true,
    params: { role },
  });
  clients.push({ provider, doc: initialDoc });
  await waitForSync(provider);
  return { provider, doc: initialDoc };
};

// A sync request on the same socket is processed after earlier write attempts.
// Its response proves what the server holds without relying on an arbitrary delay.
const readServerText = (socket) =>
  new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      socket.off('message', handler);
      reject(new Error('Timed out reading server state'));
    }, 4000);
    const handler = (message) => {
      const decoder = decoding.createDecoder(new Uint8Array(message));
      if (
        decoding.readVarUint(decoder) !== 0 ||
        decoding.readVarUint(decoder) !== sync.messageYjsSyncStep2
      )
        return;
      const snapshot = new Y.Doc();
      Y.applyUpdate(snapshot, decoding.readVarUint8Array(decoder));
      const content = snapshot.getText('text').toString();
      snapshot.destroy();
      clearTimeout(timeout);
      socket.off('message', handler);
      resolve(content);
    };
    socket.on('message', handler);
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, 0);
    const empty = new Y.Doc();
    sync.writeSyncStep1(encoder, empty);
    empty.destroy();
    socket.send(encoding.toUint8Array(encoder));
  });

beforeEach(async () => {
  room = 'readonly-test';
  clients = [];
  sockets = [];
  getYDoc(room).getText('text').insert(0, 'Initial text');
  server = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  server.on('connection', (socket, request) => {
    sockets.push(socket);
    setupDocumentConnection(socket, request, {
      docName: room,
      readOnly:
        new URL(request.url, 'http://localhost').searchParams.get('role') ===
        'viewer',
    });
  });
  await once(server, 'listening');
  url = `ws://127.0.0.1:${server.address().port}`;
});

afterEach(async () => {
  clients.forEach(({ provider, doc }) => {
    provider.destroy();
    doc.destroy();
  });
  const closed = sockets
    .filter((socket) => socket.readyState !== WebSocket.CLOSED)
    .map((socket) => {
      const closing = once(socket, 'close');
      socket.terminate();
      return closing;
    });
  await Promise.all(closed);
  await new Promise((resolve) => server.close(resolve));
  docs.forEach((doc) => doc.destroy());
  docs.clear();
});

test('viewer loads existing content and receives editor changes in realtime', async () => {
  const viewer = await connect('viewer');
  const editor = await connect('editor');
  expect(viewer.doc.getText('text').toString()).toBe('Initial text');
  const received = new Promise((resolve) => viewer.doc.once('update', resolve));
  editor.doc.getText('text').insert(0, 'Edited: ');
  await received;
  expect(viewer.doc.getText('text').toString()).toBe('Edited: Initial text');
  expect(await readServerText(editor.provider.ws)).toBe('Edited: Initial text');
});

test('viewer cannot merge a pre-existing local draft during the initial handshake', async () => {
  const draft = new Y.Doc();
  draft.getText('text').insert(0, 'Injected draft');
  const viewer = await connect('viewer', draft);
  expect(await readServerText(viewer.provider.ws)).toBe('Initial text');
});

test.each(['update', 'syncStep2'])(
  'server ignores viewer %s containing edits and deletions',
  async (messageType) => {
    const viewer = await connect('viewer');
    const maliciousDoc = new Y.Doc();
    Y.applyUpdate(maliciousDoc, Y.encodeStateAsUpdate(getYDoc(room)));
    maliciousDoc.getText('text').delete(0, maliciousDoc.getText('text').length);
    maliciousDoc.getText('text').insert(0, 'Unauthorized replacement');
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, 0);
    if (messageType === 'update')
      sync.writeUpdate(encoder, Y.encodeStateAsUpdate(maliciousDoc));
    else sync.writeSyncStep2(encoder, maliciousDoc);
    viewer.provider.ws.send(encoding.toUint8Array(encoder));
    maliciousDoc.destroy();
    expect(await readServerText(viewer.provider.ws)).toBe('Initial text');
    expect(getYDoc(room).getText('text').toString()).toBe('Initial text');
  }
);

test('malformed viewer frame closes only that connection and keeps server content intact', async () => {
  const viewer = await connect('viewer');
  viewer.provider.shouldConnect = false;
  const closed = once(viewer.provider.ws, 'close');
  viewer.provider.ws.send(new Uint8Array());
  const [code] = await closed;
  expect(code).toBe(1008);
  expect(getYDoc(room).getText('text').toString()).toBe('Initial text');
});
