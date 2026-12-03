import Anthropic from '@anthropic-ai/sdk';
import { buildSystemPrompt, wrapPassage } from './prompts.js';

// Lỗi đã được phân loại để route trả mã HTTP và thông báo phù hợp. Chi tiết
// gốc từ nhà cung cấp chỉ ghi vào log server.
export class AiProviderError extends Error {
  constructor(kind, message, cause) {
    super(message);
    this.kind = kind; // 'timeout' | 'aborted' | 'refusal' | 'too_long' | 'unavailable' | 'failed'
    this.cause = cause;
  }
}

const DEFAULT_MODEL = 'claude-opus-5-5';
const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
// Các model hỗ trợ chuyển sang model dự phòng phía server khi bị từ chối do
// bộ lọc an toàn (fallbacks: 'default').
const SERVER_FALLBACK_MODELS = new Set([
  'claude-opus-5-5',
  'claude-opus-5',
  'claude-fable-5-2',
  'claude-fable-5-1',
  'claude-sonnet-5-5',
]);
const EFFORTS = new Set(['low', 'medium', 'high', 'xhigh', 'max']);

export const createAnthropicProvider = ({
  apiKey,
  model = DEFAULT_MODEL,
  effort = 'low',
  maxTokens = 8192,
  client = new Anthropic({ apiKey, maxRetries: 1 }),
} = {}) => {
  const useFallbacks = SERVER_FALLBACK_MODELS.has(model);
  return {
    name: 'anthropic',
    label: 'Anthropic (Claude)',
    model,
    async complete({ task, text, signal, timeoutMs }) {
      const params = {
        model,
        max_tokens: maxTokens,
        system: buildSystemPrompt(task),
        messages: [{ role: 'user', content: wrapPassage(text) }],
        ...(EFFORTS.has(effort) ? { output_config: { effort } } : {}),
      };
      let response;
      try {
        response = useFallbacks
          ? await client.beta.messages.create(
              {
                ...params,
                betas: ['server-side-fallback-2026-07-01'],
                fallbacks: 'default',
              },
              { signal, timeout: timeoutMs }
            )
          : await client.messages.create(params, {
              signal,
              timeout: timeoutMs,
            });
      } catch (error) {
        if (error instanceof Anthropic.APIUserAbortError)
          throw new AiProviderError('aborted', 'Đã hủy yêu cầu AI', error);
        if (error instanceof Anthropic.APIConnectionTimeoutError)
          throw new AiProviderError('timeout', 'AI phản hồi quá lâu', error);
        if (
          error instanceof Anthropic.AuthenticationError ||
          error instanceof Anthropic.PermissionDeniedError
        )
          throw new AiProviderError(
            'unavailable',
            'Dịch vụ AI chưa được cấu hình đúng',
            error
          );
        if (
          error instanceof Anthropic.RateLimitError ||
          error instanceof Anthropic.InternalServerError ||
          error instanceof Anthropic.APIConnectionError
        )
          throw new AiProviderError(
            'unavailable',
            'Dịch vụ AI đang bận hoặc không kết nối được',
            error
          );
        throw new AiProviderError('failed', 'Dịch vụ AI trả lỗi', error);
      }
      if (response.stop_reason === 'refusal')
        throw new AiProviderError('refusal', 'AI từ chối xử lý đoạn này');
      if (response.stop_reason === 'max_tokens')
        throw new AiProviderError(
          'too_long',
          'Kết quả AI vượt giới hạn độ dài'
        );
      const output = response.content
        .filter((block) => block.type === 'text')
        .map((block) => block.text)
        .join('')
        .trim();
      return { text: output, model: response.model || model };
    },
  };
};

export const createGeminiProvider = ({
  apiKey,
  model = DEFAULT_GEMINI_MODEL,
  fetchImpl = globalThis.fetch,
} = {}) => ({
  name: 'gemini',
  label: 'Google Gemini',
  model,
  async complete({ task, text, signal }) {
    let response;
    try {
      response = await fetchImpl(
        'https://generativelanguage.googleapis.com/v1beta/interactions',
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-goog-api-key': apiKey,
            'api-revision': '2026-05-20',
          },
          body: JSON.stringify({
            model,
            system_instruction: buildSystemPrompt(task),
            input: wrapPassage(text),
            generation_config: { max_output_tokens: 8192 },
            store: false,
          }),
          signal,
        }
      );
    } catch (error) {
      if (signal?.aborted || error?.name === 'AbortError')
        throw new AiProviderError('aborted', 'Đã hủy yêu cầu AI', error);
      throw new AiProviderError(
        'unavailable',
        'Không kết nối được tới Google Gemini',
        error
      );
    }

    let payload;
    try {
      payload = await response.json();
    } catch (error) {
      throw new AiProviderError(
        'failed',
        'Google Gemini trả về phản hồi không hợp lệ',
        error
      );
    }

    if (!response.ok) {
      const detail = payload?.error?.message || `HTTP ${response.status}`;
      const cause = new Error(`Gemini API ${response.status}: ${detail}`);
      if (response.status === 408)
        throw new AiProviderError('timeout', 'AI phản hồi quá lâu', cause);
      if ([401, 403, 429].includes(response.status) || response.status >= 500)
        throw new AiProviderError(
          'unavailable',
          'Google Gemini chưa sẵn sàng hoặc đã vượt hạn mức',
          cause
        );
      throw new AiProviderError('failed', 'Google Gemini trả lỗi', cause);
    }

    const steps = payload?.steps || payload?.output || [];
    const output =
      typeof payload?.output_text === 'string'
        ? payload.output_text.trim()
        : steps
            .filter((step) => step.type === 'model_output')
            .flatMap((step) =>
              Array.isArray(step.content) ? step.content : []
            )
            .filter((part) => part.type === 'text')
            .map((part) => part.text || '')
            .join('')
            .trim();

    if (payload?.status === 'incomplete') {
      const reason = payload?.incomplete_details?.reason;
      if (reason === 'max_output_tokens')
        throw new AiProviderError(
          'too_long',
          'Kết quả AI vượt giới hạn độ dài'
        );
      throw new AiProviderError('refusal', 'AI không thể xử lý đoạn này');
    }
    if (!output)
      throw new AiProviderError(
        'failed',
        'Google Gemini không trả về nội dung'
      );

    return { text: output, model: payload.model || model };
  },
});

// Nhà cung cấp giả lập: không gọi mạng, kết quả xác định. Dùng cho test và
// chạy thử cục bộ khi chưa có API key (AI_PROVIDER=mock).
const mockTransforms = {
  summarize: (text) => {
    const firstSentence = text.split(/(?<=[.!?…])\s+/)[0];
    return `Tóm tắt: ${firstSentence}`;
  },
  rewrite: (text) =>
    text
      .split(/\n{2,}/)
      .map((paragraph) => paragraph.replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .join('\n\n'),
  proofread: (text) =>
    text
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/\s+([,.;:!?])/g, '$1')
      .replace(
        /(^|[.!?]\s+)(\p{Ll})/gu,
        (_m, lead, ch) => lead + ch.toUpperCase()
      ),
};

export const createMockProvider = ({ delayMs = 0 } = {}) => ({
  name: 'mock',
  label: 'AI mô phỏng (không gửi ra ngoài)',
  model: 'mock',
  async complete({ task, text, signal }) {
    if (delayMs > 0)
      await new Promise((resolve, reject) => {
        const timer = setTimeout(resolve, delayMs);
        signal?.addEventListener(
          'abort',
          () => {
            clearTimeout(timer);
            reject(new AiProviderError('aborted', 'Đã hủy yêu cầu AI'));
          },
          { once: true }
        );
      });
    return { text: mockTransforms[task](text), model: 'mock' };
  },
});

// AI_PROVIDER: 'anthropic' | 'gemini' | 'mock' | 'none'. Bỏ trống thì dùng
// Anthropic khi có ANTHROPIC_API_KEY, ngược lại tắt tính năng.
export const createProviderFromEnv = (env = process.env) => {
  const kind = (
    env.AI_PROVIDER || (env.ANTHROPIC_API_KEY ? 'anthropic' : 'none')
  ).toLowerCase();
  if (kind === 'mock')
    return createMockProvider({ delayMs: Number(env.AI_MOCK_DELAY_MS) || 0 });
  if (kind === 'anthropic') {
    if (!env.ANTHROPIC_API_KEY) {
      console.warn('AI_PROVIDER=anthropic nhưng thiếu ANTHROPIC_API_KEY');
      return null;
    }
    return createAnthropicProvider({
      apiKey: env.ANTHROPIC_API_KEY,
      model: env.AI_MODEL || DEFAULT_MODEL,
      effort: env.AI_EFFORT ?? 'low',
    });
  }
  if (kind === 'gemini') {
    if (!env.GEMINI_API_KEY) {
      console.warn('AI_PROVIDER=gemini nhưng thiếu GEMINI_API_KEY');
      return null;
    }
    return createGeminiProvider({
      apiKey: env.GEMINI_API_KEY,
      model: env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL,
    });
  }
  return null;
};

let provider;
let resolved = false;

export const getAiProvider = () => {
  if (!resolved) {
    provider = createProviderFromEnv();
    resolved = true;
  }
  return provider;
};

// Cho test thay nhà cung cấp; null = tắt AI, undefined = đọc lại từ env.
export const setAiProvider = (next) => {
  provider = next;
  resolved = next !== undefined;
};
