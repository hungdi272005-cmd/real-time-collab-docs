import express from 'express';
import {
  googleLogin,
  linkGoogleAccount,
  register,
  login,
  refresh,
  logout,
} from '../controllers/authController.js';
import {
  googleAuthLimiter,
  loginLimiter,
  registerLimiter,
  refreshLimiter,
} from '../middleware/rateLimit.js';

import { authenticate } from '../middleware/authenticate.js';
import { verifyBrowserOrigin } from '../middleware/verifyBrowserOrigin.js';
import {
  changePassword,
  forgotPassword,
  resetPassword,
} from '../controllers/passwordController.js';
import {
  changePasswordLimiter,
  forgotPasswordLimiter,
  resetPasswordLimiter,
} from '../middleware/rateLimit.js';

const router = express.Router();
router.post('/google', googleAuthLimiter, googleLogin);
router.post('/refresh', verifyBrowserOrigin, refreshLimiter, refresh);
router.post('/logout', verifyBrowserOrigin, refreshLimiter, logout);
router.post('/google/link', authenticate, googleAuthLimiter, linkGoogleAccount);
router.post(
  '/change-password',
  authenticate,
  changePasswordLimiter,
  changePassword
);
router.post('/forgot-password', forgotPasswordLimiter, forgotPassword);
router.post('/reset-password', resetPasswordLimiter, resetPassword);

/**
 * @swagger
 * tags:
 *   name: Auth
 *   description: API xác thực người dùng
 */

/**
 * @swagger
 * /api/auth/register:
 *   post:
 *     summary: Đăng ký tài khoản mới
 *     tags: [Auth]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - name
 *               - email
 *               - password
 *             properties:
 *               name:
 *                 type: string
 *                 example: Nguyễn Văn A
 *               email:
 *                 type: string
 *                 example: nguyenvana@gmail.com
 *               password:
 *                 type: string
 *                 example: 123456
 *     responses:
 *       201:
 *         description: Đăng ký tài khoản thành công
 *       400:
 *         description: Email đã tồn tại
 *       429:
 *         description: Đăng ký quá nhiều lần
 */
router.post('/register', registerLimiter, register);

/**
 * @swagger
 * /api/auth/login:
 *   post:
 *     summary: Đăng nhập vào hệ thống
 *     tags: [Auth]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - email
 *               - password
 *             properties:
 *               email:
 *                 type: string
 *                 example: nguyenvana@gmail.com
 *               password:
 *                 type: string
 *                 example: 123456
 *     responses:
 *       200:
 *         description: Đăng nhập thành công, trả về token
 *       400:
 *         description: Tài khoản hoặc mật khẩu không chính xác
 *       429:
 *         description: Đăng nhập sai quá nhiều lần
 */
router.post('/login', loginLimiter, login);

/**
 * @swagger
 * /api/auth/google:
 *   post:
 *     summary: Đăng nhập hoặc tạo tài khoản bằng Google
 *     tags: [Auth]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [credential]
 *             properties:
 *               credential:
 *                 type: string
 *                 description: Google Identity Services ID token
 *     responses:
 *       200:
 *         description: Đăng nhập thành công
 *       401:
 *         description: ID token không hợp lệ hoặc đã hết hạn
 *       409:
 *         description: Email đã có tài khoản SyncDoc, cần đăng nhập và liên kết thủ công
 *       503:
 *         description: Google OAuth chưa được cấu hình
 */

/**
 * @swagger
 * /api/auth/google/link:
 *   post:
 *     summary: Liên kết Google với tài khoản SyncDoc đang đăng nhập
 *     tags: [Auth]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [credential]
 *             properties:
 *               credential:
 *                 type: string
 *                 description: ID token Google có email trùng tài khoản SyncDoc
 *     responses:
 *       200:
 *         description: Đã liên kết tài khoản Google
 *       401:
 *         description: Cần đăng nhập hoặc ID token không hợp lệ
 *       403:
 *         description: Email Google không trùng tài khoản SyncDoc
 *       409:
 *         description: Google đã liên kết với tài khoản khác
 */

export default router;
