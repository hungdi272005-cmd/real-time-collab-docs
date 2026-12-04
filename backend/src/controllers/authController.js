import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import RefreshSession from '../models/RefreshSession.js';
import User from '../models/User.js';
import { passwordError } from '../services/passwordPolicy.js';
import { verifyGoogleIdToken } from '../services/googleAuth.js';
import {
  clearRefreshCookie,
  hashRefreshToken,
  issueRefreshToken,
  readRefreshCookie,
  REFRESH_TTL_MS,
  setRefreshCookie,
} from '../services/refreshTokens.js';
import {
  createAppError,
  sendControllerError,
  sendServerError,
} from '../utils/controllerError.js';

// Chặn giá trị không phải chuỗi (vd. { "$ne": null }) trước khi đưa vào truy vấn MongoDB.
const isText = (value) => typeof value === 'string' && value.length > 0;

const accessToken = (user) =>
  jwt.sign(
    { userId: String(user._id), sessionVersion: user.sessionVersion ?? 0 },
    process.env.JWT_SECRET,
    { expiresIn: '15m' }
  );

const userPayload = (user) => ({
  id: user._id,
  name: user.name,
  email: user.email,
});

const sendAuthPayload = async (res, user, status = 200) => {
  const refreshToken = issueRefreshToken();
  await RefreshSession.create({
    userId: user._id,
    tokenHash: hashRefreshToken(refreshToken),
    sessionVersion: user.sessionVersion ?? 0,
    expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
  });
  setRefreshCookie(res, refreshToken);
  return res.status(status).json({
    message: 'Đăng nhập thành công',
    token: accessToken(user),
    user: userPayload(user),
  });
};

const normalizeEmail = (email) => email.trim().toLowerCase();

const findUserByEmail = async (email) =>
  User.findOne({
    email: new RegExp(`^${email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'),
  });

const googleLinkRequired = (res) =>
  res.status(409).json({
    code: 'GOOGLE_LINK_REQUIRED',
    message:
      'Email Google đã thuộc tài khoản SyncDoc. Hãy đăng nhập tài khoản đó bằng mật khẩu rồi xác minh Google để liên kết.',
  });

// [POST] /api/auth/google — nhận ID token do Google Identity Services cấp.
export const googleLogin = async (req, res) => {
  try {
    if (!isText(req.body?.credential))
      throw createAppError('Thiếu thông tin xác thực Google', 400);

    const identity = await verifyGoogleIdToken(req.body.credential);
    let user = await User.findOne({ googleSub: identity.sub });
    if (user) return sendAuthPayload(res, user);

    user = await findUserByEmail(identity.email);
    if (user) return googleLinkRequired(res);

    user = await User.create({
      name: identity.name || identity.email.split('@')[0],
      email: normalizeEmail(identity.email),
      googleSub: identity.sub,
    });
    return sendAuthPayload(res, user);
  } catch (error) {
    if (error.code === 11000) {
      try {
        const identity = await verifyGoogleIdToken(req.body?.credential);
        const linkedUser = await User.findOne({ googleSub: identity.sub });
        if (linkedUser) return sendAuthPayload(res, linkedUser);
        const existingUser = await findUserByEmail(identity.email);
        if (existingUser) return googleLinkRequired(res);
      } catch (retryError) {
        return sendControllerError(res, retryError);
      }
    }
    return sendControllerError(res, error);
  }
};

// [POST] /api/auth/google/link — yêu cầu phiên SyncDoc hợp lệ và cùng email đã xác minh.
export const linkGoogleAccount = async (req, res) => {
  try {
    if (!isText(req.body?.credential))
      throw createAppError('Thiếu thông tin xác thực Google', 400);

    const identity = await verifyGoogleIdToken(req.body.credential);
    const user = await User.findById(req.user.id);
    if (!user) throw createAppError('Không tìm thấy tài khoản', 404);
    if (normalizeEmail(user.email) !== identity.email)
      throw createAppError(
        'Email Google phải trùng email của tài khoản SyncDoc đang đăng nhập',
        403
      );

    const owner = await User.findOne({ googleSub: identity.sub });
    if (owner && String(owner._id) !== String(user._id))
      throw createAppError('Tài khoản Google này đã được liên kết', 409);
    if (user.googleSub && user.googleSub !== identity.sub)
      throw createAppError(
        'Tài khoản SyncDoc đã liên kết với Google khác',
        409
      );

    if (!user.googleSub) {
      user.googleSub = identity.sub;
      await user.save();
    }
    return res.status(200).json({ message: 'Đã liên kết tài khoản Google' });
  } catch (error) {
    if (error.code === 11000)
      return sendControllerError(
        res,
        createAppError(
          'Tài khoản Google đã được liên kết với tài khoản khác',
          409
        )
      );
    return sendControllerError(res, error);
  }
};

// [POST] /api/auth/register
export const register = async (req, res) => {
  try {
    const { name, email, password } = req.body;

    // --- 1. VALIDATION DỮ LIỆU ĐẦU VÀO ---
    if (![name, email, password].every(isText)) {
      return res.status(400).json({
        message: 'Vui lòng điền đầy đủ thông tin (name, email, password)',
      });
    }

    // Kiểm tra định dạng email
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return res.status(400).json({ message: 'Định dạng email không hợp lệ' });
    }

    const validationError = passwordError(password);
    if (validationError)
      return res.status(400).json({ message: validationError });
    // ------------------------------------

    // 2. Kiểm tra email đã tồn tại chưa
    const normalizedEmail = normalizeEmail(email);
    const existingUser = await findUserByEmail(normalizedEmail);
    if (existingUser) {
      return res.status(400).json({ message: 'Email này đã được sử dụng' });
    }

    // 2. Băm mật khẩu (Hash password)
    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);

    // 3. Tạo user mới và lưu vào database
    const newUser = new User({
      name,
      email: normalizedEmail,
      passwordHash,
    });
    await newUser.save();

    res.status(201).json({ message: 'Đăng ký tài khoản thành công!' });
  } catch (error) {
    sendServerError(res, error);
  }
};

// [POST] /api/auth/login
export const login = async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!isText(email) || !isText(password)) {
      return res
        .status(400)
        .json({ message: 'Tài khoản hoặc mật khẩu không chính xác' });
    }

    // 1. Tìm user theo email
    const user = await findUserByEmail(email);
    if (!user?.passwordHash) {
      return res
        .status(400)
        .json({ message: 'Tài khoản hoặc mật khẩu không chính xác' });
    }

    // 2. Kiểm tra mật khẩu
    const isMatch = await bcrypt.compare(password, user.passwordHash);
    if (!isMatch) {
      return res
        .status(400)
        .json({ message: 'Tài khoản hoặc mật khẩu không chính xác' });
    }

    // 4. Trả về thông tin user và token (không trả về passwordHash)
    await sendAuthPayload(res, user);
  } catch (error) {
    sendServerError(res, error);
  }
};

// Xoay refresh token sau mỗi lần dùng; chỉ lưu hash trong MongoDB.
export const refresh = async (req, res) => {
  const rawToken = readRefreshCookie(req);
  if (!rawToken) {
    clearRefreshCookie(res);
    return res
      .status(401)
      .json({ message: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.' });
  }
  try {
    const session = await RefreshSession.findOneAndDelete({
      tokenHash: hashRefreshToken(rawToken),
      expiresAt: { $gt: new Date() },
    });
    if (!session) {
      clearRefreshCookie(res);
      return res
        .status(401)
        .json({
          message: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
        });
    }
    const user = await User.findById(session.userId).select(
      'name email sessionVersion'
    );
    if (!user || (user.sessionVersion ?? 0) !== session.sessionVersion) {
      clearRefreshCookie(res);
      return res
        .status(401)
        .json({
          message: 'Phiên đăng nhập đã kết thúc. Vui lòng đăng nhập lại.',
        });
    }
    return sendAuthPayload(res, user);
  } catch (error) {
    return sendServerError(res, error);
  }
};

export const logout = async (req, res) => {
  try {
    const rawToken = readRefreshCookie(req);
    if (rawToken)
      await RefreshSession.deleteOne({ tokenHash: hashRefreshToken(rawToken) });
    clearRefreshCookie(res);
    return res.status(204).end();
  } catch (error) {
    return sendServerError(res, error);
  }
};
