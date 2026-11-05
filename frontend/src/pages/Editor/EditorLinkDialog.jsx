import { useEffect, useRef, useState } from 'react';
import WorkspaceDialog from '../../components/workspace/WorkspaceDialog';
import { normalizeLink } from './editorUtils';

export default function EditorLinkDialog({ editor, disabled, onClose }) {
  const [href, setHref] = useState(
    () => editor.getAttributes('link').href || ''
  );
  const [error, setError] = useState('');
  const bookmark = useRef(editor.state.selection.getBookmark());

  useEffect(() => {
    const mapSelection = ({ transaction }) => {
      bookmark.current = bookmark.current.map(transaction.mapping);
    };
    editor.on('transaction', mapSelection);
    return () => editor.off('transaction', mapSelection);
  }, [editor]);

  const applyLink = (remove = false) => {
    if (disabled || !editor.isEditable) {
      setError('Chưa thể chỉnh sửa. Vui lòng chờ kết nối được khôi phục.');
      return;
    }
    const url = remove ? null : normalizeLink(href);
    if (!remove && !url) {
      setError('Nhập liên kết http, https hoặc mailto hợp lệ.');
      return;
    }
    const { from, to } = bookmark.current.resolve(editor.state.doc);
    const chain = editor
      .chain()
      .focus()
      .setTextSelection({ from, to })
      .extendMarkRange('link');
    if (remove) chain.unsetLink().run();
    else chain.setLink({ href: url }).run();
    onClose();
  };

  return (
    <WorkspaceDialog title="Chèn liên kết" onClose={onClose}>
      <form
        className="wm-form"
        onSubmit={(event) => {
          event.preventDefault();
          applyLink();
        }}
      >
        <label>
          Đường dẫn
          <input
            autoFocus
            value={href}
            onChange={(event) => setHref(event.target.value)}
            placeholder="https://example.com"
            required
          />
        </label>
        <p>
          Bôi chọn chữ để gắn liên kết. Khi chỉnh sửa, Ctrl + nhấp để mở liên
          kết.
        </p>
        {error && (
          <p role="alert" className="wm-error">
            {error}
          </p>
        )}
        <button
          className="wm-button wm-primary"
          disabled={disabled || !href.trim()}
        >
          Lưu liên kết
        </button>
        <button
          className="wm-button"
          type="button"
          disabled={disabled}
          onClick={() => applyLink(true)}
        >
          Bỏ liên kết
        </button>
      </form>
    </WorkspaceDialog>
  );
}
