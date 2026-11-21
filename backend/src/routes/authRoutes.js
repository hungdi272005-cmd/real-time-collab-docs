import express from 'express';
import { register, login } from '../controllers/authController.js';
import { loginLimiter, registerLimiter } from '../middleware/rateLimit.js';

import { authenticate } from '../middleware/authenticate.js';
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

export default router;
