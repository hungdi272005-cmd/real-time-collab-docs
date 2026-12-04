import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { chatApi } from '../../api/chatApi';
import { createChatClient } from '../../chat/chatClient';
import { authApi } from '../../api/authApi';
import './WorkspaceManagement.css';
import './WorkspaceChat.css';

const MAX_LENGTH = 2000;

const statusLabels = {
  connecting: 'Đang kết nối...',
  joining: 'Đang kết nối...',
  connected: 'Đã kết nối',
  offline: 'Mất kết nối. Đang thử kết nối lại...',
  revoked: 'Đã mất quyền truy cập',
  unauthorized: 'Phiên đăng nhập đã hết hạn',
};

const initialState = {
  status: 'connecting',
  messages: [],
  hasMore: false,
  historyLoaded: false,
  loadingOlder: false,
  error: '',
};

const formatTime = (value) =>
  new Date(value).toLocaleString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
  });

// Chat chung của một workspace. Mọi thành viên đang hoạt động đều đọc và gửi được.
export default function WorkspaceChat({ workspaceId, user }) {
  const [state, setState] = useState(initialState);
  const [draft, setDraft] = useState('');
  const clientRef = useRef(null);
  const listRef = useRef(null);
  // Giữ vị trí cuộn: bám đáy khi có tin mới, đứng yên khi tải thêm tin cũ.
  const scrollRef = useRef({ atBottom: true, height: 0 });

  const userId = user?.id;
  const userName = user?.name;
  useEffect(() => {
    setState(initialState);
    const socket = chatApi.connect();
    const client = createChatClient({
      socket,
      workspaceId,
      user: { id: userId, name: userName },
      fetchMessages: (params) => chatApi.getMessages(workspaceId, params),
      refreshSession: async () => {
        const response = await authApi.refresh();
        localStorage.setItem('token', response.data.token);
        window.dispatchEvent(new Event('auth:token-refreshed'));
      },
      onChange: setState,
    });
    clientRef.current = client;
    return () => {
      clientRef.current = null;
      client.destroy();
    };
  }, [workspaceId, userId, userName]);

  const firstKey = state.messages[0]?.id || state.messages[0]?.clientId;
  const lastKey =
    state.messages.at(-1)?.id || state.messages.at(-1)?.clientId || '';
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const previous = scrollRef.current;
    if (previous.atBottom) list.scrollTop = list.scrollHeight;
    else if (previous.firstKey !== firstKey)
      list.scrollTop += list.scrollHeight - previous.height;
    scrollRef.current = {
      ...scrollRef.current,
      firstKey,
      height: list.scrollHeight,
    };
  }, [firstKey, lastKey, state.messages.length]);

  const handleScroll = () => {
    const list = listRef.current;
    scrollRef.current.atBottom =
      list.scrollHeight - list.scrollTop - list.clientHeight < 40;
  };

  const stopped = ['revoked', 'unauthorized'].includes(state.status);
  const text = draft.trim();
  const submit = (event) => {
    event.preventDefault();
    if (!text || text.length > MAX_LENGTH || stopped) return;
    scrollRef.current.atBottom = true;
    if (clientRef.current?.send(text)) setDraft('');
  };
  const handleKeyDown = (event) => {
    if (
      event.key === 'Enter' &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing
    )
      submit(event);
  };

  return (
    <section className="wm-section chat">
      <div className="wm-heading">
        <div>
          <h2>Chat</h2>
          <p>Trò chuyện chung của mọi thành viên trong workspace.</p>
        </div>
        <span
          className={`chat-status chat-status-${state.status}`}
          role="status"
        >
          {statusLabels[state.status]}
        </span>
      </div>

      {state.error && (
        <p role="alert" className="wm-error">
          {state.error}
        </p>
      )}

      <div
        className="chat-messages"
        ref={listRef}
        onScroll={handleScroll}
        tabIndex={0}
        aria-label="Tin nhắn"
      >
        {state.hasMore && (
          <button
            className="wm-button chat-older"
            disabled={state.loadingOlder}
            onClick={() => clientRef.current?.loadOlder()}
          >
            {state.loadingOlder ? 'Đang tải...' : 'Tải tin nhắn cũ hơn'}
          </button>
        )}
        {!state.historyLoaded && !state.error ? (
          <p className="chat-empty">Đang tải tin nhắn...</p>
        ) : state.messages.length === 0 ? (
          <p className="chat-empty">
            Chưa có tin nhắn nào. Hãy bắt đầu cuộc trò chuyện.
          </p>
        ) : (
          <ol>
            {state.messages.map((message) => {
              const mine = message.user?.id === userId;
              return (
                <li
                  key={message.id || message.clientId}
                  className={`chat-message ${mine ? 'chat-mine' : ''}`}
                >
                  <div className="chat-meta">
                    <strong>
                      {mine
                        ? 'Bạn'
                        : message.user?.name || 'Người dùng không còn tồn tại'}
                    </strong>
                    <time dateTime={message.createdAt}>
                      {formatTime(message.createdAt)}
                    </time>
                  </div>
                  <div className="chat-bubble">{message.content}</div>
                  {message.status === 'sending' && (
                    <small className="chat-note">
                      {state.status === 'connected'
                        ? 'Đang gửi...'
                        : 'Sẽ gửi khi có kết nối'}
                    </small>
                  )}
                  {message.status === 'failed' && (
                    <small className="chat-note wm-error" role="alert">
                      {message.error || 'Không gửi được.'}{' '}
                      {!stopped && (
                        <button
                          className="chat-link"
                          onClick={() =>
                            clientRef.current?.retry(message.clientId)
                          }
                        >
                          Gửi lại
                        </button>
                      )}{' '}
                      <button
                        className="chat-link"
                        onClick={() =>
                          clientRef.current?.discard(message.clientId)
                        }
                      >
                        Xoá
                      </button>
                    </small>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </div>

      <form className="chat-form" onSubmit={submit}>
        <label className="chat-sr-only" htmlFor="chat-input">
          Tin nhắn
        </label>
        <textarea
          id="chat-input"
          rows={2}
          value={draft}
          disabled={stopped}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={
            stopped
              ? 'Bạn không thể gửi tin nhắn'
              : 'Nhập tin nhắn, Enter để gửi, Shift+Enter để xuống dòng'
          }
        />
        <button
          type="submit"
          className="wm-button wm-primary"
          disabled={!text || text.length > MAX_LENGTH || stopped}
        >
          Gửi
        </button>
      </form>
      {text.length > MAX_LENGTH && (
        <p role="alert" className="wm-error">
          Tin nhắn dài {text.length}/{MAX_LENGTH} ký tự.
        </p>
      )}
    </section>
  );
}
