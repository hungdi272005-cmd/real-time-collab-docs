import { jest } from '@jest/globals';
import nodemailer from 'nodemailer';
import { passwordMailer } from '../src/services/passwordMailer.js';

const original = { ...process.env };
afterEach(() => {
  process.env = { ...original };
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
test('production rejects non-HTTPS reset origins before contacting SMTP', async () => {
  process.env.NODE_ENV = 'production';
  process.env.PASSWORD_RESET_ORIGIN = 'http://example.com';
  const transport = jest.spyOn(nodemailer, 'createTransport');
  await expect(
    passwordMailer.sendReset('user@test.invalid', 'token')
  ).rejects.toThrow('Invalid reset origin');
  expect(transport).not.toHaveBeenCalled();
});
