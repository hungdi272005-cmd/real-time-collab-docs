import nodemailer from 'nodemailer';

export const passwordMailer = {
  async sendReset(to, token) {
    const origin = new URL(
      process.env.PASSWORD_RESET_ORIGIN || 'http://localhost:5173'
    );
    if (
      !['http:', 'https:'].includes(origin.protocol) ||
      origin.username ||
      origin.password ||
      (process.env.NODE_ENV === 'production' && origin.protocol !== 'https:')
    ) {
      throw new Error('Invalid reset origin');
    }
    if (!process.env.SMTP_HOST || !process.env.SMTP_FROM)
      throw new Error('SMTP not configured');
    // Fragment keeps the secret out of HTTP request URLs and Referer headers.
    const link = new URL('/reset-password', origin.origin);
    link.hash = new URLSearchParams({ token }).toString();
    const secure = process.env.SMTP_SECURE === 'true';
    const transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || (secure ? 465 : 587)),
      secure,
      requireTLS: process.env.NODE_ENV === 'production' && !secure,
      auth: process.env.SMTP_USER
        ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
        : undefined,
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
      disableFileAccess: true,
      disableUrlAccess: true,
    });
    try {
      await transport.sendMail({
        from: process.env.SMTP_FROM,
        to,
        subject: 'Đặt lại mật khẩu SyncDoc',
        text: `Bạn đã yêu cầu đặt lại mật khẩu SyncDoc. Liên kết có hiệu lực 30 phút và chỉ dùng một lần:\n\n${link.href}\n\nNếu không phải bạn yêu cầu, hãy bỏ qua email này.`,
      });
    } finally {
      transport.close();
    }
  },
};
