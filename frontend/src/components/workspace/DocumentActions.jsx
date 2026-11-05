import { useState } from 'react';
import { documentApi } from '../../api/documentApi';
import WorkspaceDialog from './WorkspaceDialog';

export default function DocumentActions({ workspaceId, document, onChange }) {
  const [action, setAction] = useState('');
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (event) => {
    event.preventDefault();
    if (busy || (action === 'rename' && !title.trim())) return;
    setBusy(true);
    setError('');
    try {
      if (action === 'rename') {
        const { data } = await documentApi.renameDocument(
          workspaceId,
          document._id,
          title.trim()
        );
        onChange(data.document, document._id);
      } else {
        await documentApi.deleteDocument(workspaceId, document._id);
        onChange(null, document._id);
      }
      setAction('');
    } catch (err) {
      setError(
        err.response?.data?.message ||
          'Không thể cập nhật tài liệu. Vui lòng thử lại.'
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="wm-actions">
      <button
        className="wm-button"
        onClick={() => {
          setTitle(document.title);
          setError('');
          setAction('rename');
        }}
        aria-label={`Đổi tên ${document.title}`}
      >
        Đổi tên
      </button>
      <button
        className="wm-button wm-danger"
        onClick={() => {
          setError('');
          setAction('delete');
        }}
        aria-label={`Xóa ${document.title}`}
      >
        Xóa
      </button>
      {action && (
        <WorkspaceDialog
          title={action === 'rename' ? 'Đổi tên tài liệu' : 'Xóa tài liệu'}
          busy={busy}
          onClose={() => setAction('')}
        >
          <form onSubmit={submit} className="wm-form">
            {action === 'rename' ? (
              <label>
                Tên tài liệu
                <input
                  autoFocus
                  required
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  disabled={busy}
                />
              </label>
            ) : (
              <p>
                Bạn muốn xóa “{document.title}”? Tài liệu sẽ không còn xuất hiện
                trong danh sách.
              </p>
            )}
            {error && (
              <p role="alert" className="wm-error">
                {error}
              </p>
            )}
            <button
              className={`wm-button ${action === 'delete' ? 'wm-danger' : 'wm-primary'}`}
              disabled={busy || (action === 'rename' && !title.trim())}
            >
              {busy
                ? 'Đang xử lý...'
                : action === 'rename'
                  ? 'Lưu tên'
                  : 'Xác nhận xóa'}
            </button>
          </form>
        </WorkspaceDialog>
      )}
    </div>
  );
}
