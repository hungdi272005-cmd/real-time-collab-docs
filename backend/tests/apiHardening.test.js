import { jest } from '@jest/globals';
import express from 'express';
import request from 'supertest';
import app from '../src/app.js';
import User from '../src/models/User.js';
import {
  createLoginLimiter,
  createRegisterLimiter,
} from '../src/middleware/rateLimit.js';

beforeAll(() => {
  process.env.JWT_SECRET = 'test-secret';
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('CORS', () => {
  test('allows the configured frontend origin', async () => {
    const response = await request(app)
      .get('/')
      .set('Origin', 'http://localhost:5173');

    expect(response.headers['access-control-allow-origin']).toBe(
      'http://localhost:5173'
    );
  });

  test('does not allow other origins', async () => {
    const response = await request(app)
      .options('/api/auth/login')
      .set('Origin', 'https://evil.example')
      .set('Access-Control-Request-Method', 'POST');

    expect(response.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('error responses', () => {
  test('does not advertise Express', async () => {
    const response = await request(app).get('/');

    expect(response.headers['x-powered-by']).toBeUndefined();
  });

  test('hides internal error details on 500', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest
      .spyOn(User, 'findOne')
      .mockRejectedValue(new Error('connect ECONNREFUSED mongodb://secret'));

    const response = await request(app)
      .post('/api/auth/login')
      .send({ email: 'user@example.com', password: 'Auth@123' });

    expect(response.status).toBe(500);
    expect(response.body).toEqual({ message: 'Lỗi server' });
    expect(console.error).toHaveBeenCalled();
  });

  test('answers malformed JSON with a JSON 400 instead of a stack trace', async () => {
    const response = await request(app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email":');

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ message: 'Dữ liệu JSON không hợp lệ' });
  });
});

describe('auth input validation', () => {
  test('rejects query operators in login credentials before querying', async () => {
    const findOne = jest.spyOn(User, 'findOne');

    const response = await request(app)
      .post('/api/auth/login')
      .send({ email: { $ne: null }, password: 'Auth@123' });

    expect(response.status).toBe(400);
    expect(findOne).not.toHaveBeenCalled();
  });

  test('rejects non-string fields on register', async () => {
    const findOne = jest.spyOn(User, 'findOne');

    const response = await request(app)
      .post('/api/auth/register')
      .send({ name: { a: 1 }, email: 'a@example.com', password: 'Auth@123' });

    expect(response.status).toBe(400);
    expect(findOne).not.toHaveBeenCalled();
  });
});

describe('auth rate limiting', () => {
  const createTestApp = (limiter, handler) => {
    const testApp = express();
    testApp.post('/', limiter, handler);
    return testApp;
  };

  test('blocks login after too many failed attempts', async () => {
    const testApp = createTestApp(createLoginLimiter({ limit: 2 }), (_, res) =>
      res.status(400).json({ message: 'sai' })
    );

    expect((await request(testApp).post('/')).status).toBe(400);
    expect((await request(testApp).post('/')).status).toBe(400);
    const blocked = await request(testApp).post('/');

    expect(blocked.status).toBe(429);
    expect(blocked.body.message).toMatch(/Đăng nhập sai quá nhiều lần/);
  });

  test('does not count successful logins', async () => {
    const testApp = createTestApp(createLoginLimiter({ limit: 2 }), (_, res) =>
      res.status(200).json({})
    );

    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect((await request(testApp).post('/')).status).toBe(200);
    }
  });

  test('limits registrations even when they succeed', async () => {
    const testApp = createTestApp(
      createRegisterLimiter({ limit: 1 }),
      (_, res) => res.status(201).json({})
    );

    expect((await request(testApp).post('/')).status).toBe(201);
    expect((await request(testApp).post('/')).status).toBe(429);
  });
});
