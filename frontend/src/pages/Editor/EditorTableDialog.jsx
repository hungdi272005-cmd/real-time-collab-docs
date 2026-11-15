import { useState } from 'react';
import WorkspaceDialog from '../../components/workspace/WorkspaceDialog';
import { TABLE_LIMITS, parseTableSize } from './editorUtils';

export default function EditorTableDialog({ editor, disabled, onClose }) {
  const [rows, setRows] = useState('3');
  const [cols, setCols] = useState('3');
  const [withHeaderRow, setWithHeaderRow] = useState(true);
  const [error, setError] = useState('');

  const insertTable = () => {
    if (disabled || !editor.isEditable) {
      setError('Chưa thể chỉnh sửa. Vui lòng chờ kết nối được khôi phục.');
      return;
    }
    const rowCount = parseTableSize(rows, TABLE_LIMITS.rows);
    const colCount = parseTableSize(cols, TABLE_LIMITS.cols);
    if (!rowCount || !colCount) {
      setError(
        `Nhập số hàng từ 1 đến ${TABLE_LIMITS.rows} và số cột từ 1 đến ${TABLE_LIMITS.cols}.`
      );
      return;
    }
    editor
      .chain()
      .focus()
      .insertTable({ rows: rowCount, cols: colCount, withHeaderRow })
      .run();
    onClose();
  };

  return (
    <WorkspaceDialog title="Chèn bảng" onClose={onClose}>
      <form
        className="wm-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          insertTable();
        }}
      >
        <label>
          Số hàng
          <input
            autoFocus
            type="number"
            inputMode="numeric"
            min="1"
            max={TABLE_LIMITS.rows}
            value={rows}
            onChange={(event) => setRows(event.target.value)}
          />
        </label>
        <label>
          Số cột
          <input
            type="number"
            inputMode="numeric"
            min="1"
            max={TABLE_LIMITS.cols}
            value={cols}
            onChange={(event) => setCols(event.target.value)}
          />
        </label>
        <label className="sync-editor-checkbox">
          <input
            type="checkbox"
            checked={withHeaderRow}
            onChange={(event) => setWithHeaderRow(event.target.checked)}
          />
          Hàng đầu tiên là tiêu đề
        </label>
        {error && (
          <p role="alert" className="wm-error">
            {error}
          </p>
        )}
        <button className="wm-button wm-primary" disabled={disabled}>
          Chèn bảng
        </button>
      </form>
    </WorkspaceDialog>
  );
}
