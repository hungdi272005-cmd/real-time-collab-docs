import { useId, useState } from 'react';
import { workspaceApi } from '../../api/workspaceApi';
import WorkspaceDialog from './WorkspaceDialog';

export default function WorkspaceActions({ workspace, onUpdated, onDeleted }) {
  const [mode, setMode] = useState(null);
  const [name, setName] = useState(workspace.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const formId = useId();
  const inputId = useId();
  const helpId = useId();
  const errorId = useId();
  if (workspace.role !== 'owner') return null;
  const open = (value) => {
    setMode(value);
    setName(workspace.name);
    setError('');
  };
  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      if (mode === 'rename') {
        const { data } = await workspaceApi.renameWorkspace(
          workspace._id,
          name.trim()
        );
        onUpdated(data.workspace);
      } else {
        await workspaceApi.deleteWorkspace(workspace._id);
        onDeleted(workspace._id);
      }
      setMode(null);
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể cập nhật Workspace.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="wm-actions">
      <button className="wm-button" onClick={() => open('rename')}>
        Đổi tên Workspace
      </button>
      <button className="wm-button wm-danger" onClick={() => open('delete')}>
        Xóa Workspace
      </button>
      {mode && (
        <WorkspaceDialog
          className="wm-workspace-dialog"
          title={mode === 'rename' ? 'Đổi tên Workspace' : 'Xóa Workspace'}
          description={
            mode === 'rename'
              ? 'Tên mới sẽ được cập nhật cho tất cả thành viên trong nhóm.'
              : 'Kiểm tra lại trước khi xóa không gian làm việc này.'
          }
          busy={busy}
          onClose={() => setMode(null)}
          footer={
            <div className="wm-dialog-footer">
              <button
                className="wm-button"
                type="button"
                disabled={busy}
                onClick={() => setMode(null)}
              >
                Hủy
              </button>
              <button
                className={`wm-button ${mode === 'rename' ? 'wm-primary' : 'wm-workspace-danger'}`}
                form={formId}
                type="submit"
                disabled={
                  busy ||
                  (mode === 'rename' &&
                    (!name.trim() || name.trim() === workspace.name))
                }
              >
                {busy
                  ? 'Đang xử lý...'
                  : mode === 'rename'
                    ? 'Lưu tên'
                    : 'Xác nhận xóa'}
              </button>
            </div>
          }
        >
          <form className="wm-workspace-form" id={formId} onSubmit={submit}>
            {mode === 'rename' ? (
              <div className="wm-workspace-field">
                <label htmlFor={inputId}>Tên Workspace</label>
                <input
                  id={inputId}
                  autoFocus
                  required
                  maxLength={120}
                  value={name}
                  disabled={busy}
                  aria-invalid={Boolean(error)}
                  aria-describedby={`${helpId}${error ? ` ${errorId}` : ''}`}
                  onChange={(e) => setName(e.target.value)}
                />
                <div className="wm-workspace-field-hint" id={helpId}>
                  <span>Tên ngắn gọn, dễ nhận biết.</span>
                  <span>{name.length}/120</span>
                </div>
              </div>
            ) : (
              <div className="wm-workspace-delete-note">
                <strong>{workspace.name}</strong>
                <p>
                  Mọi thành viên sẽ mất quyền truy cập tài liệu và bình luận bên
                  trong.
                </p>
                <p>
                  Dữ liệu được lưu trữ lại sau khi xóa; hiện chưa có chức năng
                  khôi phục trên giao diện.
                </p>
              </div>
            )}
            {error && (
              <p role="alert" id={errorId} className="wm-workspace-form-error">
                {error}
              </p>
            )}
          </form>
        </WorkspaceDialog>
      )}
    </div>
  );
}
