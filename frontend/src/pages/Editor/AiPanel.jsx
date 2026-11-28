import { useCallback, useEffect, useRef, useState } from 'react';
import { aiApi } from '../../api/aiApi';
import {
  applyAiResult,
  captureAiSelection,
  checkAiSelection,
  recaptureAiSelection,
} from './aiAssist';
import './AiPanel.css';

const DEFAULT_TASKS = [
  { id: 'summarize', label: 'Tóm tắt' },
  { id: 'rewrite', label: 'Viết lại' },
  { id: 'proofread', label: 'Sửa chính tả' },
];
const UNCHANGED = 'Tài liệu không bị thay đổi.';

const requestError = (error) => {
  if (error?.code === 'ERR_CANCELED') return null;
  if (error?.code === 'ECONNABORTED')
    return `AI phản hồi quá lâu. ${UNCHANGED} Hãy thử lại.`;
  if (error?.response?.data?.message) return error.response.data.message;
  if (error?.response) return `Không thể xử lý yêu cầu AI. ${UNCHANGED}`;
  return `Không kết nối được máy chủ. ${UNCHANGED}`;
};

const APPLY_MESSAGES = {
  readonly: 'Bạn không có quyền sửa tài liệu hoặc đang mất kết nối.',
  missing: 'Đoạn văn gốc đã bị xóa nên không thể áp dụng kết quả.',
  changed:
    'Đoạn văn đã bị sửa sau khi gửi AI. Hãy kiểm tra lại hoặc gửi lại với nội dung hiện tại.',
  blocked: 'Không thể thay thế trực tiếp đoạn chọn này.',
  failed: 'Không thể áp dụng kết quả tại vị trí này. Hãy sao chép thủ công.',
};

/**
 * Trợ lý AI cho đoạn văn đang chọn. AI chỉ trả kết quả để xem trước; tài liệu
 * chỉ đổi khi người dùng bấm Chèn/Thay thế, và thay đổi đi qua editor (Yjs)
 * nên đồng bộ cho mọi người và hoàn tác được bằng Ctrl+Z.
 */
export default function AiPanel({
  editor,
  workspaceId,
  documentId,
  tabId,
  isEditable,
  canEdit,
}) {
  const [config, setConfig] = useState({ status: 'loading' });
  const [snapshot, setSnapshot] = useState(null);
  const [task, setTask] = useState('summarize');
  // Một lượt yêu cầu: { snapshot, task, status, result, error, applied }.
  const [job, setJob] = useState(null);
  const [message, setMessage] = useState({ type: '', text: '' });
  const [elapsed, setElapsed] = useState(0);
  const [, setRevision] = useState(0);
  const abortRef = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    aiApi
      .config(workspaceId, documentId, tabId, controller.signal)
      .then(({ data }) => setConfig({ status: 'ready', data }))
      .catch((error) => {
        if (!controller.signal.aborted)
          setConfig({
            status: 'error',
            error:
              error.response?.data?.message ||
              'Không tải được cấu hình trợ lý AI.',
          });
      });
    return () => controller.abort();
  }, [workspaceId, documentId, tabId]);

  // Đóng panel/đổi tab giữa chừng: hủy yêu cầu để không tốn chi phí.
  useEffect(() => () => abortRef.current?.abort(), []);

  // Tính lại trạng thái đoạn chọn mỗi khi tài liệu đổi (kể cả do người khác).
  useEffect(() => {
    if (!editor) return undefined;
    const changed = ({ transaction }) => {
      if (transaction.docChanged) setRevision((value) => value + 1);
    };
    editor.on('transaction', changed);
    return () => editor.off('transaction', changed);
  }, [editor]);

  const loading = job?.status === 'loading';
  useEffect(() => {
    if (!loading) return undefined;
    setElapsed(0);
    const startedAt = Date.now();
    const timer = setInterval(
      () => setElapsed(Math.floor((Date.now() - startedAt) / 1000)),
      1000
    );
    return () => clearInterval(timer);
  }, [loading]);

  const settings = config.data;
  const enabled = config.status === 'ready' && settings.enabled;
  const tasks = settings?.tasks?.length ? settings.tasks : DEFAULT_TASKS;
  const taskLabel = (id) => tasks.find((item) => item.id === id)?.label || id;
  const maxChars = settings?.maxInputChars ?? 4000;

  const run = useCallback(
    async (target, selectedTask) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setMessage({ type: '', text: '' });
      setJob({ snapshot: target, task: selectedTask, status: 'loading' });
      try {
        const { data } = await aiApi.assist(
          workspaceId,
          documentId,
          { task: selectedTask, text: target.text, tabId },
          {
            signal: controller.signal,
            timeout: (settings?.timeoutMs ?? 30000) + 5000,
          }
        );
        if (controller.signal.aborted) return;
        setJob((current) =>
          current?.snapshot === target
            ? { ...current, status: 'done', result: data.result }
            : current
        );
      } catch (error) {
        if (controller.signal.aborted) return;
        const text = requestError(error);
        setJob((current) =>
          current?.snapshot === target
            ? { ...current, status: 'error', error: text }
            : current
        );
      } finally {
        if (abortRef.current === controller) abortRef.current = null;
      }
    },
    [workspaceId, documentId, tabId, settings]
  );

  const cancel = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setJob((current) =>
      current ? { ...current, status: 'cancelled', result: null } : current
    );
    setMessage({ type: 'info', text: `Đã hủy yêu cầu. ${UNCHANGED}` });
  };

  const capture = () => {
    const { snapshot: next, error } = captureAiSelection(editor, { maxChars });
    if (error) {
      setMessage({ type: 'error', text: error });
      return;
    }
    if (loading) cancel();
    setSnapshot(next);
    setJob(null);
    setMessage({ type: '', text: '' });
  };

  const check = job?.snapshot ? checkAiSelection(editor, job.snapshot) : null;
  const draftCheck = snapshot ? checkAiSelection(editor, snapshot) : null;

  const focusRange = (range) => {
    if (!range) return;
    editor.commands.setTextSelection(range);
    editor.commands.scrollIntoView();
    editor.view.dom.focus();
  };

  const resendCurrent = () => {
    const { snapshot: next, error } = recaptureAiSelection(
      editor,
      job.snapshot,
      {
        maxChars,
      }
    );
    if (error) {
      setMessage({ type: 'error', text: error });
      return;
    }
    setSnapshot(next);
    void run(next, job.task);
  };

  const apply = (mode) => {
    const outcome = applyAiResult(editor, job.snapshot, job.result.text, mode);
    if (outcome.status !== 'applied') {
      setMessage({ type: 'error', text: APPLY_MESSAGES[outcome.status] });
      return;
    }
    setJob((current) => ({ ...current, applied: mode }));
    // Đoạn gốc đã đổi sau khi thay thế; phải chọn lại nếu muốn gửi tiếp.
    if (mode === 'replace') setSnapshot(null);
    setMessage({
      type: 'success',
      text:
        mode === 'replace'
          ? 'Đã thay thế đoạn văn. Nhấn Ctrl+Z để hoàn tác.'
          : 'Đã chèn kết quả ngay sau đoạn chọn. Nhấn Ctrl+Z để hoàn tác.',
    });
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(job.result.text);
      setMessage({ type: 'success', text: 'Đã sao chép kết quả.' });
    } catch {
      setMessage({
        type: 'error',
        text: 'Trình duyệt không cho sao chép tự động. Hãy bôi đen kết quả và nhấn Ctrl+C.',
      });
    }
  };

  const keepSelection = (event) => event.preventDefault();
  const result = job?.status === 'done' ? job.result : null;
  const applied = Boolean(job?.applied);
  const canApply = canEdit && !applied && check?.status !== 'missing';
  const canReplace =
    canApply && check?.status === 'ok' && !job?.snapshot.replaceBlocker;

  return (
    <aside className="comment-panel ai-panel" aria-label="Trợ lý AI">
      <header>
        <h2>Trợ lý AI</h2>
      </header>
      <p className="comment-help">
        Tóm tắt, viết lại hoặc sửa chính tả đoạn văn đang chọn. AI chỉ đề xuất;
        tài liệu chỉ thay đổi khi bạn bấm Chèn hoặc Thay thế.
      </p>

      {config.status === 'loading' && <p role="status">Đang tải cấu hình…</p>}
      {config.status === 'error' && <p role="alert">{config.error}</p>}
      {config.status === 'ready' && !settings.enabled && (
        <p role="status" className="ai-notice">
          Tính năng AI chưa được bật trên máy chủ. Liên hệ quản trị viên để cấu
          hình nhà cung cấp AI.
        </p>
      )}

      {enabled && (
        <>
          <section className="ai-step" aria-labelledby="ai-step-source">
            <h3 id="ai-step-source">1. Đoạn văn gửi đi</h3>
            <button
              className="wm-button"
              type="button"
              disabled={!editor}
              onMouseDown={keepSelection}
              onClick={capture}
            >
              Dùng đoạn đang chọn
            </button>
            {snapshot ? (
              <>
                <blockquote className="ai-source">{snapshot.text}</blockquote>
                <p className="ai-meta">
                  {snapshot.text.length}/{maxChars} ký tự
                  {draftCheck?.status === 'changed' &&
                    ' · đoạn này vừa được sửa trong tài liệu'}
                  {draftCheck?.status === 'missing' &&
                    ' · đoạn này đã bị xóa khỏi tài liệu'}
                </p>
                {draftCheck?.range && (
                  <button
                    type="button"
                    className="ai-link"
                    onClick={() => focusRange(draftCheck.range)}
                  >
                    Xem trong tài liệu
                  </button>
                )}
              </>
            ) : (
              <p className="ai-meta">
                Bôi đen tối đa {maxChars} ký tự trong tài liệu rồi bấm nút trên.
              </p>
            )}
          </section>

          <section className="ai-step" aria-labelledby="ai-step-task">
            <h3 id="ai-step-task">2. Tác vụ</h3>
            <div
              className="ai-tasks"
              role="radiogroup"
              aria-labelledby="ai-step-task"
            >
              {tasks.map((item) => (
                <label key={item.id} className="ai-task">
                  <input
                    type="radio"
                    name="ai-task"
                    value={item.id}
                    checked={task === item.id}
                    onChange={() => setTask(item.id)}
                  />
                  {item.label}
                </label>
              ))}
            </div>
            <p className="ai-notice" id="ai-disclosure">
              Khi bấm Gửi, đoạn văn ở trên sẽ được gửi tới{' '}
              <strong>{settings.providerLabel}</strong> để xử lý. Không gửi
              thông tin nhạy cảm hoặc bí mật.
            </p>
            <div className="wm-actions">
              <button
                className="wm-button wm-primary"
                type="button"
                aria-describedby="ai-disclosure"
                disabled={!snapshot || loading}
                onClick={() => void run(snapshot, task)}
              >
                Gửi tới AI
              </button>
              {loading && (
                <button className="wm-button" type="button" onClick={cancel}>
                  Hủy
                </button>
              )}
            </div>
          </section>
        </>
      )}

      <div aria-live="polite">
        {loading && (
          <p className="ai-progress" role="status">
            <span className="ai-spinner" aria-hidden="true" />
            Đang {taskLabel(job.task).toLowerCase()}… {elapsed} giây
          </p>
        )}
        {message.text && (
          <p
            className={`ai-message is-${message.type}`}
            role={message.type === 'error' ? 'alert' : 'status'}
          >
            {message.text}
          </p>
        )}
      </div>

      {job?.status === 'error' && (
        <div className="ai-error" role="alert">
          <p>{job.error}</p>
          <button
            className="wm-button"
            type="button"
            onClick={() => void run(job.snapshot, job.task)}
          >
            Thử lại
          </button>
        </div>
      )}

      {result && (
        <section
          className="ai-step ai-result-block"
          aria-labelledby="ai-result-title"
        >
          <h3 id="ai-result-title">3. Kết quả: {taskLabel(result.task)}</h3>
          {!applied && check?.status === 'changed' && (
            <div className="ai-warning" role="alert">
              <p>
                Đoạn văn đã bị sửa (bởi bạn hoặc người cộng tác) sau khi gửi AI.
                Không thể thay thế để tránh ghi đè chỉnh sửa đó.
              </p>
              <p className="ai-meta">Nội dung hiện tại:</p>
              <blockquote className="ai-source">{check.currentText}</blockquote>
              <div className="wm-actions">
                <button
                  type="button"
                  className="wm-button"
                  onClick={() => focusRange(check.range)}
                >
                  Xem đoạn hiện tại
                </button>
                <button
                  type="button"
                  className="wm-button"
                  onClick={resendCurrent}
                >
                  Gửi lại với nội dung hiện tại
                </button>
              </div>
            </div>
          )}
          {!applied && check?.status === 'missing' && (
            <p className="ai-warning" role="alert">
              Đoạn văn gốc đã bị xóa khỏi tài liệu. Bạn vẫn có thể sao chép kết
              quả.
            </p>
          )}
          <div className="ai-result" tabIndex={0} aria-label="Kết quả AI">
            {result.text}
          </div>
          <div className="wm-actions">
            <button type="button" className="wm-button" onClick={copy}>
              Sao chép
            </button>
            {isEditable && (
              <>
                <button
                  type="button"
                  className="wm-button"
                  disabled={!canApply}
                  onClick={() => apply('insert')}
                >
                  Chèn sau đoạn chọn
                </button>
                <button
                  type="button"
                  className="wm-button wm-primary"
                  disabled={!canReplace}
                  title={job.snapshot.replaceBlocker || undefined}
                  onClick={() => apply('replace')}
                >
                  Thay thế đoạn chọn
                </button>
              </>
            )}
          </div>
          {!isEditable && (
            <p className="ai-meta">
              Bạn đang ở chế độ chỉ xem: có thể đọc và sao chép kết quả nhưng
              không thể sửa tài liệu.
            </p>
          )}
          {isEditable && !canEdit && !applied && (
            <p className="ai-meta">
              Tạm khóa chèn/thay thế khi mất kết nối cộng tác.
            </p>
          )}
          {isEditable && !applied && job.snapshot.replaceBlocker && (
            <p className="ai-meta">{job.snapshot.replaceBlocker}</p>
          )}
          <p className="ai-meta">
            {result.provider === 'mock' ? 'AI mô phỏng' : result.model}
          </p>
        </section>
      )}
    </aside>
  );
}
