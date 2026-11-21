import jwt from 'jsonwebtoken';
import { readSessionUser, sessionMatches } from '../services/authSession.js';
import { sendServerError } from '../utils/controllerError.js';

export const authenticate = async (req, res, next) => {
  let claims;
  try {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) throw new Error('Missing token');
    claims = jwt.verify(header.slice(7), process.env.JWT_SECRET, {
      algorithms: ['HS256'],
    });
    if (claims.purpose || typeof claims.userId !== 'string')
      throw new Error('Invalid access token');
  } catch {
    return res.status(401).json({
      message:
        'Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.',
    });
  }
  try {
    const user = await readSessionUser(claims.userId);
    if (!sessionMatches(user, claims.sessionVersion ?? 0)) {
      return res.status(401).json({
        message: 'Phiên đăng nhập đã kết thúc. Vui lòng đăng nhập lại.',
      });
    }
    req.user = { id: claims.userId, sessionVersion: user.sessionVersion ?? 0 };
    return next();
  } catch (error) {
    return sendServerError(res, error);
  }
};
