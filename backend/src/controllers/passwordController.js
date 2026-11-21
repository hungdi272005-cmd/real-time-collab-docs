import { randomBytes, createHash } from 'node:crypto';
import bcrypt from 'bcrypt';
import User from '../models/User.js';
import { passwordError } from '../services/passwordPolicy.js';
import { passwordMailer } from '../services/passwordMailer.js';
import { sendServerError } from '../utils/controllerError.js';

const generic =
  'Nếu email tồn tại và hỗ trợ đặt lại mật khẩu, hướng dẫn sẽ được gửi. Vui lòng kiểm tra hộp thư và thư rác.';
const invalidToken =
  'Liên kết không hợp lệ hoặc đã hết hạn. Vui lòng yêu cầu liên kết mới.';
export const resetHash = (token) =>
  createHash('sha256').update(token).digest('hex');
const resetFields = {
  passwordResetHash: '',
  passwordResetExpiresAt: '',
  passwordResetRequestedAt: '',
};
const sameVersion = (version) =>
  version === 0
    ? { $or: [{ sessionVersion: 0 }, { sessionVersion: { $exists: false } }] }
    : { sessionVersion: version };

export const changePassword = async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    const error = passwordError(newPassword);
    if (
      error ||
      typeof currentPassword !== 'string' ||
      Buffer.byteLength(currentPassword) > 72
    ) {
      return res
        .status(400)
        .json({ message: error || 'Vui lòng nhập mật khẩu hiện tại.' });
    }
    const user = await User.findById(req.user.id);
    if (!user?.passwordHash)
      return res.status(400).json({
        message:
          'Tài khoản này không hỗ trợ đổi mật khẩu bằng mật khẩu hiện tại.',
      });
    if (!(await bcrypt.compare(currentPassword, user.passwordHash))) {
      return res
        .status(400)
        .json({ message: 'Mật khẩu hiện tại không chính xác.' });
    }
    if (currentPassword === newPassword)
      return res
        .status(400)
        .json({ message: 'Mật khẩu mới phải khác mật khẩu hiện tại.' });
    const passwordHash = await bcrypt.hash(newPassword, 10);
    const result = await User.updateOne(
      {
        _id: user._id,
        passwordHash: user.passwordHash,
        ...sameVersion(req.user.sessionVersion),
      },
      {
        $set: { passwordHash },
        $inc: { sessionVersion: 1 },
        $unset: resetFields,
      }
    );
    if (!result.modifiedCount)
      return res.status(401).json({
        message: 'Phiên đăng nhập đã thay đổi. Vui lòng đăng nhập lại.',
      });
    return res.json({
      message:
        'Đổi mật khẩu thành công. Vui lòng đăng nhập lại trên các thiết bị.',
    });
  } catch (error) {
    return sendServerError(res, error);
  }
};

export const forgotPassword = async (req, res) => {
  try {
    const { email } = req.body;
    if (
      typeof email !== 'string' ||
      email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    ) {
      return res.status(400).json({ message: 'Vui lòng nhập email hợp lệ.' });
    }
    const token = randomBytes(32).toString('hex');
    const hash = resetHash(token);
    const now = new Date();
    const user = await User.findOneAndUpdate(
      {
        email,
        passwordHash: { $type: 'string', $ne: '' },
        $or: [
          { passwordResetRequestedAt: { $exists: false } },
          {
            passwordResetRequestedAt: { $lte: new Date(now.getTime() - 60000) },
          },
        ],
      },
      {
        $set: {
          passwordResetHash: hash,
          passwordResetExpiresAt: new Date(now.getTime() + 30 * 60000),
          passwordResetRequestedAt: now,
        },
      }
    );
    if (user) {
      try {
        await passwordMailer.sendReset(user.email, token);
      } catch {
        await User.updateOne(
          { _id: user._id, passwordResetHash: hash },
          {
            $unset: { passwordResetHash: '', passwordResetExpiresAt: '' },
          }
        );
        // Never log provider errors: they can include the recipient or email body.
        console.error(
          'Password reset email delivery failed. Check email provider configuration.'
        );
      }
    }
    return res.json({ message: generic });
  } catch (error) {
    return sendServerError(res, error);
  }
};

export const resetPassword = async (req, res) => {
  try {
    const { token, newPassword } = req.body;
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token))
      return res.status(400).json({ message: invalidToken });
    const error = passwordError(newPassword);
    if (error) return res.status(400).json({ message: error });
    const hash = resetHash(token);
    const filter = {
      passwordResetHash: hash,
      passwordResetExpiresAt: { $gt: new Date() },
    };
    const user = await User.findOne(filter);
    if (!user) return res.status(400).json({ message: invalidToken });
    if (
      user.passwordHash &&
      (await bcrypt.compare(newPassword, user.passwordHash))
    ) {
      return res
        .status(400)
        .json({ message: 'Mật khẩu mới phải khác mật khẩu hiện tại.' });
    }
    const passwordHash = await bcrypt.hash(newPassword, 10);
    // Consume the token and revoke sessions in the same atomic document update.
    const result = await User.updateOne(
      { ...filter, _id: user._id, passwordResetExpiresAt: { $gt: new Date() } },
      {
        $set: { passwordHash },
        $inc: { sessionVersion: 1 },
        $unset: resetFields,
      }
    );
    if (!result.modifiedCount)
      return res.status(400).json({ message: invalidToken });
    return res.json({
      message:
        'Đặt lại mật khẩu thành công. Vui lòng đăng nhập bằng mật khẩu mới.',
    });
  } catch (error) {
    return sendServerError(res, error);
  }
};
