import { readVarString } from 'lib0/decoding';

// Số 4 là trạng thái lưu; 5 là "danh sách tab đã đổi" do server đẩy xuống.
export const TABS_MESSAGE = 5;
export const MAX_TAB_TITLE_LENGTH = 100;

export const roomNameFor = (documentId, tabId) =>
  `document:${documentId}:tab:${tabId}`;

const indexOf = (tabs, tabId) =>
  (tabs || []).findIndex((tab) => tab._id === tabId);

// Tab cần mở: tab trên URL nếu còn; nếu tab đó vừa bị xóa thì sang tab kề bên
// (ưu tiên tab phía sau, giống trình duyệt); còn lại là tab đầu tiên.
export const pickActiveTab = (tabs, requestedId, previousTabs = []) => {
  if (!tabs?.length) return null;
  const found = tabs.find((tab) => tab._id === requestedId);
  if (found) return found;
  const previousIndex = indexOf(previousTabs, requestedId);
  if (previousIndex >= 0) {
    const alive = new Set(tabs.map((tab) => tab._id));
    const after = previousTabs
      .slice(previousIndex + 1)
      .find((tab) => alive.has(tab._id));
    const before = previousTabs
      .slice(0, previousIndex)
      .reverse()
      .find((tab) => alive.has(tab._id));
    const neighbour = after || before;
    if (neighbour) return tabs.find((tab) => tab._id === neighbour._id);
  }
  return tabs[0];
};

// Tab sẽ mở sau khi xóa tabId (chỉ dùng khi đó là tab đang mở).
export const neighbourAfterDelete = (tabs, tabId) =>
  pickActiveTab(
    (tabs || []).filter((tab) => tab._id !== tabId),
    tabId,
    tabs
  );

// afterTabId để đặt tabId vào vị trí targetIndex (tính trên danh sách hiện
// tại). undefined nghĩa là không cần chuyển.
export const afterTabIdForIndex = (tabs, tabId, targetIndex) => {
  const from = indexOf(tabs, tabId);
  if (from < 0) return undefined;
  const others = tabs.filter((tab) => tab._id !== tabId);
  const index = Math.max(0, Math.min(targetIndex, others.length));
  if (index === from) return undefined;
  return index === 0 ? null : others[index - 1]._id;
};

export const afterTabIdForOffset = (tabs, tabId, offset) =>
  afterTabIdForIndex(tabs, tabId, indexOf(tabs, tabId) + offset);

// Kéo tab kiểu trình duyệt. rects: vị trí các tab lúc bắt đầu kéo, theo thứ
// tự hiện tại. Trả về vị trí đích tính trên danh sách KHÔNG có tab đang kéo
// (cùng quy ước với afterTabIdForIndex).
export const dragTargetIndex = (rects, fromIndex, dx) => {
  const dragged = rects[fromIndex];
  if (!dragged) return fromIndex;
  const center = dragged.left + dragged.width / 2 + dx;
  // Tab bị kẹp trong dải tab: ở mép phải tâm của nó chỉ vừa BẰNG tâm tab
  // cuối, nên khi kéo sang phải phải tính cả trường hợp bằng nhau.
  return rects.filter((rect, index) => {
    if (index === fromIndex) return false;
    const other = rect.left + rect.width / 2;
    return dx > 0 ? other <= center : other < center;
  }).length;
};

// Độ dịch của một tab khác trong lúc kéo: nhường chỗ cho tab đang kéo.
export const dragShiftFor = (index, fromIndex, targetIndex, shift) => {
  if (index === fromIndex) return 0;
  const position = index < fromIndex ? index : index - 1;
  if (position >= fromIndex && position < targetIndex) return -shift;
  if (position < fromIndex && position >= targetIndex) return shift;
  return 0;
};

// Cập nhật lạc quan trước khi server xác nhận thứ tự mới.
export const applyMove = (tabs, tabId, afterTabId) => {
  const moving = tabs.find((tab) => tab._id === tabId);
  if (!moving) return tabs;
  const others = tabs.filter((tab) => tab._id !== tabId);
  const index =
    afterTabId === null ? 0 : indexOf(others, afterTabId) + 1 || others.length;
  return [...others.slice(0, index), moving, ...others.slice(index)];
};

export const validateTabTitle = (value) => {
  const title = String(value ?? '').trim();
  if (!title) return { error: 'Tên tab không được để trống.' };
  if (title.length > MAX_TAB_TITLE_LENGTH)
    return { error: `Tên tab tối đa ${MAX_TAB_TITLE_LENGTH} ký tự.` };
  return { title };
};

// Nhận thông báo "danh sách tab đã đổi" qua kết nối Yjs của tab đang mở.
export const listenForTabChanges = (provider, onChange) => {
  const previous = provider.messageHandlers[TABS_MESSAGE];
  provider.messageHandlers[TABS_MESSAGE] = (_encoder, decoder) => {
    let payload = null;
    try {
      payload = JSON.parse(readVarString(decoder));
    } catch {
      payload = null;
    }
    if (payload?.version === 1)
      onChange({ deletedTabId: payload.deletedTabId ?? null });
  };
  return () => {
    provider.messageHandlers[TABS_MESSAGE] = previous;
  };
};
