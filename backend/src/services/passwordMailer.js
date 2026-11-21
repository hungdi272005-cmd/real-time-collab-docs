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

    // Fragment keeps the secret out of HTTP request URLs and Referer headers.
    const link = new URL('/reset-password', origin.origin);
    link.hash = new URLSearchParams({ token }).toString();
    const from =
      process.env.EMAIL_FROM ||
      process.env.SMTP_FROM ||
      'SyncDoc <onboarding@resend.dev>';
    const subject = 'Đặt lại mật khẩu SyncDoc';
    const text = `Bạn đã yêu cầu đặt lại mật khẩu SyncDoc. Liên kết có hiệu lực 30 phút và chỉ dùng một lần:\n\n${link.href}\n\nNếu không phải bạn yêu cầu, hãy bỏ qua email này.`;

    // 1. Resend API (HTTPS) - Khuyên dùng cho Render Free
    if (process.env.RESEND_API_KEY) {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from,
          to: [to],
          subject,
          text,
        }),
        signal: AbortSignal.timeout(10000),
      });

      if (!response.ok) {
        const errorText = await response.text().catch(() => '');
        throw new Error(`Resend email failed: ${response.status} ${errorText}`);
      }
      return;
    }

    // 2. Brevo API (HTTPS) - Lựa chọn linh hoạt không cần domain riêng
    if (process.env.BREVO_API_KEY) {
      const match = from.match(/^(.*?)\s*<(.+?)>$/);
      const sender = match
        ? { name: match[1].trim() || 'SyncDoc', email: match[2].trim() }
        : { name: 'SyncDoc', email: from.trim() };

      const response = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': process.env.BREVO_API_KEY,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          sender,
          to: [{ email: to }],
          subject,
          textContent: text,
        }),
        signal: AbortSignal.timeout(10000),
      });

      if (!response.ok) {
        const errorText = await response.text().catch(() => '');
        throw new Error(`Brevo email failed: ${response.status} ${errorText}`);
      }
      return;
    }

    // 3. SMTP (Local / Mailpit / Hosting có mở cổng SMTP)
    if (
      process.env.SMTP_HOST &&
      (process.env.SMTP_FROM || process.env.EMAIL_FROM)
    ) {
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
          from,
          to,
          subject,
          text,
        });
      } finally {
        transport.close();
      }
      return;
    }

    throw new Error('Email service not configured');
  },
};
