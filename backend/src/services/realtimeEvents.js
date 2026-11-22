import { EventEmitter } from 'node:events';

// Kênh sự kiện trong cùng tiến trình giữa REST API và Yjs gateway. Ở chế độ
// unified server, thay đổi danh sách tab được đẩy ngay tới người đang mở tài
// liệu. Nếu Yjs chạy ở tiến trình khác, client vẫn tự làm mới định kỳ và
// guard quyền realtime vẫn tự đóng kết nối của tab đã xóa.
export const realtimeEvents = new EventEmitter();
realtimeEvents.setMaxListeners(20);

export const TABS_CHANGED = 'tabs-changed';

export const notifyTabsChanged = (documentId, { deletedTabId } = {}) => {
  try {
    realtimeEvents.emit(TABS_CHANGED, {
      documentId: String(documentId).toLowerCase(),
      deletedTabId: deletedTabId ? String(deletedTabId).toLowerCase() : null,
    });
  } catch (error) {
    // Thông báo chỉ là tối ưu; dữ liệu đã được ghi thành công.
    console.error('Failed to publish tab change:', error);
  }
};
