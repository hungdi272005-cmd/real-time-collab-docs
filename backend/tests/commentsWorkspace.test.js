import { jest } from '@jest/globals';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import app from '../src/app.js';
import User from '../src/models/User.js';
import Workspace from '../src/models/Workspace.js';
import WorkspaceMember from '../src/models/WorkspaceMember.js';
import Document from '../src/models/Document.js';
import Comment from '../src/models/Comment.js';
import Activity from '../src/models/Activity.js';

jest.setTimeout(60000);
let mongo;
let workspace;
let document;
let users;
let tokens;
const validComment = {
  body: 'Review this paragraph',
  quote: 'Hello',
  anchor: {
    from: { tname: 'prosemirror', assoc: 0 },
    to: {
      type: { client: 42, clock: 0 },
      item: { client: 42, clock: 5 },
      assoc: 0,
    },
  },
};
const route = () => `/api/workspaces/${workspace._id}`;
const comments = () => `${route()}/documents/${document._id}/comments`;
const call = (method, url, role = 'owner') =>
  request(app)[method](url).set('Authorization', `Bearer ${tokens[role]}`);
const create = async (role = 'viewer') => {
  const result = await call('post', comments(), role).send(validComment);
  expect(result.status).toBe(201);
  return result.body.comment;
};
beforeAll(async () => {
  process.env.JWT_SECRET = 'comments-workspace-test';
  if (process.env.TEST_MONGODB_URI)
    await mongoose.connect(process.env.TEST_MONGODB_URI);
  else {
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
  }
});
beforeEach(async () => {
  users = {};
  tokens = {};
  for (const role of ['owner', 'editor', 'viewer', 'outsider']) {
    users[role] = await User.create({
      name: role,
      email: `${new mongoose.Types.ObjectId()}@example.com`,
      passwordHash: 'test',
    });
    tokens[role] = jwt.sign(
      { userId: String(users[role]._id) },
      process.env.JWT_SECRET
    );
  }
  workspace = await Workspace.create({
    name: 'Workspace',
    ownerId: users.owner._id,
  });
  await WorkspaceMember.insertMany(
    ['owner', 'editor', 'viewer'].map((role) => ({
      workspaceId: workspace._id,
      userId: users[role]._id,
      role,
    }))
  );
  document = await Document.create({
    workspaceId: workspace._id,
    createdBy: users.owner._id,
    title: 'Comments document',
  });
});
afterEach(async () => {
  await Promise.all([
    Comment.deleteMany({ workspaceId: workspace._id }),
    Document.deleteMany({ workspaceId: workspace._id }),
    Activity.deleteMany({ workspaceId: workspace._id }),
    WorkspaceMember.deleteMany({ workspaceId: workspace._id }),
    Workspace.deleteOne({ _id: workspace._id }),
    User.deleteMany({
      _id: { $in: Object.values(users).map((user) => user._id) },
    }),
  ]);
});
afterAll(async () => {
  await mongoose.disconnect();
  if (mongo) await mongo.stop();
});

test('only owner renames workspace; invalid names are rejected and role is preserved', async () => {
  for (const role of ['editor', 'viewer', 'outsider'])
    expect(
      (await call('patch', route(), role).send({ name: 'Denied' })).status
    ).toBe(403);
  for (const name of ['', ' ', 123, 'x'.repeat(121)])
    expect((await call('patch', route()).send({ name })).status).toBe(400);
  const result = await call('patch', route()).send({
    name: '  New name  ',
    ownerId: users.viewer._id,
  });
  expect(result.status).toBe(200);
  expect(result.body.workspace).toMatchObject({
    name: 'New name',
    role: 'owner',
    ownerId: String(users.owner._id),
  });
  expect(
    await Activity.exists({
      workspaceId: workspace._id,
      action: 'RENAMED_WORKSPACE',
    })
  ).toBeTruthy();
});
test('workspace soft delete keeps data and blocks all child APIs', async () => {
  const comment = await create();
  expect((await call('delete', route(), 'editor')).status).toBe(403);
  const deleted = await call('delete', route());
  expect(deleted.status).toBe(200);
  expect((await Workspace.findById(workspace._id)).isDeleted).toBe(true);
  expect(await Document.findById(document._id)).not.toBeNull();
  expect(await Comment.findById(comment._id)).not.toBeNull();
  for (const suffix of [
    '/members',
    '/activities',
    '/documents',
    `/documents/${document._id}`,
    `/documents/${document._id}/comments`,
  ])
    expect((await call('get', `${route()}${suffix}`)).status).toBe(403);
  expect(
    (await call('post', `${route()}/documents/${document._id}/yjs-ticket`))
      .status
  ).toBe(403);
  const listed = await call('get', '/api/workspaces');
  expect(
    listed.body.workspaces.find((item) => item._id === String(workspace._id))
  ).toBeUndefined();
});
test('removed memberships and deleted workspaces are excluded from workspace list', async () => {
  await WorkspaceMember.updateOne(
    { workspaceId: workspace._id, userId: users.viewer._id },
    { isActive: false }
  );
  expect(
    (await call('get', '/api/workspaces', 'viewer')).body.workspaces
  ).toHaveLength(0);
});
test('viewer can comment and reply but cannot change document content', async () => {
  const thread = await create();
  expect(thread.authorId.name).toBe('viewer');
  expect(thread.authorId.passwordHash).toBeUndefined();
  const reply = await call(
    'post',
    `${comments()}/${thread._id}/replies`,
    'editor'
  ).send({ body: 'Reply' });
  expect(reply.status).toBe(200);
  expect(reply.body.comment.replies[0].authorId.name).toBe('editor');
  expect(
    (
      await call(
        'patch',
        `${route()}/documents/${document._id}`,
        'viewer'
      ).send({ title: 'Denied' })
    ).status
  ).toBe(403);
});
test('authors edit their comments; owner moderates deletion; unrelated users are denied', async () => {
  const thread = await create();
  expect(
    (
      await call('patch', `${comments()}/${thread._id}`, 'editor').send({
        body: 'Denied',
      })
    ).status
  ).toBe(403);
  expect(
    (
      await call('patch', `${comments()}/${thread._id}`, 'viewer').send({
        body: 'Updated',
      })
    ).status
  ).toBe(200);
  expect(
    (await call('delete', `${comments()}/${thread._id}`, 'editor')).status
  ).toBe(403);
  expect(
    (await call('delete', `${comments()}/${thread._id}`, 'owner')).status
  ).toBe(200);
  expect((await Comment.findById(thread._id)).isDeleted).toBe(true);
  expect((await call('get', comments())).body.comments).toHaveLength(0);
});
test('resolve blocks replies until reopened; viewer cannot resolve another author thread', async () => {
  const thread = await create('editor');
  expect(
    (
      await call('patch', `${comments()}/${thread._id}`, 'viewer').send({
        isResolved: true,
      })
    ).status
  ).toBe(403);
  expect(
    (
      await call('patch', `${comments()}/${thread._id}`).send({
        isResolved: 'true',
      })
    ).status
  ).toBe(400);
  expect(
    (
      await call('patch', `${comments()}/${thread._id}`).send({
        isResolved: true,
      })
    ).status
  ).toBe(200);
  expect(
    (
      await call('post', `${comments()}/${thread._id}/replies`, 'viewer').send({
        body: 'Blocked',
      })
    ).status
  ).toBe(409);
  expect(
    (
      await call('patch', `${comments()}/${thread._id}`, 'editor').send({
        isResolved: false,
      })
    ).status
  ).toBe(200);
  const reply = await call(
    'post',
    `${comments()}/${thread._id}/replies`,
    'viewer'
  ).send({ body: 'Allowed' });
  const replyId = reply.body.comment.replies[0]._id;
  expect(
    (
      await call(
        'delete',
        `${comments()}/${thread._id}/replies/${replyId}`,
        'editor'
      )
    ).status
  ).toBe(403);
  expect(
    (
      await call(
        'delete',
        `${comments()}/${thread._id}/replies/${replyId}`,
        'viewer'
      )
    ).status
  ).toBe(200);
  expect((await call('get', comments())).body.comments[0].replies).toHaveLength(
    0
  );
});
test('comments require authentication, membership, active document and valid anchor/text', async () => {
  expect((await request(app).get(comments())).status).toBe(401);
  expect((await call('get', comments(), 'outsider')).status).toBe(403);
  for (const data of [
    {},
    { ...validComment, body: ' ' },
    { ...validComment, body: 'x'.repeat(2001) },
    { ...validComment, anchor: { from: { tname: 'other' }, to: {} } },
  ])
    expect((await call('post', comments()).send(data)).status).toBe(400);
  const other = await Workspace.create({
    name: 'Other',
    ownerId: users.owner._id,
  });
  try {
    expect(
      (
        await call(
          'get',
          `/api/workspaces/${other._id}/documents/${document._id}/comments`
        )
      ).status
    ).toBe(403);
  } finally {
    await Workspace.deleteOne({ _id: other._id });
  }
  await Document.updateOne({ _id: document._id }, { isDeleted: true });
  expect((await call('get', comments())).status).toBe(404);
});
test('comment ids cannot access threads in a different document; list is paginated', async () => {
  const thread = await create();
  const another = await Document.create({
    workspaceId: workspace._id,
    createdBy: users.owner._id,
    title: 'Other',
  });
  expect(
    (
      await call(
        'patch',
        `${route()}/documents/${another._id}/comments/${thread._id}`
      ).send({ body: 'Denied' })
    ).status
  ).toBe(404);
  await Comment.insertMany(
    Array.from({ length: 51 }, () => ({
      workspaceId: workspace._id,
      documentId: document._id,
      authorId: users.owner._id,
      ...validComment,
    }))
  );
  const first = (await call('get', comments())).body;
  expect(first.comments).toHaveLength(50);
  expect(first.nextCursor).toBeTruthy();
  const second = (await call('get', `${comments()}?before=${first.nextCursor}`))
    .body;
  expect(second.comments).toHaveLength(2);
  expect(second.nextCursor).toBeNull();
});
