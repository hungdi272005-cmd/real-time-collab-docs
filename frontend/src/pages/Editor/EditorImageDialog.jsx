import { useEffect, useRef, useState } from 'react';
import WorkspaceDialog from '../../components/workspace/WorkspaceDialog';

const MAX_IMAGE_SIZE = 2 * 1024 * 1024;
const allowedTypes = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];

const readImageFile = (file) =>
  new Promise((resolve, reject) => {
    if (!allowedTypes.includes(file.type)) {
      reject(new Error('Chỉ hỗ trợ ảnh PNG, JPEG, GIF hoặc WebP.'));
      return;
    }
    if (file.size > MAX_IMAGE_SIZE) {
      reject(new Error('Ảnh tải lên tối đa 2 MB để đồng bộ ổn định.'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Không đọc được tệp ảnh.'));
    reader.readAsDataURL(file);
  });

export default function EditorImageDialog({ editor, disabled, onClose }) {
  const selectedImage = editor.isActive('image');
  const [src, setSrc] = useState(() => editor.getAttributes('image').src || '');
  const [alt, setAlt] = useState(() => editor.getAttributes('image').alt || '');
  const [error, setError] = useState('');
  const bookmark = useRef(editor.state.selection.getBookmark());

  useEffect(() => {
    const mapSelection = ({ transaction }) => {
      bookmark.current = bookmark.current.map(transaction.mapping);
    };
    editor.on('transaction', mapSelection);
    return () => editor.off('transaction', mapSelection);
  }, [editor]);

  const chooseFile = async (file) => {
    if (!file) return;
    try {
      setSrc(await readImageFile(file));
      setError('');
    } catch (fileError) {
      setError(fileError.message);
    }
  };

  const saveImage = (event) => {
    event.preventDefault();
    if (disabled || !editor.isEditable) {
      setError('Chưa thể chỉnh sửa. Hãy chờ kết nối được khôi phục.');
      return;
    }
    const { from, to } = bookmark.current.resolve(editor.state.doc);
    const validSelection = selectedImage && editor.isActive('image');
    const chain = editor.chain().focus();
    const success = validSelection
      ? chain.setNodeSelection(from).updateImage({ src, alt }).run()
      : chain
          .setTextSelection({ from, to })
          .setImage({ src, alt, width: 100 })
          .run();
    if (!success) {
      setError('Nhập URL ảnh http/https hợp lệ hoặc chọn tệp ảnh hỗ trợ.');
      return;
    }
    onClose();
  };

  return (
    <WorkspaceDialog
      title={selectedImage ? 'Quản lý ảnh' : 'Chèn ảnh'}
      onClose={onClose}
    >
      <form className="wm-form" onSubmit={saveImage}>
        <label>
          URL ảnh
          <input
            autoFocus
            type="url"
            value={src.startsWith('data:') ? '' : src}
            onChange={(event) => setSrc(event.target.value)}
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
        <p>
          Ảnh từ máy được nhúng vào tài liệu để cộng tác viên khác cũng xem
          được. Hãy dùng ảnh có quyền chia sẻ.
        </p>
        {error && (
          <p role="alert" className="wm-error">
            {error}
          </p>
        )}
        <button
          className="wm-button wm-primary"
          disabled={disabled || !src.trim()}
        >
          {selectedImage ? 'Cập nhật ảnh' : 'Chèn ảnh'}
        </button>
      </form>
    </WorkspaceDialog>
  );
}
