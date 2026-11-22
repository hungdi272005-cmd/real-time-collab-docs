import { useId, useState } from 'react';
import WorkspaceDialog from '../../components/workspace/WorkspaceDialog';

// Bỏ qua bước xác nhận chỉ trong phiên làm việc hiện tại: xóa tab chưa hoàn
// tác được trên giao diện, nên không lưu lựa chọn này vĩnh viễn.
const skipKey = (userId) =>
  `collab:skip-delete-tab-confirm:${userId || 'anon'}`;

export const shouldSkipDeleteTabConfirm = (userId) => {
  try {
    return window.sessionStorage.getItem(skipKey(userId)) === '1';
  } catch {
    return false;
  }
};

const rememberSkipDeleteTabConfirm = (userId) => {
  try {
    window.sessionStorage.setItem(skipKey(userId), '1');
  } catch {
    // Trình duyệt chặn lưu trữ: lần sau vẫn hỏi, không sao.
  }
};

export default function DeleteTabDialog({
  tab,
  userId,
  busy,
  error,
  onCancel,
  onConfirm,
}) {
  const [skipNext, setSkipNext] = useState(false);
  const checkboxId = useId();
  return (
    <WorkspaceDialog
      className="wm-workspace-dialog doc-tab-delete-dialog"
      title={`Bạn có chắc chắn muốn xóa tab “${tab.title}”?`}
      description="Nội dung và bình luận của tab sẽ bị ẩn với mọi thành viên và không thể khôi phục."
      busy={busy}
      onClose={onCancel}
      footer={
        <div className="wm-dialog-footer">
          {/* Nút Hủy đứng trước để nhận focus mặc định, tránh lỡ tay xóa. */}
          <button
            className="wm-button"
            type="button"
            disabled={busy}
            onClick={onCancel}
          >
            Hủy
          </button>
          <button
            className="wm-button wm-workspace-danger"
            type="button"
            disabled={busy}
            onClick={() => {
              if (skipNext) rememberSkipDeleteTabConfirm(userId);
              onConfirm();
            }}
          >
            {busy ? 'Đang xóa...' : 'Xóa tab'}
          </button>
        </div>
      }
    >
      <div className="doc-tab-delete-options">
        <input
          id={checkboxId}
          type="checkbox"
          checked={skipNext}
          disabled={busy}
          onChange={(event) => setSkipNext(event.target.checked)}
        />
        <label htmlFor={checkboxId}>
          Không hỏi lại trong phiên làm việc này
        </label>
      </div>
      {error && (
        <p role="alert" className="wm-workspace-form-error">
          {error}
        </p>
      )}
    </WorkspaceDialog>
  );
}
