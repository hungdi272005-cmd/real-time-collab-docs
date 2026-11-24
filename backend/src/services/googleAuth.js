import { OAuth2Client } from 'google-auth-library';
import { createAppError } from '../utils/controllerError.js';

export const verifyGoogleIdToken = async (idToken) => {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId)
    throw createAppError('Đăng nhập Google chưa được cấu hình', 503);

  try {
    const client = new OAuth2Client(clientId);
    const ticket = await client.verifyIdToken({ idToken, audience: clientId });
    const payload = ticket.getPayload();
    if (!payload?.sub || !payload.email || payload.email_verified !== true)
      throw new Error('Required Google identity claims are missing');

    return {
      sub: payload.sub,
      email: payload.email.trim().toLowerCase(),
      name: payload.name.trim(),
    };
  } catch {
    throw createAppError(
      'Thông tin xác thực Google không hợp lệ hoặc đã hết hạn',
      401
    );
  }
};
