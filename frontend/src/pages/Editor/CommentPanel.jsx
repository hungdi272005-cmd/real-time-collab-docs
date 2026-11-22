import { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { commentApi } from '../../api/commentApi';
import { captureCommentAnchor, resolveCommentAnchor } from './commentAnchors';
import './Comments.css';

export default function CommentPanel({
  editor,
  workspaceId,
  documentId,
  tabId,
  role,
  connected,
}) {
  const { user } = useAuth();
  const [threads, setThreads] = useState([]);
  const [pages, setPages] = useState([undefined]);
  const [nextCursor, setNextCursor] = useState(null);
  const [draft, setDraft] = useState(null);
  const [body, setBody] = useState('');
  const [editId, setEditId] = useState(null);
  const [reply, setReply] = useState({ id: null, body: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const [revision, setRevision] = useState(0);
  const cursor = pages.at(-1);
  useEffect(() => {
    if (!connected) return;
    const controller = new AbortController();
    let loading = false;
    const refresh = async () => {
      if (loading) return;
      loading = true;
      try {
        const { data } = await commentApi.list(
          workspaceId,
          documentId,
          cursor,
          controller.signal,
          tabId
        );
        if (!controller.signal.aborted) {
          setThreads(data.comments);
          setNextCursor(data.nextCursor);
          setError('');
        }
      } catch (err) {
        if (!controller.signal.aborted)
          setError(err.response?.data?.message || 'Không thể tải bình luận.');
      } finally {
        loading = false;
      }
    };
    void refresh();
    const timer = setInterval(() => {
      if (!document.hidden) void refresh();
    }, 5000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [workspaceId, documentId, tabId, connected, reload, cursor]);
  useEffect(() => {
    if (!editor) return;
    editor.commands.setCommentThreads(threads);
    return () => {
      if (!editor.isDestroyed) editor.commands.setCommentThreads([]);
    };
  }, [editor, threads]);
  useEffect(() => {
    if (!editor) return;
    const changed = ({ transaction }) => {
      if (transaction.docChanged) setRevision((value) => value + 1);
    };
    editor.on('transaction', changed);
    return () => editor.off('transaction', changed);
  }, [editor]);
  const mutate = async (action) => {
    if (busy || !connected) return;
    setBusy(true);
    setError('');
    try {
      await action();
      setDraft(null);
      setEditId(null);
      setBody('');
      setReply({ id: null, body: '' });
      setReload((value) => value + 1);
    } catch (err) {
      setError(
        err.response?.data?.message ||
          'Không thể lưu bình luận. Nội dung nhập vẫn được giữ.'
      );
    } finally {
      setBusy(false);
    }
  };
  const start = () => {
    const selection = captureCommentAnchor(editor);
    if (!selection) {
      setError('Hãy chọn một đoạn văn bản từ 1 đến 2000 ký tự trong tài liệu.');
      return;
    }
    setDraft(selection);
    setEditId(null);
    setBody('');
    setError('');
  };
  const own = (author) => String(author?._id) === String(user?._id || user?.id);
  return (
    <aside
      className="comment-panel"
      aria-label="Bình luận tài liệu"
      data-revision={revision}
    >
      <header>
        <h2>Bình luận</h2>
        <button
          className="wm-button"
          disabled={!connected || !editor}
          onMouseDown={(e) => e.preventDefault()}
          onClick={start}
        >
          + Bình luận đoạn đã chọn
        </button>
      </header>
      <p className="comment-help">
        Chọn đoạn văn bản rồi thêm bình luận. Tự cập nhật mỗi 5 giây.
      </p>
      {!connected && (
        <p role="status">
          Bình luận tạm khóa khi mất kết nối hoặc quyền truy cập.
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {(draft || editId) && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void mutate(() =>
              editId
                ? commentApi.update(workspaceId, documentId, editId, { body })
                : commentApi.create(workspaceId, documentId, {
                    ...draft,
                    body,
                    tabId,
                  })
            );
          }}
        >
          {draft && <blockquote>{draft.quote}</blockquote>}
          <label>
            Nội dung bình luận
            <textarea
              autoFocus
              required
              maxLength={2000}
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
          </label>
          <button
            className="wm-button"
            disabled={busy || !connected || !body.trim()}
          >
            Lưu bình luận
          </button>
          <button
            className="wm-button"
            type="button"
            disabled={busy}
            onClick={() => {
              setDraft(null);
              setEditId(null);
            }}
          >
            Hủy
          </button>
        </form>
      )}
      {threads.length === 0 && <p>Chưa có bình luận trong trang này.</p>}
      {threads.map((thread) => {
        const range = editor
          ? resolveCommentAnchor(editor, thread.anchor)
          : null;
        return (
          <article
            className={`comment-thread ${thread.isResolved ? 'is-resolved' : ''}`}
            key={thread._id}
          >
            <strong>{thread.authorId?.name || 'Thành viên đã xóa'}</strong>
            <time>{new Date(thread.createdAt).toLocaleString('vi-VN')}</time>
            <button
              className="comment-quote"
              disabled={!range}
              title="Đến đoạn nội dung"
              onClick={() => {
                editor.commands.setTextSelection(range);
                editor.commands.scrollIntoView();
                editor.view.dom.focus();
              }}
            >
              {thread.quote}
            </button>
            {!range && <small>Đoạn gốc đã bị xóa hoặc chưa đồng bộ.</small>}
            <p className="comment-body">{thread.body}</p>
            {thread.isResolved && <p>✓ Đã giải quyết</p>}
            <div className="wm-actions">
              {own(thread.authorId) && (
                <button
                  disabled={busy || !connected}
                  onClick={() => {
                    setEditId(thread._id);
                    setDraft(null);
                    setBody(thread.body);
                  }}
                >
                  Sửa
                </button>
              )}
              {(own(thread.authorId) || role === 'owner') && (
                <button
                  disabled={busy || !connected}
                  onClick={() =>
                    void mutate(() =>
                      commentApi.remove(workspaceId, documentId, thread._id)
                    )
                  }
                >
                  Xóa
                </button>
              )}
              {(own(thread.authorId) || ['owner', 'editor'].includes(role)) && (
                <button
                  disabled={busy || !connected}
                  onClick={() =>
                    void mutate(() =>
                      commentApi.update(workspaceId, documentId, thread._id, {
                        isResolved: !thread.isResolved,
                      })
                    )
                  }
                >
                  {thread.isResolved ? 'Mở lại' : 'Giải quyết'}
                </button>
              )}
            </div>
            {thread.replies.map((item) => (
              <div className="comment-reply" key={item._id}>
                <strong>{item.authorId?.name || 'Thành viên đã xóa'}</strong>
                <p className="comment-body">{item.body}</p>
                {(own(item.authorId) || role === 'owner') && (
                  <button
                    disabled={busy || !connected}
                    onClick={() =>
                      void mutate(() =>
                        commentApi.removeReply(
                          workspaceId,
                          documentId,
                          thread._id,
                          item._id
                        )
                      )
                    }
                  >
                    Xóa trả lời
                  </button>
                )}
              </div>
            ))}
            {!thread.isResolved && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void mutate(() =>
                    commentApi.reply(
                      workspaceId,
                      documentId,
                      thread._id,
                      reply.body
                    )
                  );
                }}
              >
                <label>
                  Trả lời
                  <textarea
                    aria-label={`Trả lời ${thread.authorId?.name || 'bình luận'}`}
                    maxLength={2000}
                    required
                    value={reply.id === thread._id ? reply.body : ''}
                    onChange={(e) =>
                      setReply({ id: thread._id, body: e.target.value })
                    }
                  />
                </label>
                <button
                  disabled={
                    busy ||
                    !connected ||
                    reply.id !== thread._id ||
                    !reply.body.trim()
                  }
                >
                  Gửi trả lời
                </button>
              </form>
            )}
          </article>
        );
      })}
      <div className="wm-actions">
        <button
          className="wm-button"
          disabled={pages.length === 1 || busy}
          onClick={() => setPages((value) => value.slice(0, -1))}
        >
          Trang trước
        </button>
        <button
          className="wm-button"
          disabled={!nextCursor || busy}
          onClick={() => setPages((value) => [...value, nextCursor])}
        >
          Trang sau
        </button>
        <button
          className="wm-button"
          onClick={() => setReload((value) => value + 1)}
        >
          Làm mới
        </button>
      </div>
    </aside>
  );
}
