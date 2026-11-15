import { useEffect, useMemo, useState } from 'react';
import { useEditorState } from '@tiptap/react';
import { createDocumentStatsSelector } from './editorUtils';

export default function EditorFooter({ editor, isEditable }) {
  const selector = useMemo(createDocumentStatsSelector, []);
  const statistics = useEditorState({ editor, selector });
  const [pageCount, setPageCount] = useState(1);

  useEffect(() => {
    let frame = 0;
    const updatePageCount = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const nextCount =
          editor.view.dom.querySelectorAll('.sync-editor-page-break').length +
          1;
        setPageCount((current) =>
          current === nextCount ? current : nextCount
        );
      });
    };

    editor.on('transaction', updatePageCount);
    updatePageCount();
    return () => {
      editor.off('transaction', updatePageCount);
      cancelAnimationFrame(frame);
    };
  }, [editor]);

  return (
    <footer className="sync-editor-footer">
      <span>{isEditable ? 'Chỉnh sửa' : 'Chỉ xem'}</span>
      <span>A4 · {pageCount} trang</span>
      <span>{statistics.words} từ</span>
      <span>{statistics.characters} ký tự</span>
    </footer>
  );
}
