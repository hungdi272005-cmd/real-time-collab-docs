import { jest } from '@jest/globals';
import { createRequire } from 'node:module';
import path from 'node:path';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import Document from '../src/models/Document.js';
import DocumentState from '../src/models/DocumentState.js';
import DocumentUpdate from '../src/models/DocumentUpdate.js';
import { createYjsPersistence } from '../src/utils/yjsPersistence.js';

const require = createRequire(import.meta.url);
const Y = require('yjs');

jest.setTimeout(60000);
process.env.MONGOMS_DOWNLOAD_DIR = path.resolve('test-cache/mongodb-binaries');

let mongoServer;
let documentId;
let statuses;
let persistence;
const silentLogger = { error: () => {} };

const waitFor = async (predicate, timeout = 4000) => {
  const deadline = Date.now() + timeout;
  while (!(await predicate())) {
    if (Date.now() > deadline) throw new Error('Timed out waiting');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
};

const openRoom = async () => {
  const ydoc = new Y.Doc();
  await persistence.initialize(ydoc, documentId);
  return ydoc;
};

// Đọc lại nội dung giống như một phòng mới mở, chỉ dựa vào MongoDB.
const readSavedText = async () => {
  const fresh = createYjsPersistence({ logger: silentLogger });
  const ydoc = new Y.Doc();
  await fresh.initialize(ydoc, documentId);
  const text = ydoc.getText('notes').toString();
  ydoc.destroy();
  return text;
};

const dbError = () => new Error('MongoDB unavailable');

beforeAll(async () => {
  if (process.env.TEST_MONGODB_URI) {
    await mongoose.connect(process.env.TEST_MONGODB_URI);
  } else {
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
  });
  documentId = String(document._id);
  statuses = [];
  persistence = createYjsPersistence({
    onStatusChange: (id, status) => statuses.push([id, status]),
    retryBaseDelay: 1,
    recoveryInterval: 20,
    logger: silentLogger,
  });
});

afterEach(() => {
  jest.restoreAllMocks();
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongoServer) await mongoServer.stop();
});

test('retries a transient write failure without reporting an error', async () => {
  const ydoc = await openRoom();
  const create = DocumentUpdate.create.bind(DocumentUpdate);
  jest
    .spyOn(DocumentUpdate, 'create')
    .mockRejectedValueOnce(dbError())
    .mockImplementation(create);

  ydoc.getText('notes').insert(0, 'Hello');

  await waitFor(async () => (await readSavedText()) === 'Hello');
  expect(statuses).toEqual([]);
  expect(persistence.getStatus(documentId)).toBe('saved');
});

test('reports a lasting failure and saves edits made during the outage once the database recovers', async () => {
  const ydoc = await openRoom();
  const create = DocumentUpdate.create.bind(DocumentUpdate);
  const spy = jest.spyOn(DocumentUpdate, 'create').mockRejectedValue(dbError());

  ydoc.getText('notes').insert(0, 'First');
  await waitFor(() => statuses.length === 1);
  expect(statuses).toEqual([[documentId, 'error']]);
  expect(persistence.getStatus(documentId)).toBe('error');

  ydoc.getText('notes').insert(5, ' second');
  spy.mockImplementation(create);

  await waitFor(() => statuses.length === 2);
  expect(statuses[1]).toEqual([documentId, 'saved']);
  expect(await readSavedText()).toBe('First second');
});

test('keeps unsaved content in memory when the room closes during an outage', async () => {
  const ydoc = await openRoom();
  const create = DocumentUpdate.create.bind(DocumentUpdate);
  const createSpy = jest
    .spyOn(DocumentUpdate, 'create')
    .mockRejectedValue(dbError());
  const stateSpy = jest
    .spyOn(DocumentState, 'updateOne')
    .mockRejectedValue(dbError());

  ydoc.getText('notes').insert(0, 'Unsaved draft');
  await waitFor(() => statuses.length === 1);
  await persistence.compact(documentId, ydoc);
  ydoc.destroy();
  expect(persistence.hasUnsaved()).toBe(true);

  // Phòng mở lại khi DB vẫn lỗi: nội dung chưa lưu phải còn nguyên.
  const reopened = await openRoom();
  expect(reopened.getText('notes').toString()).toBe('Unsaved draft');

  createSpy.mockImplementation(create);
  stateSpy.mockRestore();
  await waitFor(() => statuses.length === 2);
  expect(statuses[1]).toEqual([documentId, 'saved']);
  expect(await readSavedText()).toBe('Unsaved draft');

  await persistence.compact(documentId, reopened);
  expect(await DocumentUpdate.countDocuments({ documentId })).toBe(0);
  expect(await readSavedText()).toBe('Unsaved draft');
});

test('compaction folds saved updates into one snapshot', async () => {
  const ydoc = await openRoom();
  ydoc.getText('notes').insert(0, 'Compact me');
  await waitFor(async () => (await readSavedText()) === 'Compact me');

  await persistence.compact(documentId, ydoc);

  expect(await DocumentUpdate.countDocuments({ documentId })).toBe(0);
  expect(await DocumentState.countDocuments({ documentId })).toBe(1);
  expect(await readSavedText()).toBe('Compact me');
});
