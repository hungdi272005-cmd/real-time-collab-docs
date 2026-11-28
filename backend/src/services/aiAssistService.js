import { createAppError } from '../utils/controllerError.js';
import { AI_TASKS, isAiTask } from './ai/prompts.js';
import { AiProviderError, getAiProvider } from './ai/providers.js';

const positiveInt = (value, fallback) => {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
};

// Đọc mỗi lần gọi để cấu hình qua env (và test) có hiệu lực ngay.
export const aiLimits = () => ({
  maxInputChars: positiveInt(process.env.AI_MAX_INPUT_CHARS, 4000),
  timeoutMs: positiveInt(process.env.AI_TIMEOUT_MS, 30000),
});

export const getAiConfig = () => {
  const provider = getAiProvider();
  const { maxInputChars, timeoutMs } = aiLimits();
  return {
    enabled: Boolean(provider),
    provider: provider?.name ?? null,
    providerLabel: provider?.label ?? null,
    model: provider?.model ?? null,
    maxInputChars,
    timeoutMs,
    tasks: Object.entries(AI_TASKS).map(([id, task]) => ({
      id,
      label: task.label,
    })),
  };
};

export const parseAiRequest = (body = {}) => {
  const { task, text } = body;
  if (!isAiTask(task)) throw createAppError('Tác vụ AI không hợp lệ', 400);
  if (typeof text !== 'string' || !text.trim())
    throw createAppError('Đoạn văn gửi tới AI không được để trống', 400);
  const { maxInputChars } = aiLimits();
  if (text.length > maxInputChars)
    throw createAppError(
      `Đoạn văn tối đa ${maxInputChars} ký tự. Hãy chọn đoạn ngắn hơn.`,
      413
    );
  return { task, text };
};

// Mỗi người dùng chỉ có một yêu cầu AI đang chạy, tránh bấm liên tục làm
// tăng chi phí. Lưu trong bộ nhớ tiến trình giống bộ đếm rate limit.
const inFlight = new Set();

const ERROR_STATUS = {
  timeout: 504,
  refusal: 422,
  too_long: 422,
  unavailable: 503,
  failed: 502,
};

/**
 * Gọi nhà cung cấp AI cho một đoạn văn. `signal` bị hủy khi client ngắt kết
 * nối; quá `timeoutMs` thì tự hủy và trả 504. Không bao giờ ghi vào tài liệu:
 * kết quả chỉ trả về để người dùng xem trước rồi tự áp dụng.
 */
export const runAiAssist = async ({ userId, task, text, signal }) => {
  const provider = getAiProvider();
  if (!provider)
    throw createAppError('Tính năng AI chưa được bật trên máy chủ', 503);
  if (inFlight.has(userId))
    throw createAppError(
      'Bạn đang có một yêu cầu AI chưa xong. Hãy chờ hoặc hủy yêu cầu đó.',
      429
    );
  inFlight.add(userId);
  const { timeoutMs } = aiLimits();
  const controller = new AbortController();
  let timedOut = false;
  let timer;
  // Hết giờ thì trả lỗi ngay, kể cả khi nhà cung cấp không dừng theo signal.
  const deadline = new Promise((_resolve, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
      reject(new AiProviderError('timeout', 'AI phản hồi quá lâu'));
    }, timeoutMs);
  });
  const forwardAbort = () => controller.abort();
  signal?.addEventListener('abort', forwardAbort, { once: true });
  try {
    const result = await Promise.race([
      provider.complete({
        task,
        text,
        signal: controller.signal,
        timeoutMs,
      }),
      deadline,
    ]);
    if (!result?.text)
      throw new AiProviderError('failed', 'AI không trả về nội dung');
    return {
      task,
      text: result.text,
      provider: provider.name,
      model: result.model || provider.model,
    };
  } catch (error) {
    if (timedOut)
      throw createAppError(
        'AI phản hồi quá lâu. Tài liệu không bị thay đổi, hãy thử lại.',
        504
      );
    // Người dùng đã hủy hoặc rời trang: không còn ai nhận phản hồi.
    if (signal?.aborted || error?.kind === 'aborted')
      throw createAppError('Đã hủy yêu cầu AI', 499);
    if (error instanceof AiProviderError) {
      if (error.cause)
        console.error('AI provider error:', error.cause?.message || error);
      throw createAppError(
        `${error.message}. Tài liệu không bị thay đổi.`,
        ERROR_STATUS[error.kind] || 502
      );
    }
    console.error('AI provider error:', error);
    throw createAppError(
      'Dịch vụ AI trả lỗi. Tài liệu không bị thay đổi.',
      502
    );
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', forwardAbort);
    inFlight.delete(userId);
  }
};
