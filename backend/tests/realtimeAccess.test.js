import { jest } from '@jest/globals';
import path from 'node:path';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import Document from '../src/models/Document.js';
import WorkspaceMember from '../src/models/WorkspaceMember.js';
import Workspace from '../src/models/Workspace.js';
import User from '../src/models/User.js';
import { getRealtimeAccess } from '../src/services/realtimeAuthorization.js';

jest.setTimeout(60000);
process.env.MONGOMS_DOWNLOAD_DIR = path.resolve('test-cache/mongodb-binaries');

const id = () => String(new mongoose.Types.ObjectId());
let mongoServer;

beforeAll(async () => {
  if (process.env.TEST_MONGODB_URI) {
    await mongoose.connect(process.env.TEST_MONGODB_URI);
  } else {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
  }
});

afterEach(async () => {
  jest.restoreAllMocks();
  await Promise.all([
    Document.deleteMany({}),
    WorkspaceMember.deleteMany({}),
    Workspace.deleteMany({}),
    User.deleteMany({}),
  ]);
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongoServer) await mongoServer.stop();
});

const createDocument = async (workspaceId, fields = {}) => {
  await Workspace.updateOne(
    { _id: workspaceId },
    { $setOnInsert: { name: 'Workspace', ownerId: id() } },
    { upsert: true }
  );
  return Document.create({
    workspaceId,
    title: 'Doc',
    createdBy: id(),
    ...fields,
  });
};

test('resolves many concurrent checks correctly from shared queries', async () => {
  const [workspaceA, workspaceB] = [id(), id()];
  const [owner, editor, viewer, removed, stranger] = [
    id(),
    id(),
    id(),
    id(),
    id(),
  ];
  await User.insertMany(
    [owner, editor, viewer, removed, stranger].map((id) => ({
      _id: id,
      name: 'Access test',
      email: `${id}@test.invalid`,
    }))
  );
  await WorkspaceMember.create([
    { workspaceId: workspaceA, userId: owner, role: 'owner' },
    { workspaceId: workspaceA, userId: editor, role: 'editor' },
    { workspaceId: workspaceA, userId: viewer, role: 'viewer' },
    { workspaceId: workspaceA, userId: removed, isActive: false },
    { workspaceId: workspaceB, userId: editor, role: 'viewer' },
  ]);
  const [documentA, documentB, deleted] = await Promise.all([
    createDocument(workspaceA),
    createDocument(workspaceB),
    createDocument(workspaceA, { isDeleted: true }),
  ]);
  const findDocuments = jest.spyOn(Document, 'find');
  const findMembers = jest.spyOn(WorkspaceMember, 'find');
  const findWorkspaces = jest.spyOn(Workspace, 'find');
  const access = (documentId, workspaceId, userId) =>
    getRealtimeAccess({ documentId: String(documentId), workspaceId, userId });

  const results = await Promise.all([
    access(documentA._id, workspaceA, owner),
    access(documentA._id, workspaceA, editor),
    access(documentA._id, workspaceA, viewer),
    access(documentA._id, workspaceA, removed),
    access(documentA._id, workspaceA, stranger),
    access(documentB._id, workspaceB, editor),
    access(deleted._id, workspaceA, owner),
    // A document reached through another workspace's membership is not found.
    access(documentB._id, workspaceA, owner),
    access(String(documentA._id).toUpperCase(), workspaceA, owner),
    access('not-an-id', workspaceA, owner),
  ]);

  expect(results).toEqual([
    { role: 'owner' },
    { role: 'editor' },
    { role: 'viewer' },
    { reason: 'access-revoked' },
    { reason: 'access-revoked' },
    { role: 'viewer' },
    { reason: 'document-deleted' },
    { reason: 'document-deleted' },
    { role: 'owner' },
    { reason: 'access-revoked' },
  ]);
  expect(findDocuments).toHaveBeenCalledTimes(1);
  expect(findMembers).toHaveBeenCalledTimes(2);
  expect(findWorkspaces).toHaveBeenCalledTimes(1);
});

test('sees a permission change made after the previous check', async () => {
  const [workspaceId, userId] = [id(), id()];
  await User.create({
    _id: userId,
    name: 'Access test',
    email: `${userId}@test.invalid`,
  });
  await WorkspaceMember.create({ workspaceId, userId, role: 'editor' });
  const document = await createDocument(workspaceId);
  const access = () =>
    getRealtimeAccess({
      documentId: String(document._id),
      workspaceId,
      userId,
    });

  expect(await access()).toEqual({ role: 'editor' });
  await WorkspaceMember.updateOne({ workspaceId, userId }, { role: 'viewer' });
  expect(await access()).toEqual({ role: 'viewer' });
  await WorkspaceMember.updateOne({ workspaceId, userId }, { isActive: false });
  expect(await access()).toEqual({ reason: 'access-revoked' });
  await Document.updateOne({ _id: document._id }, { isDeleted: true });
  expect(await access()).toEqual({ reason: 'document-deleted' });
});

test('denies access after workspace deletion despite existing document and membership', async () => {
  const [workspaceId, userId] = [id(), id()];
  await User.create({
    _id: userId,
    name: 'Access test',
    email: `${userId}@test.invalid`,
  });
  await WorkspaceMember.create({ workspaceId, userId, role: 'editor' });
  const document = await createDocument(workspaceId);
  const access = () =>
    getRealtimeAccess({
      documentId: String(document._id).toUpperCase(),
      workspaceId: workspaceId.toUpperCase(),
      userId: userId.toUpperCase(),
    });

  expect(await access()).toEqual({ role: 'editor' });
  await Workspace.updateOne(
    { _id: workspaceId },
    { isDeleted: true, deletedAt: new Date() }
  );
  expect(await access()).toEqual({ reason: 'workspace-deleted' });
  expect(await Document.exists({ _id: document._id })).toBeTruthy();
  expect(await WorkspaceMember.exists({ workspaceId, userId })).toBeTruthy();
  await Workspace.deleteOne({ _id: workspaceId });
  expect(await access()).toEqual({ reason: 'workspace-deleted' });
});
