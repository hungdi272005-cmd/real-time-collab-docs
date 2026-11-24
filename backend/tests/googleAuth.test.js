import { jest } from '@jest/globals';
import path from 'node:path';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';

process.env.MONGOMS_DOWNLOAD_DIR = path.resolve('test-cache/mongodb-binaries');
process.env.JWT_SECRET = 'google-auth-test-secret';

const identities = new Map([
  [
    'new-google-user',
    { sub: 'google-sub-1', email: 'new.user@example.com', name: 'New User' },
  ],
  [
    'existing-email',
    { sub: 'google-sub-existing', email: 'member@example.com', name: 'Member' },
  ],
  [
    'different-email',
    { sub: 'google-sub-other', email: 'other@example.com', name: 'Other' },
  ],
  [
    'already-linked',
    { sub: 'google-sub-1', email: 'new.user@example.com', name: 'New User' },
  ],
]);

const verifyGoogleIdToken = jest.fn(async (credential) => {
  const identity = identities.get(credential);
  if (!identity)
    throw Object.assign(new Error('Invalid Google token'), { statusCode: 401 });
  return identity;
});

jest.unstable_mockModule('../src/services/googleAuth.js', () => ({
  verifyGoogleIdToken,
}));

const [{ default: app }, { default: User }] = await Promise.all([
  import('../src/app.js'),
  import('../src/models/User.js'),
]);

let mongoServer;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  await User.init();
});

beforeEach(async () => {
  await User.deleteMany({});
  verifyGoogleIdToken.mockClear();
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

const signedInToken = (user) =>
  jwt.sign(
    { userId: String(user._id), sessionVersion: user.sessionVersion ?? 0 },
    process.env.JWT_SECRET,
    { expiresIn: '1d' }
  );

describe('Google authentication API', () => {
  test('creates a passwordless account and issues a SyncDoc session', async () => {
    const response = await request(app)
      .post('/api/auth/google')
      .send({ credential: 'new-google-user' });

    expect(response.status).toBe(200);
    expect(response.body.token).toEqual(expect.any(String));
    expect(response.body.user.email).toBe('new.user@example.com');
    const user = await User.findOne({ googleSub: 'google-sub-1' });
    expect(user).toBeTruthy();
    expect(user.passwordHash).toBeUndefined();
  });

  test('logs the same Google identity into the existing account', async () => {
    const user = await User.create({
      name: 'New User',
      email: 'new.user@example.com',
      googleSub: 'google-sub-1',
    });

    const response = await request(app)
      .post('/api/auth/google')
      .send({ credential: 'already-linked' });

    expect(response.status).toBe(200);
    expect(response.body.user.id).toBe(String(user._id));
    expect(await User.countDocuments({})).toBe(1);
  });

  test('does not silently link Google to an account with the same email', async () => {
    const user = await User.create({
      name: 'Existing Member',
      email: 'member@example.com',
      passwordHash: 'existing-password-hash',
    });

    const response = await request(app)
      .post('/api/auth/google')
      .send({ credential: 'existing-email' });

    expect(response.status).toBe(409);
    expect(response.body.code).toBe('GOOGLE_LINK_REQUIRED');
    const unchanged = await User.findById(user._id);
    expect(unchanged.googleSub).toBeUndefined();
    expect(await User.countDocuments({ email: /member@example\.com/i })).toBe(
      1
    );
  });

  test('requires an authenticated account and matching verified email to link Google', async () => {
    const user = await User.create({
      name: 'Existing Member',
      email: 'member@example.com',
      passwordHash: 'existing-password-hash',
    });
    const token = signedInToken(user);

    const unauthorized = await request(app)
      .post('/api/auth/google/link')
      .send({ credential: 'existing-email' });
    expect(unauthorized.status).toBe(401);

    const mismatch = await request(app)
      .post('/api/auth/google/link')
      .set('Authorization', `Bearer ${token}`)
      .send({ credential: 'different-email' });
    expect(mismatch.status).toBe(403);

    const linked = await request(app)
      .post('/api/auth/google/link')
      .set('Authorization', `Bearer ${token}`)
      .send({ credential: 'existing-email' });
    expect(linked.status).toBe(200);
    expect((await User.findById(user._id)).googleSub).toBe(
      'google-sub-existing'
    );
  });

  test('rejects a Google identity already attached to a different account', async () => {
    const first = await User.create({
      name: 'New User',
      email: 'new.user@example.com',
      googleSub: 'google-sub-existing',
    });
    const second = await User.create({
      name: 'Member',
      email: 'member@example.com',
      passwordHash: 'existing-password-hash',
    });

    const response = await request(app)
      .post('/api/auth/google/link')
      .set('Authorization', `Bearer ${signedInToken(second)}`)
      .send({ credential: 'existing-email' });

    expect(response.status).toBe(409);
    expect((await User.findById(first._id)).googleSub).toBe(
      'google-sub-existing'
    );
    expect((await User.findById(second._id)).googleSub).toBeUndefined();
  });

  test('rejects missing and invalid credentials', async () => {
    const missing = await request(app).post('/api/auth/google').send({});
    expect(missing.status).toBe(400);

    const invalid = await request(app)
      .post('/api/auth/google')
      .send({ credential: 'invalid-token' });
    expect(invalid.status).toBe(401);
  });
});
