import { useMemo } from 'react';
import { useEditorState } from '@tiptap/react';
import { createDocumentStatsSelector } from './editorUtils';

export default function EditorFooter({ editor, isEditable }) {
  const selector = useMemo(createDocumentStatsSelector, []);
  const statistics = useEditorState({ editor, selector });
  return (
    <footer className="sync-editor-footer">
      <span>{isEditable ? 'Chế độ chỉnh sửa' : 'Chế độ chỉ xem'}</span>
      <span>{statistics.words} từ</span>
      <span>{statistics.characters} ký tự</span>
    </footer>
  );
}
