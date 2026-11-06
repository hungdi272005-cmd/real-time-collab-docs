import { signAccessChangedToken } from './yjsAccessControl.js';

const NOTIFY_TIMEOUT_MS = 2000;

const internalUrl = () =>
  process.env.YJS_INTERNAL_URL ||
  `http://127.0.0.1:${process.env.YJS_PORT || 1234}`;

/**
 * Báo Yjs server kiểm tra lại các kết nối đang mở sau khi quyền thay đổi.
 * Không bao giờ throw: nếu Yjs server không nhận được, lần kiểm tra định kỳ
 * của nó sẽ xử lý. scope: { workspaceId, userId?, documentId? }.
 */
export const notifyAccessChanged = async (scope) => {
  // Test API không chạy Yjs server; chỉ gửi khi được cấu hình rõ.
  if (process.env.NODE_ENV === 'test' && !process.env.YJS_INTERNAL_URL) return;
  if (!process.env.JWT_SECRET) return;

  const claims = Object.fromEntries(
    Object.entries(scope)
      .filter(([, value]) => value !== undefined && value !== null)
      .map(([key, value]) => [key, String(value)])
  );

  try {
    const response = await fetch(`${internalUrl()}/internal/access-changed`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${signAccessChangedToken(claims)}` },
      signal: AbortSignal.timeout(NOTIFY_TIMEOUT_MS),
    });
    if (!response.ok) {
      console.warn(
        `Yjs server rejected access change (${response.status}); periodic recheck will apply it`
      );
    }
  } catch (error) {
    console.warn(
      `Could not notify Yjs server about access change: ${error.message}; periodic recheck will apply it`
    );
  }
};
