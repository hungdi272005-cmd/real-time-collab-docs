// Trạng thái chat của một workspace, tách khỏi React và Socket.IO để kiểm thử
// được bằng node:test. `socket` chỉ cần có on/off/emit/connected/disconnect;
// `fetchMessages({ before, after, limit })` trả về { messages, hasMore }.
//
// - Mất mạng: tin đang gửi được giữ lại và gửi lại khi kết nối trở lại; các
//   tin bị lỡ được tải bù bằng con trỏ `after`.
// - Gửi trùng: mỗi tin có một clientId cố định qua mọi lần gửi lại, server chỉ
//   lưu một bản; tin nhận về được khử trùng theo id.
// - Quyền bị thu hồi: dừng hẳn, không kết nối lại.

const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export const createChatClient = ({
  socket,
  workspaceId,
  user,
  fetchMessages,
  refreshSession,
  onChange = () => {},
  createId = () => crypto.randomUUID(),
  pageSize = 30,
  ackTimeoutMs = 8000,
  maxCatchUpPages = 5,
}) => {
  let confirmed = [];
  let pending = [];
  let status = socket.connected ? 'joining' : 'connecting';
  let hasMore = false;
  let historyLoaded = false;
  let loadingOlder = false;
  let error = '';
  let destroyed = false;
  let refreshingAuth = false;
  // Tăng mỗi lần kết nối lại, để bỏ kết quả của lần kết nối cũ.
  let session = 0;

  const publish = () => {
    if (destroyed) return;
    onChange({
      status,
      messages: [...confirmed, ...pending],
      hasMore,
      historyLoaded,
      loadingOlder,
      error,
    });
  };

  const addConfirmed = (messages) => {
    const known = new Set(confirmed.map((message) => message.id));
    const fresh = messages.filter((message) => !known.has(message.id));
    if (fresh.length) confirmed = [...confirmed, ...fresh].sort(byId);
    // Tin của chính mình đã được server lưu thì không còn là tin đang chờ.
    const mine = new Set(
      messages
        .filter((message) => message.user?.id === user?.id)
        .map((message) => message.clientId)
    );
    pending = pending.filter((item) => !mine.has(item.clientId));
  };

  const revoke = (message) => {
    status = 'revoked';
    error = message || 'Bạn không còn quyền truy cập cuộc trò chuyện này.';
    pending = pending.map((item) => ({ ...item, status: 'failed' }));
    session++;
    socket.disconnect();
    publish();
  };

  const emit = (event, payload) =>
    new Promise((resolve) => {
      const timer = setTimeout(() => resolve(null), ackTimeoutMs);
      socket.emit(event, payload, (reply) => {
        clearTimeout(timer);
        resolve(reply || null);
      });
    });

  const deliver = async (item) => {
    const current = session;
    const reply = await emit('chat:send', {
      workspaceId,
      content: item.content,
      clientId: item.clientId,
    });
    if (destroyed || status === 'revoked') return;
    if (!pending.some((entry) => entry.clientId === item.clientId)) return;
    if (reply?.ok) {
      addConfirmed([reply.message]);
    } else if (reply?.code === 'forbidden') {
      revoke(reply.message);
      return;
    } else if (!reply && (current !== session || status !== 'connected')) {
      // Mất kết nối trong lúc chờ: giữ nguyên để gửi lại khi kết nối trở lại.
      return;
    } else {
      pending = pending.map((entry) =>
        entry.clientId === item.clientId
          ? {
              ...entry,
              status: 'failed',
              error: reply?.message || 'Không gửi được tin nhắn.',
            }
          : entry
      );
    }
    publish();
  };

  const loadHistory = async (current) => {
    if (historyLoaded && confirmed.length) {
      let cursor = confirmed.at(-1).id;
      for (let page = 0; page < maxCatchUpPages; page++) {
        const result = await fetchMessages({ after: cursor, limit: pageSize });
        if (current !== session) return false;
        addConfirmed(result.messages);
        if (!result.hasMore || !result.messages.length) return true;
        cursor = result.messages.at(-1).id;
      }
      // Lỡ quá nhiều tin: bỏ phần đang có và lấy lại trang mới nhất.
      confirmed = [];
    }
    const result = await fetchMessages({ limit: pageSize });
    if (current !== session) return false;
    addConfirmed(result.messages);
    hasMore = result.hasMore;
    historyLoaded = true;
    return true;
  };

  const join = async () => {
    const current = ++session;
    status = 'joining';
    publish();
    const reply = await emit('chat:join', { workspaceId });
    if (destroyed || current !== session) return;
    if (reply?.code === 'forbidden') {
      revoke(reply.message);
      return;
    }
    if (!reply?.ok) {
      // Không vào được phòng (server lỗi hoặc không trả lời): kết nối lại.
      status = 'offline';
      publish();
      socket.disconnect();
      setTimeout(() => {
        if (!destroyed && status === 'offline') socket.connect();
      }, 2000);
      return;
    }
    // Đã ở trong phòng nên tin mới đến trong lúc tải lịch sử không bị lỡ.
    try {
      if (!(await loadHistory(current))) return;
      error = '';
    } catch (cause) {
      if (destroyed || current !== session) return;
      if (cause?.response?.status === 403) {
        revoke(cause.response.data?.message);
        return;
      }
      error = 'Không tải được lịch sử tin nhắn.';
    }
    if (destroyed) return;
    status = 'connected';
    publish();
    pending
      .filter((item) => item.status === 'sending')
      .forEach((item) => deliver(item));
  };

  const stopped = () => status === 'revoked' || status === 'unauthorized';
  const onConnect = () => {
    if (!stopped()) join();
  };
  const onDisconnect = () => {
    if (status === 'revoked') return;
    session++;
    status = 'offline';
    publish();
  };
  const onMessage = (message) => {
    if (message?.workspaceId !== workspaceId || status === 'revoked') return;
    addConfirmed([message]);
    publish();
  };
  const onRevoked = (info) => {
    if (info?.workspaceId === workspaceId) revoke();
  };
  const onConnectError = async (cause) => {
    if (cause?.message !== 'unauthorized' || status === 'revoked') return;
    if (refreshingAuth) return;
    if (!refreshSession) {
      status = 'unauthorized';
      error = 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.';
      socket.disconnect();
      publish();
      return;
    }
    refreshingAuth = true;
    status = 'connecting';
    error = '';
    publish();
    socket.disconnect();
    try {
      await refreshSession();
      if (!destroyed && status !== 'revoked') socket.connect();
    } catch {
      if (destroyed || status === 'revoked') return;
      status = 'unauthorized';
      error = 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.';
      publish();
      if (typeof window !== 'undefined')
        window.dispatchEvent(new Event('auth:expired'));
    } finally {
      refreshingAuth = false;
    }
  };

  socket.on('connect', onConnect);
  socket.on('disconnect', onDisconnect);
  socket.on('connect_error', onConnectError);
  socket.on('chat:message', onMessage);
  const onAuthRevoked = () => {
    onConnectError({ message: 'unauthorized' });
    if (typeof window !== 'undefined')
      window.dispatchEvent(new Event('auth:expired'));
  };
  socket.on('auth:revoked', onAuthRevoked);
  socket.on('chat:revoked', onRevoked);
  if (socket.connected) join();
  else publish();

  return {
    send(content) {
      const text = String(content).trim();
      if (!text || status === 'revoked' || status === 'unauthorized') {
        return false;
      }
      const item = {
        clientId: createId(),
        content: text,
        user,
        status: 'sending',
        createdAt: new Date().toISOString(),
      };
      pending = [...pending, item];
      publish();
      if (status === 'connected') deliver(item);
      return true;
    },
    retry(clientId) {
      const item = pending.find((entry) => entry.clientId === clientId);
      if (!item || item.status !== 'failed' || status === 'revoked') return;
      const next = { ...item, status: 'sending', error: undefined };
      pending = pending.map((entry) => (entry === item ? next : entry));
      publish();
      if (status === 'connected') deliver(next);
    },
    discard(clientId) {
      pending = pending.filter((entry) => entry.clientId !== clientId);
      publish();
    },
    async loadOlder() {
      if (loadingOlder || !hasMore || !confirmed.length) return;
      loadingOlder = true;
      publish();
      try {
        const result = await fetchMessages({
          before: confirmed[0].id,
          limit: pageSize,
        });
        addConfirmed(result.messages);
        hasMore = result.hasMore;
        error = '';
      } catch (cause) {
        if (cause?.response?.status === 403) {
          revoke(cause.response.data?.message);
          return;
        }
        error = 'Không tải được tin nhắn cũ hơn.';
      } finally {
        loadingOlder = false;
        publish();
      }
    },
    destroy() {
      destroyed = true;
      session++;
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('connect_error', onConnectError);
      socket.off('chat:message', onMessage);
      socket.off('auth:revoked', onAuthRevoked);
      socket.off('chat:revoked', onRevoked);
      socket.disconnect();
    },
  };
};
