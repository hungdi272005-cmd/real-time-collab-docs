import { jest } from '@jest/globals';
import nodemailer from 'nodemailer';
import { passwordMailer } from '../src/services/passwordMailer.js';

const original = { ...process.env };
const originalFetch = global.fetch;
beforeEach(() => {
  delete process.env.RESEND_API_KEY;
  delete process.env.BREVO_API_KEY;
});
afterEach(() => {
  process.env = { ...original };
  global.fetch = originalFetch;
  jest.restoreAllMocks();
});

test('SMTP message uses trusted origin and fragment token, never HTTP query or caller host', async () => {
  process.env.SMTP_HOST = 'smtp.test.invalid';
  process.env.SMTP_FROM = 'SyncDoc <no-reply@test.invalid>';
  process.env.PASSWORD_RESET_ORIGIN = 'https://app.test.invalid';
  const sendMail = jest.fn().mockResolvedValue({});
  const close = jest.fn();
  const transport = jest
    .spyOn(nodemailer, 'createTransport')
    .mockReturnValue({ sendMail, close });
  await passwordMailer.sendReset('user@test.invalid', 'a'.repeat(64));
  const email = sendMail.mock.calls[0][0];
  expect(email.to).toBe('user@test.invalid');
  expect(email.text).toContain(
    'https://app.test.invalid/reset-password#token=' + 'a'.repeat(64)
  );
  expect(email.text).not.toContain('?token=');
  expect(transport.mock.calls[0][0].disableFileAccess).toBe(true);
  expect(close).toHaveBeenCalledTimes(1);
});

test('production rejects non-HTTPS reset origins before contacting SMTP or API', async () => {
  process.env.NODE_ENV = 'production';
  process.env.PASSWORD_RESET_ORIGIN = 'http://example.com';
  const transport = jest.spyOn(nodemailer, 'createTransport');
  await expect(
    passwordMailer.sendReset('user@test.invalid', 'token')
  ).rejects.toThrow('Invalid reset origin');
  expect(transport).not.toHaveBeenCalled();
});

test('Resend API sends reset email with Bearer token and fragment token', async () => {
  process.env.RESEND_API_KEY = 're_test_key_123';
  process.env.EMAIL_FROM = 'SyncDoc <no-reply@syncdoc.app>';
  process.env.PASSWORD_RESET_ORIGIN = 'https://app.test.invalid';

  const mockFetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ id: 'email_123' }),
  });
  global.fetch = mockFetch;

  await passwordMailer.sendReset('user@test.invalid', 'token_resend_456');

  expect(mockFetch).toHaveBeenCalledTimes(1);
  const [url, options] = mockFetch.mock.calls[0];
  expect(url).toBe('https://api.resend.com/emails');
  expect(options.method).toBe('POST');
  expect(options.headers['Authorization']).toBe('Bearer re_test_key_123');
  expect(options.headers['Content-Type']).toBe('application/json');

  const body = JSON.parse(options.body);
  expect(body.from).toBe('SyncDoc <no-reply@syncdoc.app>');
  expect(body.to).toEqual(['user@test.invalid']);
  expect(body.text).toContain(
    'https://app.test.invalid/reset-password#token=token_resend_456'
  );
  expect(body.text).not.toContain('?token=');
});

test('Brevo API sends reset email with api-key header and parsed sender', async () => {
  process.env.BREVO_API_KEY = 'xkeysib-test-789';
  process.env.EMAIL_FROM = 'Admin <admin@syncdoc.app>';
  process.env.PASSWORD_RESET_ORIGIN = 'https://app.test.invalid';

  const mockFetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ messageId: 'brevo_msg_123' }),
  });
  global.fetch = mockFetch;

  await passwordMailer.sendReset('user@test.invalid', 'token_brevo_789');

  expect(mockFetch).toHaveBeenCalledTimes(1);
  const [url, options] = mockFetch.mock.calls[0];
  expect(url).toBe('https://api.brevo.com/v3/smtp/email');
  expect(options.method).toBe('POST');
  expect(options.headers['api-key']).toBe('xkeysib-test-789');

  const body = JSON.parse(options.body);
  expect(body.sender).toEqual({ name: 'Admin', email: 'admin@syncdoc.app' });
  expect(body.to).toEqual([{ email: 'user@test.invalid' }]);
  expect(body.textContent).toContain(
    'https://app.test.invalid/reset-password#token=token_brevo_789'
  );
});

test('throws descriptive error when Resend or Brevo HTTP API fails', async () => {
  process.env.RESEND_API_KEY = 're_test_fail';
  process.env.EMAIL_FROM = 'SyncDoc <no-reply@syncdoc.app>';
  process.env.PASSWORD_RESET_ORIGIN = 'https://app.test.invalid';

  global.fetch = jest.fn().mockResolvedValue({
    ok: false,
    status: 403,
    text: async () => 'Domain not verified',
  });

  await expect(
    passwordMailer.sendReset('user@test.invalid', 'token')
  ).rejects.toThrow('Resend email failed: HTTP 403');
});

test('API providers require a configured sender instead of using another provider domain', async () => {
  delete process.env.EMAIL_FROM;
  delete process.env.SMTP_FROM;
  process.env.PASSWORD_RESET_ORIGIN = 'https://app.test.invalid';
  global.fetch = jest.fn();

  process.env.BREVO_API_KEY = 'xkeysib-test';
  await expect(
    passwordMailer.sendReset('user@test.invalid', 'token')
  ).rejects.toThrow('Email sender not configured');

  delete process.env.BREVO_API_KEY;
  process.env.RESEND_API_KEY = 're_test';
  await expect(
    passwordMailer.sendReset('user@test.invalid', 'token')
  ).rejects.toThrow('Email sender not configured');
  expect(global.fetch).not.toHaveBeenCalled();
});

test('Brevo failure reports only HTTP status, not provider response content', async () => {
  process.env.BREVO_API_KEY = 'xkeysib-test';
  process.env.EMAIL_FROM = 'Admin <admin@syncdoc.app>';
  process.env.PASSWORD_RESET_ORIGIN = 'https://app.test.invalid';
  global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 403 });

  await expect(
    passwordMailer.sendReset('user@test.invalid', 'token')
  ).rejects.toThrow('Brevo email failed: HTTP 403');
});

test('throws when neither HTTPS API nor SMTP is configured', async () => {
  process.env.PASSWORD_RESET_ORIGIN = 'https://app.test.invalid';
  delete process.env.RESEND_API_KEY;
  delete process.env.BREVO_API_KEY;
  delete process.env.SMTP_HOST;

  await expect(
    passwordMailer.sendReset('user@test.invalid', 'token')
  ).rejects.toThrow('Email service not configured');
});
