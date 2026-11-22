// Own the retry loop so every socket attempt gets a fresh, authorized ticket.
// Keep the same provider/Y.Doc: Yjs exchanges only the missing updates on reconnect.
export const createRealtimeConnection = ({
  provider,
  authorize,
  onAccess = () => {},
  environment = window,
  isOnline = () => environment.navigator?.onLine !== false,
  retryDelayMs = 1000,
  maxRetryDelayMs = 30000,
  attemptTimeoutMs = 15000,
  random = Math.random,
}) => {
  let state = { phase: 'connecting', message: '', attempt: 0 };
  let disposed = false;
  let generation = 0;
  let failures = 0;
  let retryTimer;
  let deadline;
  let request;
  let suppressClose = false;
  const listeners = new Set();
  const publish = (phase, message = '') => {
    state = { phase, message, attempt: failures };
    listeners.forEach((listener) => listener());
  };
  const cancelAttempt = () => {
    generation += 1;
    clearTimeout(retryTimer);
    clearTimeout(deadline);
    request?.abort();
    request = null;
    suppressClose = true;
    provider.disconnect();
    suppressClose = false;
  };
  const retry = (message) => {
    if (disposed) return;
    cancelAttempt();
    if (!isOnline()) {
      publish('offline', 'Mất mạng. Sẽ tự kết nối lại khi có mạng.');
      return;
    }
    failures += 1;
    publish('retrying', message || 'Kết nối gián đoạn. Đang tự thử lại.');
    const delay = Math.min(
      maxRetryDelayMs,
      retryDelayMs * 2 ** Math.min(failures - 1, 10)
    );
    retryTimer = setTimeout(attempt, delay * (0.8 + random() * 0.2));
  };
  const attempt = async () => {
    if (disposed) return;
    cancelAttempt();
    if (!isOnline()) {
      publish('offline', 'Mất mạng. Sẽ tự kết nối lại khi có mạng.');
      return;
    }
    const current = generation;
    request = new AbortController();
    publish('connecting');
    deadline = setTimeout(() => {
      retry('Máy chủ chưa phản hồi. Đang tự thử kết nối lại.');
    }, attemptTimeoutMs);
    try {
      const { ticket, documentInfo } = await authorize(request.signal);
      if (disposed || current !== generation) return;
      if (typeof ticket !== 'string' || !ticket)
        throw new Error('Missing connection ticket');
      onAccess(documentInfo);
      provider.params = { ...provider.params, ticket };
      try {
        provider.connect();
      } finally {
        // y-websocket v2 otherwise retries internally with an expired ticket.
        // Sending updates uses wsconnected, not shouldConnect.
        provider.shouldConnect = false;
      }
    } catch (error) {
      if (disposed || current !== generation) return;
      const status = error.response?.status;
      if ([400, 401, 403, 404].includes(status)) {
        cancelAttempt();
        publish(
          'blocked',
          status === 401
            ? 'Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.'
            : status === 403
              ? 'Bạn không còn quyền truy cập tài liệu này.'
              : 'Tài liệu không tồn tại hoặc đã bị xóa.'
        );
      } else retry('Chưa thể kết nối máy chủ. Đang tự thử lại.');
    }
  };
  const onClose = (event) => {
    if (suppressClose || disposed) return;
    if (
      event?.code === 4004 ||
      (event?.code === 4003 && event.reason !== 'role-changed')
    ) {
      cancelAttempt();
      publish(
        'blocked',
        event.code === 4004
          ? event.reason === 'tab-deleted'
            ? 'Tab này đã bị xóa. Kết nối cộng tác đã đóng.'
            : 'Tài liệu đã bị xóa. Kết nối cộng tác đã đóng.'
          : event.reason === 'session-revoked'
            ? 'Phiên đăng nhập đã kết thúc. Vui lòng đăng nhập lại.'
            : event.reason === 'workspace-deleted'
              ? 'Workspace đã bị xóa. Kết nối cộng tác đã đóng.'
              : 'Bạn không còn quyền truy cập tài liệu này.'
      );
      return;
    }
    retry(
      event?.code === 4003
        ? 'Quyền của bạn vừa thay đổi. Đang xác nhận lại quyền.'
        : undefined
    );
  };
  const onStatus = ({ status }) => {
    if (!disposed && status === 'connected') publish('syncing');
  };
  const onSync = (synced) => {
    if (!disposed && synced && provider.wsconnected) {
      clearTimeout(deadline);
      failures = 0;
      publish('connected');
    }
  };
  const onOffline = () => {
    if (disposed || state.phase === 'blocked') return;
    cancelAttempt();
    publish('offline', 'Mất mạng. Sẽ tự kết nối lại khi có mạng.');
  };
  const onOnline = () => {
    if (state.phase === 'offline') void attempt();
  };
  provider.on('connection-close', onClose);
  provider.on('status', onStatus);
  provider.on('sync', onSync);
  environment.addEventListener('offline', onOffline);
  environment.addEventListener('online', onOnline);

  return {
    start: () => void attempt(),
    reconnect: () => {
      failures = 0;
      void attempt();
    },
    getSnapshot: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    destroy: () => {
      disposed = true;
      cancelAttempt();
      provider.off('connection-close', onClose);
      provider.off('status', onStatus);
      provider.off('sync', onSync);
      environment.removeEventListener('offline', onOffline);
      environment.removeEventListener('online', onOnline);
      listeners.clear();
    },
  };
};
