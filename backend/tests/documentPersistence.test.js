import { jest } from '@jest/globals';
import { createRequire } from 'node:module';
import path from 'node:path';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import Document from '../src/models/Document.js';
import DocumentState from '../src/models/DocumentState.js';
import DocumentUpdate from '../src/models/DocumentUpdate.js';
import { createDocumentPersistence } from '../src/services/documentPersistence.js';

const require = createRequire(import.meta.url);
const Y = require('yjs');
const { yDocToProsemirrorJSON } = require('y-prosemirror');
jest.setTimeout(60000);
process.env.MONGOMS_DOWNLOAD_DIR = path.resolve('test-cache/mongodb-binaries');
let mongoServer;
let service;
let documentId;
let doc;
let messages;

const text = (ydoc) => ydoc.getXmlFragment('prosemirror').toString();
const edit = (value) => {
  const paragraph = doc.getXmlFragment('prosemirror').get(0);
  paragraph.get(0).insert(0, value);
};
const waitUntil = async (condition) => {
  const deadline = Date.now() + 5000;
  while (!(await condition())) {
    if (Date.now() > deadline)
      throw new Error('Timed out waiting for persistence');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
};
const makeService = (options = {}) =>
  createDocumentPersistence({
    batchDelayMs: 10000,
    retryDelayMs: 20,
    maxRetryDelayMs: 40,
    snapshotIntervalMs: 600000,
    onError: () => {},
    onStatus: (_id, status) => messages.push(status),
    ...options,
  });

beforeAll(async () => {
  if (process.env.TEST_MONGODB_URI)
    await mongoose.connect(process.env.TEST_MONGODB_URI);
  else {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
  }
});
beforeEach(async () => {
  await Promise.all([
    Document.deleteMany({}),
    DocumentState.deleteMany({}),
    DocumentUpdate.deleteMany({}),
  ]);
  const document = await Document.create({
    workspaceId: new mongoose.Types.ObjectId(),
    createdBy: new mongoose.Types.ObjectId(),
    title: 'Persistence test',
    content: {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Original' }] },
      ],
    },
  });
  documentId = String(document._id);
  messages = [];
  service = makeService();
  doc = new Y.Doc();
  await service.bind(documentId, doc);
  messages.length = 0;
});
afterEach(async () => {
  jest.restoreAllMocks();
  await service.closeAll();
  doc.destroy();
});
afterAll(async () => {
  await mongoose.disconnect();
  if (mongoServer) await mongoServer.stop();
});

test('batches several edits and acknowledges only after MongoDB completes the write', async () => {
  const originalCreate = DocumentUpdate.create.bind(DocumentUpdate);
  let release;
  const blocked = new Promise((resolve) => {
    release = resolve;
  });
  const write = jest
    .spyOn(DocumentUpdate, 'create')
    .mockImplementation(async (...args) => {
      await blocked;
      return originalCreate(...args);
    });
  edit('A');
  edit('B');
  edit('C');
  const flushing = service.flushNow(documentId);
  expect(write).toHaveBeenCalledTimes(1);
  expect(messages).toHaveLength(0);
  release();
  await flushing;
  expect(messages.at(-1).status).toBe('saved');
  expect(
    Y.equalSnapshots(
      Y.decodeSnapshot(Buffer.from(messages.at(-1).checkpoint, 'base64')),
      Y.snapshot(doc)
    )
  ).toBe(true);
});

test('failed writes retry without another user edit and survive close/reopen', async () => {
  jest
    .spyOn(DocumentUpdate, 'create')
    .mockRejectedValueOnce(new Error('Temporary MongoDB failure'));
  edit('Recovered ');
  await service.flushNow(documentId);
  expect(messages.at(-1).status).toBe('error');
  await waitUntil(() => messages.at(-1)?.status === 'saved');
  const expected = text(doc);
  await service.close(documentId);
  const restored = new Y.Doc();
  try {
    await service.bind(documentId, restored);
    expect(text(restored)).toBe(expected);
    await service.close(documentId);
    expect((await Document.findById(documentId)).content).toEqual(
      yDocToProsemirrorJSON(doc, 'prosemirror')
    );
  } finally {
    restored.destroy();
  }
});

test('closing during an in-flight write still waits for the final snapshot', async () => {
  const originalCreate = DocumentUpdate.create.bind(DocumentUpdate);
  let release;
  const blocked = new Promise((resolve) => {
    release = resolve;
  });
  jest.spyOn(DocumentUpdate, 'create').mockImplementation(async (...args) => {
    await blocked;
    return originalCreate(...args);
  });
  edit('Last edit ');
  const flushing = service.flushNow(documentId);
  let closed = false;
  const closing = service.close(documentId).then(() => {
    closed = true;
  });
  await new Promise((resolve) => setTimeout(resolve, 25));
  expect(closed).toBe(false);
  release();
  await flushing;
  await closing;
  expect(await DocumentState.findOne({ documentId })).not.toBeNull();
  expect(await DocumentUpdate.countDocuments({ documentId })).toBe(0);
});

test('projection failure leaves the recovery log intact until retry succeeds', async () => {
  const originalUpdate = Document.updateOne.bind(Document);
  let fail = true;
  jest
    .spyOn(Document, 'updateOne')
    .mockImplementation((...args) =>
      fail
        ? Promise.reject(new Error('Projection unavailable'))
        : originalUpdate(...args)
    );
  edit('Keep logs ');
  const closing = service.close(documentId);
  await waitUntil(() => messages.at(-1)?.status === 'error');
  expect(await DocumentUpdate.countDocuments({ documentId })).toBeGreaterThan(
    0
  );
  fail = false;
  await closing;
  expect(await DocumentUpdate.countDocuments({ documentId })).toBe(0);
  expect((await Document.findById(documentId)).content).toEqual(
    yDocToProsemirrorJSON(doc, 'prosemirror')
  );
});

test('edits arriving during compaction stay in the next batch and survive restart', async () => {
  await service.close(documentId);
  service = makeService({ snapshotUpdateLimit: 1 });
  await service.bind(documentId, doc);
  const originalSnapshot = DocumentState.updateOne.bind(DocumentState);
  let entered;
  const snapshotStarted = new Promise((resolve) => {
    entered = resolve;
  });
  let release;
  const blocked = new Promise((resolve) => {
    release = resolve;
  });
  jest
    .spyOn(DocumentState, 'updateOne')
    .mockImplementationOnce(async (...args) => {
      entered();
      await blocked;
      return originalSnapshot(...args);
    });
  edit('First ');
  const flushing = service.flushNow(documentId);
  await snapshotStarted;
  edit('Second ');
  release();
  await flushing;
  // The last ack must cover only the first batch, including its deletion set.
  expect(
    Y.equalSnapshots(
      Y.decodeSnapshot(Buffer.from(messages.at(-1).checkpoint, 'base64')),
      Y.snapshot(doc)
    )
  ).toBe(false);
  await service.close(documentId);
  const restarted = makeService();
  const restored = new Y.Doc();
  try {
    await restarted.bind(documentId, restored);
    expect(text(restored)).toBe(text(doc));
    await restarted.closeAll();
  } finally {
    restored.destroy();
  }
});

test('periodic snapshots update Document.content while the room remains open', async () => {
  await service.close(documentId);
  service = makeService({ batchDelayMs: 1, snapshotIntervalMs: 30 });
  await service.bind(documentId, doc);
  edit('Periodic ');
  await waitUntil(
    async () =>
      JSON.stringify((await Document.findById(documentId)).content).includes(
        'Periodic '
      ) && (await DocumentUpdate.countDocuments({ documentId })) === 0
  );
  expect(await DocumentUpdate.countDocuments({ documentId })).toBe(0);
});

test('deletions and formatting recover from updates before any final snapshot', async () => {
  const paragraph = doc.getXmlFragment('prosemirror').get(0);
  paragraph.get(0).delete(0, 3);
  paragraph.setAttribute('textAlign', 'center');
  await service.flushNow(documentId);
  const restored = new Y.Doc();
  const snapshot = await DocumentState.findOne({ documentId });
  if (snapshot) Y.applyUpdate(restored, snapshot.snapshot);
  for (const update of await DocumentUpdate.find({ documentId }).sort({
    _id: 1,
  }))
    Y.applyUpdate(restored, update.updateData);
  expect(yDocToProsemirrorJSON(restored, 'prosemirror')).toEqual(
    yDocToProsemirrorJSON(doc, 'prosemirror')
  );
  restored.destroy();
});
