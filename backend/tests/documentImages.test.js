import { jest } from '@jest/globals';
import path from 'node:path';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import app from '../src/app.js';
import Document from '../src/models/Document.js';
import DocumentImage from '../src/models/DocumentImage.js';
import User from '../src/models/User.js';
import Workspace from '../src/models/Workspace.js';
import WorkspaceMember from '../src/models/WorkspaceMember.js';

jest.setTimeout(60000);
process.env.MONGOMS_DOWNLOAD_DIR = path.resolve('test-cache/mongodb-binaries');

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lN8AAAAASUVORK5CYII=',
  'base64'
);

let mongoServer;
let workspaceId;
let documentId;
let ownerToken;
let editorToken;
let viewerToken;
let viewerId;

const login = async (name) => {
  const email = `${name}@example.com`;
  await request(app).post('/api/auth/register').send({
    name,
    email,
    password: 'Password@123',
  });
  const response = await request(app)
    .post('/api/auth/login')
    .send({ email, password: 'Password@123' });
  expect(response.status).toBe(200);
  return { token: response.body.token, user: await User.findOne({ email }) };
};

const imagePath = () =>
  `/api/workspaces/${workspaceId}/documents/${documentId}/images`;
const upload = (token, body = png, type = 'image/png') =>
  request(app)
    .post(imagePath())
    .set('Authorization', `Bearer ${token}`)
    .set('Content-Type', type)
    .send(body);

beforeAll(async () => {
  process.env.JWT_SECRET = 'test-secret';
  if (process.env.TEST_MONGODB_URI)
    await mongoose.connect(process.env.TEST_MONGODB_URI);
  else {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
  }
});

beforeEach(async () => {
  await Promise.all(
    [DocumentImage, Document, WorkspaceMember, Workspace, User].map((model) =>
      model.deleteMany({})
    )
  );
  const owner = await login('owner');
  const editor = await login('editor');
  const viewer = await login('viewer');
  ownerToken = owner.token;
  editorToken = editor.token;
  viewerToken = viewer.token;
  viewerId = viewer.user.id;
  const workspace = await request(app)
    .post('/api/workspaces')
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({ name: 'Image Workspace' });
  expect(workspace.status).toBe(201);
  workspaceId = workspace.body.workspace._id;
  await WorkspaceMember.create([
    { workspaceId, userId: editor.user.id, role: 'editor' },
    { workspaceId, userId: viewer.user.id, role: 'viewer' },
  ]);
  const document = await request(app)
    .post(`/api/workspaces/${workspaceId}/documents`)
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({ title: 'Image Document' });
  expect(document.status).toBe(201);
  documentId = document.body.document._id;
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongoServer) await mongoServer.stop();
});

test('owner and editor upload; viewer reads same bytes after reload', async () => {
  const created = await upload(ownerToken);
  expect(created.status).toBe(201);
  expect(created.body.src).toBe(
    `syncdoc-image:${workspaceId}:${documentId}:${created.body.id}`
  );
  expect(await DocumentImage.countDocuments()).toBe(1);
  const read = await request(app)
    .get(`${imagePath()}/${created.body.id}`)
    .set('Authorization', `Bearer ${viewerToken}`);
  expect(read.status).toBe(200);
  expect(read.headers['content-type']).toMatch(/^image\/png/);
  expect(read.headers['cache-control']).toBe('private, no-store');
  expect(read.body).toEqual(png);
  expect((await upload(editorToken)).status).toBe(201);
});

test('upload checks authentication, role, magic bytes and size', async () => {
  expect((await upload(viewerToken)).status).toBe(403);
  expect(
    (
      await request(app)
        .post(imagePath())
        .set('Content-Type', 'image/png')
        .send(png)
    ).status
  ).toBe(401);
  expect((await upload(ownerToken, png, 'image/jpeg')).status).toBe(415);
  expect(
    (await upload(ownerToken, Buffer.from('<script>'), 'image/png')).status
  ).toBe(415);
  expect(
    (await upload(ownerToken, Buffer.alloc(2 * 1024 * 1024 + 1), 'image/png'))
      .status
  ).toBe(413);
  expect(await DocumentImage.countDocuments()).toBe(0);
});

test('revoked member and deleted document or workspace cannot read stored images', async () => {
  const created = await upload(ownerToken);
  const url = `${imagePath()}/${created.body.id}`;
  await WorkspaceMember.updateOne(
    { workspaceId, userId: viewerId },
    { isActive: false }
  );
  expect(
    (await request(app).get(url).set('Authorization', `Bearer ${viewerToken}`))
      .status
  ).toBe(403);
  await Document.updateOne({ _id: documentId }, { isDeleted: true });
  expect(
    (await request(app).get(url).set('Authorization', `Bearer ${ownerToken}`))
      .status
  ).toBe(404);
  expect((await upload(ownerToken)).status).toBe(404);
  await Document.updateOne({ _id: documentId }, { isDeleted: false });
  await Workspace.updateOne({ _id: workspaceId }, { isDeleted: true });
  expect(
    (await request(app).get(url).set('Authorization', `Bearer ${ownerToken}`))
      .status
  ).toBe(403);
  expect(await DocumentImage.countDocuments()).toBe(1);
});

test('missing image and image from another document return 404', async () => {
  const created = await upload(ownerToken);
  const other = await request(app)
    .post(`/api/workspaces/${workspaceId}/documents`)
    .set('Authorization', `Bearer ${ownerToken}`)
    .send({ title: 'Another' });
  const wrongDocumentUrl = `/api/workspaces/${workspaceId}/documents/${other.body.document._id}/images/${created.body.id}`;
  expect(
    (
      await request(app)
        .get(wrongDocumentUrl)
        .set('Authorization', `Bearer ${ownerToken}`)
    ).status
  ).toBe(404);
  expect(
    (
      await request(app)
        .get(`${imagePath()}/${new mongoose.Types.ObjectId()}`)
        .set('Authorization', `Bearer ${ownerToken}`)
    ).status
  ).toBe(404);
});
