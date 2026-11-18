import { jest } from '@jest/globals';
import http from 'node:http';
import request from 'supertest';
import express from 'express';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcrypt';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { io as connect } from 'socket.io-client';
import app from '../src/app.js';
import User from '../src/models/User.js';
import Workspace from '../src/models/Workspace.js';
import WorkspaceMember from '../src/models/WorkspaceMember.js';
import Document from '../src/models/Document.js';
import { passwordMailer } from '../src/services/passwordMailer.js';
import { resetHash } from '../src/controllers/passwordController.js';
import { createPasswordLimiter } from '../src/middleware/rateLimit.js';
import { getRealtimeAccess } from '../src/services/realtimeAuthorization.js';
import { attachChatSocket } from '../src/socket/chatSocket.js';

jest.setTimeout(60000);
const email = 'password.test@example.com';
const initial = 'Initial@123';
const nextPassword = 'Changed@123';
let mongo;
let user;
let token;
let mail;
let server;
let chat;
const clients = [];
const api = () => request(app);
const change = (body, access = token) =>
  api()
    .post('/api/auth/change-password')
    .set('Authorization', `Bearer ${access}`)
    .send(body);
const forgot = (address = email) =>
  api().post('/api/auth/forgot-password').send({ email: address });
const reset = (value, password = nextPassword) =>
  api()
    .post('/api/auth/reset-password')
    .send({ token: value, newPassword: password });
const authenticate = (access = token) =>
  api().get('/api/workspaces').set('Authorization', `Bearer ${access}`);
const waitUntil = async (check) => {
  const deadline = Date.now() + 5000;
  while (!check()) {
    if (Date.now() > deadline)
      throw new Error('Timed out waiting for revoked session');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
};
beforeAll(async () => {
  process.env.JWT_SECRET = 'password-management-test';
  if (process.env.TEST_MONGODB_URI)
    await mongoose.connect(process.env.TEST_MONGODB_URI);
  else {
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
  }
  server = http.createServer(app);
  chat = attachChatSocket(server, { sweepIntervalMs: 30 });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
});
beforeEach(async () => {
  await Promise.all([
    User.deleteMany({}),
    Workspace.deleteMany({}),
    WorkspaceMember.deleteMany({}),
    Document.deleteMany({}),
  ]);
  await api()
    .post('/api/auth/register')
    .send({ name: 'Password test', email, password: initial })
    .expect(201);
  user = await User.findOne({ email });
  token = (
    await api().post('/api/auth/login').send({ email, password: initial })
  ).body.token;
  mail = jest.spyOn(passwordMailer, 'sendReset').mockResolvedValue(undefined);
});
afterEach(() => {
  clients.splice(0).forEach((socket) => socket.disconnect());
  jest.restoreAllMocks();
});
afterAll(async () => {
  await chat.close();
  await mongoose.disconnect();
  if (mongo) await mongo.stop();
});

test('changes password, invalidates old JWT and pending reset token, accepts new login', async () => {
  await forgot().expect(200);
  const resetToken = mail.mock.calls[0][1];
  await change({ currentPassword: initial, newPassword: nextPassword }).expect(
    200
  );
  await authenticate().expect(401);
  await reset(resetToken, 'Another@123').expect(400);
  await api()
    .post('/api/auth/login')
    .send({ email, password: initial })
    .expect(400);
  const login = await api()
    .post('/api/auth/login')
    .send({ email, password: nextPassword })
    .expect(200);
  expect(jwt.decode(login.body.token).sessionVersion).toBe(1);
  await authenticate(login.body.token).expect(200);
  expect(login.body.user).not.toHaveProperty('passwordHash');
});

test('rejects unauthenticated, wrong current, weak, oversized and reused passwords', async () => {
  await api().post('/api/auth/change-password').send({}).expect(401);
  for (const body of [
    { currentPassword: 'Wrong@123', newPassword: nextPassword },
    { currentPassword: initial, newPassword: 'weak' },
    { currentPassword: initial, newPassword: initial },
    { currentPassword: {}, newPassword: nextPassword },
    { currentPassword: initial, newPassword: 'Aa@1' + 'x'.repeat(69) },
  ])
    await change(body).expect(400);
  await authenticate().expect(200);
});

test('forgot response does not reveal account existence; stores only a hash and enforces cooldown', async () => {
  const known = await forgot().expect(200);
  const unknown = await forgot('unknown@example.com').expect(200);
  expect(known.body).toEqual(unknown.body);
  const raw = mail.mock.calls[0][1];
  expect(raw).toMatch(/^[a-f0-9]{64}$/);
  expect(JSON.stringify(known.body)).not.toContain(raw);
  const stored = await User.findById(user._id).select(
    '+passwordResetHash +passwordResetExpiresAt'
  );
  expect(stored.passwordResetHash).toBe(resetHash(raw));
  expect(stored.passwordResetHash).not.toBe(raw);
  expect(stored.passwordResetExpiresAt.getTime()).toBeGreaterThan(Date.now());
  expect(
    (await User.findById(user._id).lean()).passwordResetHash
  ).toBeUndefined();
  await forgot().expect(200);
  expect(mail).toHaveBeenCalledTimes(1);
});

test('a new request after cooldown invalidates the previous reset link', async () => {
  await forgot().expect(200);
  const first = mail.mock.calls[0][1];
  await User.updateOne(
    { _id: user._id },
    { passwordResetRequestedAt: new Date(Date.now() - 61000) }
  );
  await forgot().expect(200);
  const second = mail.mock.calls[1][1];
  await reset(first).expect(400);
  await reset(second).expect(200);
});

test('reset is single use, revokes access and does not log the user in automatically', async () => {
  await forgot().expect(200);
  const raw = mail.mock.calls[0][1];
  const result = await reset(raw).expect(200);
  expect(result.body.token).toBeUndefined();
  await reset(raw, 'Another@123').expect(400);
  await authenticate().expect(401);
  expect(
    await bcrypt.compare(
      nextPassword,
      (await User.findById(user._id)).passwordHash
    )
  ).toBe(true);
});

test('only one simultaneous reset request can consume the token', async () => {
  await forgot();
  const raw = mail.mock.calls[0][1];
  const results = await Promise.all([reset(raw), reset(raw, 'Another@123')]);
  expect(results.map((result) => result.status).sort()).toEqual([200, 400]);
  expect((await User.findById(user._id)).sessionVersion).toBe(1);
});

test('only one simultaneous password change succeeds', async () => {
  const results = await Promise.all([
    change({ currentPassword: initial, newPassword: nextPassword }),
    change({ currentPassword: initial, newPassword: 'Another@123' }),
  ]);
  expect(results.map((result) => result.status).sort()).toEqual([200, 401]);
});

test('rejects invalid/expired tokens and weak or reused reset password', async () => {
  for (const raw of [undefined, {}, 'bad', 'a'.repeat(64)])
    await reset(raw).expect(400);
  await forgot();
  const raw = mail.mock.calls[0][1];
  await reset(raw, initial).expect(400);
  await reset(raw, 'weak').expect(400);
  await User.updateOne(
    { _id: user._id },
    { passwordResetExpiresAt: new Date(0) }
  );
  await reset(raw).expect(400);
  await authenticate().expect(200);
});

test('failed SMTP never exposes an account or leaves a usable reset token', async () => {
  mail.mockRejectedValueOnce(new Error('private SMTP detail'));
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  const result = await forgot().expect(200);
  expect(result.body).toEqual((await forgot('unknown@example.com')).body);
  expect(JSON.stringify(log.mock.calls)).not.toContain('private SMTP detail');
  await reset(mail.mock.calls[0][1]).expect(400);
});

test('passwordless accounts do not send reset mail or crash login/change', async () => {
  await User.updateOne({ _id: user._id }, { $unset: { passwordHash: '' } });
  await forgot().expect(200);
  expect(mail).not.toHaveBeenCalled();
  await change({ currentPassword: initial, newPassword: nextPassword }).expect(
    400
  );
  await api()
    .post('/api/auth/login')
    .send({ email, password: initial })
    .expect(400);
});

test('legacy versionless JWT works only until the first password change', async () => {
  const legacy = jwt.sign({ userId: String(user._id) }, process.env.JWT_SECRET);
  await User.updateOne({ _id: user._id }, { $unset: { sessionVersion: '' } });
  await authenticate(legacy).expect(200);
  await change(
    { currentPassword: initial, newPassword: nextPassword },
    legacy
  ).expect(200);
  await authenticate(legacy).expect(401);
});

test('Yjs tickets retain session version and old access is revoked after password change', async () => {
  const workspace = await Workspace.create({
    name: 'Session test',
    ownerId: user._id,
  });
  await WorkspaceMember.create({
    workspaceId: workspace._id,
    userId: user._id,
    role: 'owner',
  });
  const doc = await Document.create({
    title: 'Session test',
    workspaceId: workspace._id,
    createdBy: user._id,
  });
  const path = `/api/workspaces/${workspace._id}/documents/${doc._id}/yjs-ticket`;
  const ticket = await api()
    .post(path)
    .set('Authorization', `Bearer ${token}`)
    .expect(200);
  const claims = jwt.decode(ticket.body.ticket);
  expect(claims.sessionVersion).toBe(0);
  const identity = {
    userId: String(user._id),
    workspaceId: String(workspace._id),
    documentId: String(doc._id),
    sessionVersion: claims.sessionVersion,
  };
  expect(await getRealtimeAccess(identity)).toEqual({ role: 'owner' });
  await change({ currentPassword: initial, newPassword: nextPassword }).expect(
    200
  );
  expect(await getRealtimeAccess(identity)).toEqual({
    reason: 'session-revoked',
  });
  await api().post(path).set('Authorization', `Bearer ${token}`).expect(401);
});

test('idle chat connection disconnects after password change and old token cannot reconnect', async () => {
  const socket = connect(`http://127.0.0.1:${server.address().port}`, {
    auth: { token },
    transports: ['websocket'],
    reconnection: false,
  });
  clients.push(socket);
  let connected = false;
  let revoked = 0;
  socket.on('connect', () => {
    connected = true;
  });
  socket.on('auth:revoked', () => {
    revoked += 1;
  });
  await waitUntil(() => connected);
  await change({ currentPassword: initial, newPassword: nextPassword }).expect(
    200
  );
  await waitUntil(() => !socket.connected && revoked === 1);
  const retry = connect(`http://127.0.0.1:${server.address().port}`, {
    auth: { token },
    transports: ['websocket'],
    reconnection: false,
  });
  clients.push(retry);
  let error;
  retry.on('connect_error', (cause) => {
    error = cause.message;
  });
  await waitUntil(() => error);
  expect(error).toBe('unauthorized');
});

test('password endpoints reject injected email values and rate limiter returns 429', async () => {
  for (const email of [{ $ne: null }, '', 'bad'])
    await forgot(email).expect(400);
  const limited = express();
  limited.post('/password', createPasswordLimiter({ limit: 1 }), (_req, res) =>
    res.sendStatus(200)
  );
  await request(limited).post('/password').expect(200);
  await request(limited).post('/password').expect(429);
});
