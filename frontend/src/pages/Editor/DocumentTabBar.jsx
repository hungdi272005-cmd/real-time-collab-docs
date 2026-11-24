import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  afterTabIdForIndex,
  afterTabIdForOffset,
  dragShiftFor,
  dragTargetIndex,
  MAX_TAB_TITLE_LENGTH,
  validateTabTitle,
} from './documentTabs';
import './DocumentTabs.css';

const MAX_TABS = 50;
// Phải kéo quá ngưỡng này mới tính là kéo, để nhấp chuột vẫn là chọn tab.
const DRAG_THRESHOLD_PX = 5;
const SETTLE_MS = 160;

// Vị trí theo dải tab (kể cả transform đang áp dụng), không đổi khi dải tab
// bị cuộn ngang giữa hai lần đo.
const measure = (list, nodes, tabs) => {
  const origin = list ? list.getBoundingClientRect().left - list.scrollLeft : 0;
  return tabs.map((tab) => {
    const rect = nodes.get(tab._id)?.getBoundingClientRect();
    return {
      id: tab._id,
      left: (rect?.left ?? 0) - origin,
      width: rect?.width ?? 0,
    };
  });
};

export default function DocumentTabBar({
  tabs,
  activeTabId,
  canEdit,
  busy,
  error,
  notice,
  onSelect,
  onCreate,
  onRename,
  onMove,
  onDelete,
}) {
  const [editing, setEditing] = useState(null);
  const [draft, setDraft] = useState('');
  const [draftError, setDraftError] = useState('');
  // { id, dx, fromIndex, targetIndex, shift } trong lúc đang kéo.
  const [dragView, setDragView] = useState(null);
  const [settling, setSettling] = useState(false);
  const list = useRef(null);
  const nodes = useRef(new Map());
  const buttons = useRef(new Map());
  const drag = useRef(null);
  const suppressClick = useRef(false);
  // Vị trí đang hiển thị ngay trước khi đổi thứ tự, để trượt từ đó (FLIP).
  const flipFrom = useRef(null);
  const restingRects = useRef(null);
  const refocus = useRef(null);
  // Enter gửi form rồi input mất focus (blur): chỉ gửi một lần.
  const submitting = useRef(false);
  const order = tabs.map((tab) => tab._id).join(',');

  // Tab đang sửa tên hoặc đang kéo có thể vừa bị người khác xóa.
  useEffect(() => {
    if (editing && !tabs.some((tab) => tab._id === editing)) setEditing(null);
    if (drag.current && !tabs.some((tab) => tab._id === drag.current.id)) {
      drag.current = null;
      setDragView(null);
    }
  }, [tabs, editing]);

  // Thứ tự đổi (do mình thả tab hoặc người khác sắp xếp): các tab trượt từ
  // vị trí cũ sang vị trí mới thay vì nhảy tức thì.
  useLayoutEffect(() => {
    const before = flipFrom.current || restingRects.current;
    flipFrom.current = null;
    const after = measure(list.current, nodes.current, tabs);
    if (
      before &&
      !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    )
      for (const rect of after) {
        const previous = before.find((item) => item.id === rect.id);
        const dx = previous ? previous.left - rect.left : 0;
        if (Math.abs(dx) >= 1)
          nodes.current
            .get(rect.id)
            ?.animate?.(
              [
                { transform: `translateX(${dx}px)` },
                { transform: 'translateX(0)' },
              ],
              { duration: SETTLE_MS, easing: 'cubic-bezier(0.2, 0, 0, 1)' }
            );
      }
    restingRects.current = after;
    if (refocus.current) {
      buttons.current.get(refocus.current)?.focus();
      refocus.current = null;
    }
    setSettling(false);
    // Chỉ chạy khi thứ tự thay đổi.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order]);

  const startRename = (tab) => {
    setEditing(tab._id);
    setDraft(tab.title);
    setDraftError('');
  };
  const submitRename = async (tab) => {
    if (submitting.current) return;
    const { title, error: invalid } = validateTabTitle(draft);
    if (invalid) {
      setDraftError(invalid);
      return;
    }
    submitting.current = true;
    try {
      if (title !== tab.title && !(await onRename(tab, title))) return;
      setEditing(null);
    } finally {
      submitting.current = false;
    }
  };

  const finishDrag = (commit) => {
    const current = drag.current;
    drag.current = null;
    if (!current?.started) return;
    suppressClick.current = true;
    const tab = tabs.find((item) => item._id === current.id);
    const afterTabId =
      commit && tab
        ? afterTabIdForIndex(tabs, tab._id, current.targetIndex)
        : undefined;
    if (afterTabId !== undefined) {
      // Tắt transition CSS trong lần vẽ đổi thứ tự; FLIP lo phần trượt.
      flipFrom.current = measure(list.current, nodes.current, tabs);
      setSettling(true);
      onMove(tab, afterTabId);
    }
    setDragView(null);
  };

  const onPointerDown = (event, tab, index) => {
    // Sau một lần kéo, click rơi vào thẻ tab chứ không vào nút: luôn xóa cờ.
    suppressClick.current = false;
    if (
      !canEdit ||
      busy ||
      event.button !== 0 ||
      event.pointerType === 'touch' ||
      event.target.closest('.doc-tab-close')
    )
      return;
    drag.current = {
      id: tab._id,
      pointerId: event.pointerId,
      startX: event.clientX,
      fromIndex: index,
      targetIndex: index,
      started: false,
    };
  };
  const onPointerMove = (event) => {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    let dx = event.clientX - current.startX;
    if (!current.started) {
      if (Math.abs(dx) < DRAG_THRESHOLD_PX) return;
      current.started = true;
      current.rects = measure(list.current, nodes.current, tabs);
      const first = current.rects[0];
      const last = current.rects.at(-1);
      const self = current.rects[current.fromIndex];
      const gap =
        current.rects.length > 1
          ? Math.max(0, current.rects[1].left - first.left - first.width)
          : 0;
      current.shift = self.width + gap;
      // Tab không được kéo ra ngoài dải tab.
      current.minDx = first.left - self.left;
      current.maxDx = last.left + last.width - (self.left + self.width);
      event.currentTarget.setPointerCapture?.(event.pointerId);
    }
    dx = Math.min(current.maxDx, Math.max(current.minDx, dx));
    current.targetIndex = dragTargetIndex(current.rects, current.fromIndex, dx);
    setDragView({
      id: current.id,
      dx,
      fromIndex: current.fromIndex,
      targetIndex: current.targetIndex,
      shift: current.shift,
    });
  };

  useEffect(() => {
    if (!dragView) return undefined;
    const cancel = (event) => {
      if (event.key === 'Escape') finishDrag(false);
    };
    document.addEventListener('keydown', cancel);
    return () => document.removeEventListener('keydown', cancel);
  });

  const moveWithKeyboard = (tab, offset) => {
    const afterTabId = afterTabIdForOffset(tabs, tab._id, offset);
    if (afterTabId === undefined) return;
    refocus.current = tab._id;
    onMove(tab, afterTabId);
  };
  const focusTab = (index) => {
    const tab = tabs[(index + tabs.length) % tabs.length];
    buttons.current.get(tab._id)?.focus();
  };

  return (
    <nav className="doc-tabs" aria-label="Các tab trong tài liệu">
      <div
        className={[
          'doc-tabs-list',
          dragView && 'is-dragging',
          settling && 'is-settling',
        ]
          .filter(Boolean)
          .join(' ')}
        ref={list}
        role="tablist"
        aria-orientation="horizontal"
      >
        {tabs.map((tab, index) => {
          const active = tab._id === activeTabId;
          const setNode = (node) => {
            if (node) nodes.current.set(tab._id, node);
            else nodes.current.delete(tab._id);
          };
          if (editing === tab._id)
            return (
              <form
                key={tab._id}
                ref={setNode}
                className="doc-tab doc-tab-editing"
                onSubmit={(event) => {
                  event.preventDefault();
                  void submitRename(tab);
                }}
              >
                <input
                  autoFocus
                  aria-label="Tên tab"
                  aria-invalid={Boolean(draftError)}
                  maxLength={MAX_TAB_TITLE_LENGTH}
                  value={draft}
                  disabled={busy}
                  onChange={(event) => {
                    setDraft(event.target.value);
                    setDraftError('');
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Escape') setEditing(null);
                  }}
                  onBlur={() => void submitRename(tab)}
                />
                {draftError && (
                  <span className="doc-tab-input-error" role="alert">
                    {draftError}
                  </span>
                )}
              </form>
            );
          const lifted = dragView?.id === tab._id;
          const dx = lifted
            ? dragView.dx
            : dragView
              ? dragShiftFor(
                  index,
                  dragView.fromIndex,
                  dragView.targetIndex,
                  dragView.shift
                )
              : 0;
          return (
            <div
              key={tab._id}
              ref={setNode}
              className={[
                'doc-tab',
                active && 'is-active',
                lifted && 'is-lifted',
              ]
                .filter(Boolean)
                .join(' ')}
              style={dx ? { transform: `translateX(${dx}px)` } : undefined}
              onPointerDown={(event) => onPointerDown(event, tab, index)}
              onPointerMove={onPointerMove}
              onPointerUp={() => finishDrag(true)}
              onPointerCancel={() => finishDrag(false)}
              onLostPointerCapture={() => {
                if (drag.current?.started) finishDrag(true);
              }}
            >
              <button
                ref={(node) => {
                  if (node) buttons.current.set(tab._id, node);
                  else buttons.current.delete(tab._id);
                }}
                type="button"
                role="tab"
                className="doc-tab-button"
                aria-selected={active}
                tabIndex={active ? 0 : -1}
                title={
                  canEdit
                    ? `${tab.title}\nKéo để sắp xếp · nhấp đúp để đổi tên`
                    : tab.title
                }
                onClick={() => {
                  if (suppressClick.current) {
                    suppressClick.current = false;
                    return;
                  }
                  if (!active) onSelect(tab._id);
                }}
                onDoubleClick={() => canEdit && !busy && startRename(tab)}
                onKeyDown={(event) => {
                  const reorder =
                    canEdit && !busy && event.ctrlKey && event.shiftKey;
                  if (reorder && event.key === 'ArrowLeft')
                    moveWithKeyboard(tab, -1);
                  else if (reorder && event.key === 'ArrowRight')
                    moveWithKeyboard(tab, 1);
                  else if (event.key === 'ArrowRight') focusTab(index + 1);
                  else if (event.key === 'ArrowLeft') focusTab(index - 1);
                  else if (event.key === 'Home') focusTab(0);
                  else if (event.key === 'End') focusTab(tabs.length - 1);
                  else if (event.key === 'F2' && canEdit && !busy)
                    startRename(tab);
                  else if (
                    event.key === 'Delete' &&
                    canEdit &&
                    !busy &&
                    tabs.length > 1
                  )
                    onDelete(tab);
                  else return;
                  event.preventDefault();
                }}
              >
                {tab.title}
              </button>
              {canEdit && tabs.length > 1 && (
                <button
                  type="button"
                  className="doc-tab-close"
                  aria-label={`Xóa tab ${tab.title}`}
                  title="Xóa tab"
                  tabIndex={-1}
                  disabled={busy}
                  onClick={() => onDelete(tab)}
                >
                  <svg viewBox="0 0 16 16" aria-hidden="true">
                    <path d="M4 4l8 8M12 4l-8 8" />
                  </svg>
                </button>
              )}
            </div>
          );
        })}
      </div>
      {canEdit && (
        <button
          type="button"
          className="doc-tabs-add"
          disabled={busy || tabs.length >= MAX_TABS}
          title={
            tabs.length >= MAX_TABS
              ? `Mỗi tài liệu có tối đa ${MAX_TABS} tab`
              : 'Thêm tab mới'
          }
          onClick={onCreate}
        >
          + Thêm tab
        </button>
      )}
      {error && (
        <p className="doc-tabs-error" role="alert">
          {error}
        </p>
      )}
      {notice && !error && (
        <p className="doc-tabs-notice" role="status">
          {notice}
        </p>
      )}
    </nav>
  );
}
