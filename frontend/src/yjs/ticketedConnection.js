import * as decoding from 'lib0/decoding';

// Phải khớp với backend/src/utils/saveStatusMessage.js.
export const MESSAGE_SAVE_STATUS = 100;
export const SAVE_STATUS_CODES = ['saved', 'error'];

// 401: phiên đăng nhập hết hạn, 403: mất quyền, 404: tài liệu đã bị xóa.
const FATAL_HTTP_STATUSES = new Set([401, 403, 404]);

export const reconnectDelay = (failures) =>
  failures === 0 ? 0 : Math.min(500 * 2 ** (failures - 1), 10000);

/** Server phát trạng thái lưu qua message riêng; provider phát lại thành sự kiện 'save-status'. */
export const installSaveStatusHandler = (provider) => {
  provider.messageHandlers[MESSAGE_SAVE_STATUS] = (
    _encoder,
    decoder,
    target
  ) => {
    const code = decoding.readVarUint(decoder);
    target.emit('save-status', [SAVE_STATUS_CODES[code] || 'error']);
  };
};

/**
 * Vé WebSocket chỉ sống 60 giây, nhưng y-websocket tự kết nối lại bằng URL cũ.
 * Hàm này giành quyền kết nối lại: mỗi lần mất kết nối sẽ xin vé mới rồi mới
 * mở lại socket, giữ nguyên Y.Doc nên thay đổi chưa gửi vẫn được đồng bộ.
 */
export const keepTicketFresh = (
  provider,
  {
    fetchTicket,
    onTicket = () => {},
    onFatal = () => {},
    delay = reconnectDelay,
    schedule = setTimeout,
    cancel = clearTimeout,
  }
) => {
  let failures = 0;
  let timer = null;
  let request = null;
  let stopped = false;

  const connectWithFreshTicket = async () => {
    timer = null;
    if (stopped || request || provider.ws) return;
    const controller = new AbortController();
    request = controller;
    let ticket;
    try {
      ticket = await fetchTicket(controller.signal);
    } catch (error) {
      if (stopped) return;
      request = null;
      if (FATAL_HTTP_STATUSES.has(error?.response?.status)) {
        stop();
        onFatal(error);
        return;
      }
      failures += 1;
      scheduleConnect();
      return;
    }
    if (stopped) return;
    request = null;
    // onTicket trả về false để huỷ kết nối này (vd. bị hạ quyền, cần tải lại).
    if (onTicket(ticket) === false) {
      stop();
      return;
    }
    provider.params = { ...provider.params, ticket: ticket.ticket };
    provider.connect();
  };

  const scheduleConnect = () => {
    if (stopped || request) return;
    if (timer !== null) cancel(timer);
    timer = schedule(connectWithFreshTicket, delay(failures));
  };

  const handleClose = () => {
    // Chặn vòng thử lại của y-websocket (vẫn dùng vé cũ), tự kết nối lại.
    provider.shouldConnect = false;
    if (stopped) return;
    // wsconnected vẫn là true nếu kết nối đang chạy bị rớt: nối lại ngay.
    // Ngược lại là một lần thử thất bại (vd. server từ chối vé): tăng thời gian chờ.
    if (!provider.wsconnected) failures += 1;
    scheduleConnect();
  };

  const handleStatus = ({ status }) => {
    if (status === 'connected') failures = 0;
  };

  const stop = () => {
    stopped = true;
    if (timer !== null) cancel(timer);
    timer = null;
    request?.abort();
    request = null;
    provider.off('connection-close', handleClose);
    provider.off('status', handleStatus);
  };

  provider.on('connection-close', handleClose);
  provider.on('status', handleStatus);

  return {
    start: (initialTicket) => {
      provider.params = { ...provider.params, ticket: initialTicket.ticket };
      provider.connect();
    },
    /** Bỏ qua thời gian chờ, thử lại ngay (nút "Kết nối lại", sự kiện online). */
    reconnectNow: () => {
      if (stopped || provider.wsconnected || provider.wsconnecting) return;
      failures = 0;
      scheduleConnect();
    },
    stop,
  };
};
