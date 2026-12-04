import rateLimit from 'express-rate-limit';

const positiveInt = (value, fallback) => {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
};

const createLimiter = ({ windowMs, limit, message, ...options }) =>
  rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { message },
    ...options,
  });

// Chỉ đếm lần đăng nhập thất bại, để người dùng thật không bị khoá vì đăng nhập nhiều.
export const createLoginLimiter = (options = {}) =>
  createLimiter({
    windowMs: 15 * 60 * 1000,
    limit: positiveInt(process.env.LOGIN_RATE_LIMIT, 10),
    skipSuccessfulRequests: true,
    message: 'Đăng nhập sai quá nhiều lần, vui lòng thử lại sau 15 phút',
    ...options,
  });

export const createRegisterLimiter = (options = {}) =>
  createLimiter({
    windowMs: 60 * 60 * 1000,
    limit: positiveInt(process.env.REGISTER_RATE_LIMIT, 20),
    message: 'Đăng ký quá nhiều lần, vui lòng thử lại sau',
    ...options,
  });

// Bộ test API tạo hàng chục tài khoản từ cùng một IP; giới hạn được kiểm thử
// riêng trong tests/apiHardening.test.js.
const skipInTests = () => process.env.NODE_ENV === 'test';

export const loginLimiter = createLoginLimiter({ skip: skipInTests });
export const registerLimiter = createRegisterLimiter({ skip: skipInTests });
export const googleAuthLimiter = createLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skip: skipInTests,
  message: 'Đăng nhập Google quá nhiều lần. Vui lòng thử lại sau 15 phút.',
});
export const refreshLimiter = createLimiter({
  windowMs: 60 * 1000,
  limit: 30,
  message: 'Yêu cầu làm mới phiên quá nhanh. Vui lòng thử lại sau.',
  skip: skipInTests,
});
export const createPasswordLimiter = (options = {}) =>
  createLimiter({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    message: 'Bạn đã thử quá nhiều lần. Vui lòng thử lại sau 15 phút.',
    ...options,
  });
export const forgotPasswordLimiter = createPasswordLimiter({
  skip: skipInTests,
});
export const resetPasswordLimiter = createPasswordLimiter({
  skip: skipInTests,
});
export const changePasswordLimiter = createPasswordLimiter({
  skip: skipInTests,
});

// Giới hạn chi phí AI theo người dùng (không theo IP): mỗi phút và mỗi ngày.
// Đọc env mỗi request để đổi cấu hình không cần sửa code. Bộ đếm nằm trong bộ
// nhớ tiến trình, khởi động lại server thì đếm lại từ đầu.
const aiUserKey = (req) => `ai:${req.user.id}`;
export const createAiLimiters = (options = {}) => [
  createLimiter({
    windowMs: 60 * 1000,
    limit: () => positiveInt(process.env.AI_RATE_LIMIT_PER_MINUTE, 5),
    keyGenerator: aiUserKey,
    message: 'Bạn gửi yêu cầu AI quá nhanh. Vui lòng thử lại sau 1 phút.',
    ...options,
  }),
  createLimiter({
    windowMs: 24 * 60 * 60 * 1000,
    limit: () => positiveInt(process.env.AI_RATE_LIMIT_PER_DAY, 100),
    keyGenerator: aiUserKey,
    message:
      'Bạn đã dùng hết lượt AI trong ngày. Vui lòng thử lại vào ngày mai.',
    ...options,
  }),
];
export const aiLimiters = createAiLimiters();
