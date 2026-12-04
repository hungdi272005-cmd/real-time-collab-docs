import { createHash, randomBytes } from 'node:crypto';

export const REFRESH_COOKIE = 'syncdoc_refresh';
export const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export const hashRefreshToken = (token) =>
  createHash('sha256').update(token).digest('hex');

export const readRefreshCookie = (req) => {
  const cookieHeader = req.headers.cookie || '';
  const prefix = `${REFRESH_COOKIE}=`;
  const entry = cookieHeader
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix));
  if (!entry) return null;
  try {
    return decodeURIComponent(entry.slice(prefix.length)) || null;
  } catch {
    return null;
  }
};

export const issueRefreshToken = () => randomBytes(32).toString('base64url');

const cookieOptions = () => {
  const secure = process.env.NODE_ENV === 'production';
  return {
    httpOnly: true,
    secure,
    sameSite: secure ? 'None' : 'Lax',
    path: '/api/auth',
  };
};

export const setRefreshCookie = (res, token) => {
  res.cookie(REFRESH_COOKIE, token, {
    ...cookieOptions(),
    maxAge: REFRESH_TTL_MS,
  });
};

export const clearRefreshCookie = (res) => {
  res.clearCookie(REFRESH_COOKIE, cookieOptions());
};
