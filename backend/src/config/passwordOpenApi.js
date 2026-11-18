const endpoint = (summary, properties, authenticated = false) => ({
  post: {
    tags: ['Auth'],
    summary,
    security: authenticated ? [{ bearerAuth: [] }] : [],
    requestBody: {
      required: true,
      content: {
        'application/json': {
          schema: {
            type: 'object',
            required: Object.keys(properties),
            properties,
          },
        },
      },
    },
    responses: {
      200: {
        description:
          'Thành công; forgot-password luôn trả thông báo chung cho email hợp lệ.',
      },
      400: {
        description:
          'Dữ liệu không hợp lệ, mật khẩu hiện tại sai hoặc token đặt lại không hợp lệ/hết hạn.',
      },
      401: { description: 'Phiên đăng nhập không hợp lệ hoặc đã bị thu hồi.' },
      429: {
        description: 'Vượt giới hạn 5 yêu cầu/IP/15 phút cho từng endpoint.',
      },
    },
  },
});
const password = {
  type: 'string',
  format: 'password',
  minLength: 8,
  maxLength: 72,
};
export const passwordPaths = {
  '/api/auth/change-password': endpoint(
    'Đổi mật khẩu và thu hồi mọi phiên cũ',
    {
      currentPassword: { type: 'string', format: 'password' },
      newPassword: password,
    },
    true
  ),
  '/api/auth/forgot-password': endpoint(
    'Gửi email đặt lại mật khẩu (không tiết lộ tài khoản)',
    {
      email: { type: 'string', format: 'email' },
    }
  ),
  '/api/auth/reset-password': endpoint(
    'Đặt lại mật khẩu bằng token một lần, hiệu lực 30 phút',
    {
      token: { type: 'string', pattern: '^[a-f0-9]{64}$' },
      newPassword: password,
    }
  ),
};
