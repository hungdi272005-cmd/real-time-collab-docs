import { useEffect, useRef, useState } from 'react';
import WorkspaceDialog from '../../components/workspace/WorkspaceDialog';
import { uploadDocumentImage } from '../../api/documentImageApi';
import { parseImageReference, validateImageFile } from './documentImageSource';

export default function EditorImageDialog({
  editor,
  disabled,
  onClose,
  workspaceId,
  documentId,
}) {
  const selectedImage = editor.isActive('image');
  const [src, setSrc] = useState(() => editor.getAttributes('image').src || '');
  const [alt, setAlt] = useState(() => editor.getAttributes('image').alt || '');
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const bookmark = useRef(editor.state.selection.getBookmark());

  useEffect(() => {
    const mapSelection = ({ transaction }) => {
      bookmark.current = bookmark.current.map(transaction.mapping);
    };
    editor.on('transaction', mapSelection);
    return () => editor.off('transaction', mapSelection);
  }, [editor]);

  const chooseFile = (file) => {
    if (!file) return;
    try {
      validateImageFile(file);
      setFile(file);
      setError('');
    } catch (fileError) {
      setFile(null);
      setError(fileError.message);
    }
  };

  const saveImage = async (event) => {
    event.preventDefault();
    if (busy || disabled || !editor.isEditable) {
      setError('Chưa thể chỉnh sửa. Hãy chờ kết nối được khôi phục.');
      return;
    }
    setBusy(true);
    try {
      const nextSrc = file
        ? await uploadDocumentImage(workspaceId, documentId, file)
        : src.trim();
      if (disabled || !editor.isEditable)
        throw new Error('Kết nối đã ngắt. Hãy kết nối lại rồi thử thêm ảnh.');
      const { from, to } = bookmark.current.resolve(editor.state.doc);
      const validSelection = selectedImage && editor.isActive('image');
      const chain = editor.chain().focus();
      const success = validSelection
        ? chain.setNodeSelection(from).updateImage({ src: nextSrc, alt }).run()
        : chain
            .setTextSelection({ from, to })
            .setImage({ src: nextSrc, alt, width: 100 })
            .run();
      if (!success)
        throw new Error(
          'Nhập URL ảnh http/https hợp lệ hoặc chọn tệp ảnh hỗ trợ.'
        );
      onClose();
    } catch (saveError) {
      setError(
        saveError.response?.data?.message ||
          saveError.message ||
          'Không tải được ảnh.'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <WorkspaceDialog
      title={selectedImage ? 'Quản lý ảnh' : 'Chèn ảnh'}
      busy={busy}
      onClose={onClose}
    >
      <form className="wm-form" onSubmit={saveImage}>
        <label>
          URL ảnh
          <input
            autoFocus
            type="url"
            value={
              src.startsWith('data:') || parseImageReference(src) ? '' : src
            }
            onChange={(event) => {
              setSrc(event.target.value);
              setFile(null);
              setError('');
            }}
            placeholder="https://example.com/image.png"
          />
        </label>
        <label>
          Hoặc chọn ảnh từ máy (tối đa 2 MB)
          <input
            type="file"
            accept="image/png,image/jpeg,image/gif,image/webp"
            onChange={(event) => chooseFile(event.target.files?.[0])}
          />
        </label>
        <label>
          Mô tả ảnh (alt)
          <input
            value={alt}
            onChange={(event) => setAlt(event.target.value)}
            placeholder="Mô tả ngắn cho khả năng truy cập"
          />
        </label>
        {file && <p>Ảnh đã chọn: {file.name}</p>}
        <p>
          Ảnh tải lên được lưu cùng tài liệu và chỉ thành viên có quyền mới xem
          được.
        </p>
        {error && (
          <p role="alert" className="wm-error">
            {error}
          </p>
        )}
        <button
          className="wm-button wm-primary"
          disabled={disabled || busy || (!file && !src.trim())}
        >
          {busy ? 'Đang tải ảnh…' : selectedImage ? 'Cập nhật ảnh' : 'Chèn ảnh'}
        </button>
      </form>
    </WorkspaceDialog>
  );
}
