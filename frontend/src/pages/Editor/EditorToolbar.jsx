import { useEffect, useState } from 'react';
import { useEditorState } from '@tiptap/react';
import { yUndoPluginKey } from 'y-prosemirror';
import EditorLinkDialog from './EditorLinkDialog';
import ToolbarIcon from './ToolbarIcon';

const shortcuts = {
  'Hoàn tác': 'Ctrl/⌘ + Z',
  'Làm lại': 'Ctrl/⌘ + Shift + Z',
  'In đậm': 'Ctrl/⌘ + B',
  'In nghiêng': 'Ctrl/⌘ + I',
  'Gạch chân': 'Ctrl/⌘ + U',
  'Danh sách dấu đầu dòng': 'Ctrl/⌘ + Shift + 8',
  'Danh sách đánh số': 'Ctrl/⌘ + Shift + 7',
  'Liên kết': 'Ctrl/⌘ + K',
  'Căn trái': 'Ctrl/⌘ + Shift + L',
  'Căn giữa': 'Ctrl/⌘ + Shift + E',
  'Căn phải': 'Ctrl/⌘ + Shift + R',
  'Căn đều': 'Ctrl/⌘ + Shift + J',
};

const formatButtons = [
  { label: 'In đậm', command: 'toggleBold', mark: 'bold' },
  { label: 'In nghiêng', command: 'toggleItalic', mark: 'italic' },
  { label: 'Gạch chân', command: 'toggleUnderline', mark: 'underline' },
];
const listButtons = [
  {
    label: 'Danh sách dấu đầu dòng',
    command: 'toggleBulletList',
    mark: 'bulletList',
  },
  {
    label: 'Danh sách đánh số',
    command: 'toggleOrderedList',
    mark: 'orderedList',
  },
];
const alignmentButtons = [
  { label: 'Căn trái', alignment: 'left' },
  { label: 'Căn giữa', alignment: 'center' },
  { label: 'Căn phải', alignment: 'right' },
  { label: 'Căn đều', alignment: 'justify' },
];

const selectToolbarState = ({ editor }) => {
  const heading = [1, 2, 3].find((level) =>
    editor.isActive('heading', { level })
  );
  const activeMarks = Object.fromEntries(
    [...formatButtons, ...listButtons].map(({ mark }) => [
      mark,
      editor.isActive(mark),
    ])
  );
  const alignment =
    alignmentButtons.find(({ alignment }) =>
      editor.isActive({ textAlign: alignment })
    )?.alignment ||
    (!editor.getAttributes('paragraph').textAlign &&
    !editor.getAttributes('heading').textAlign
      ? 'left'
      : null);
  return {
    ...activeMarks,
    link: editor.isActive('link'),
    block: editor.isActive('blockquote')
      ? 'quote'
      : heading
        ? `h${heading}`
        : 'p',
    alignment,
  };
};

export default function EditorToolbar({ editor, disabled }) {
  const [linkOpen, setLinkOpen] = useState(false);
  const state = useEditorState({ editor, selector: selectToolbarState });
  const [history, setHistory] = useState({ canUndo: false, canRedo: false });
  useEffect(() => {
    const openLink = () => setLinkOpen(true);
    editor.view.dom.addEventListener('syncdoc:open-link', openLink);
    return () =>
      editor.view.dom.removeEventListener('syncdoc:open-link', openLink);
  }, [editor]);
  useEffect(() => {
    const manager = yUndoPluginKey.getState(editor.state)?.undoManager;
    if (!manager) return;
    // Yjs finishes updating these stacks after ProseMirror's transaction event.
    const updateHistory = () =>
      setHistory((previous) => {
        const next = {
          canUndo: manager.undoStack.length > 0,
          canRedo: manager.redoStack.length > 0,
        };
        return previous.canUndo === next.canUndo &&
          previous.canRedo === next.canRedo
          ? previous
          : next;
      });
    const events = [
      'stack-item-added',
      'stack-item-popped',
      'stack-cleared',
      'stack-item-updated',
    ];
    events.forEach((event) => manager.on(event, updateHistory));
    updateHistory();
    return () => events.forEach((event) => manager.off(event, updateHistory));
  }, [editor]);
  const run = (command) => () => {
    if (!disabled && editor.isEditable) command(editor.chain().focus()).run();
  };
  const button = (label, action, active, unavailable = false) => (
    <button
      key={label}
      type="button"
      aria-pressed={active}
      aria-label={label}
      title={shortcuts[label] ? `${label} (${shortcuts[label]})` : label}
      className={active ? 'is-active' : ''}
      disabled={disabled || unavailable}
      onMouseDown={(event) => event.preventDefault()}
      onClick={action}
    >
      <ToolbarIcon label={label} />
    </button>
  );
  const setBlock = (value) => {
    if (disabled || !editor.isEditable) return;
    const chain = editor.chain().focus();
    if (value === 'quote') {
      if (!editor.isActive('blockquote')) chain.toggleBlockquote().run();
      return;
    }
    if (editor.isActive('blockquote')) chain.toggleBlockquote();
    if (value === 'p') chain.setParagraph().run();
    else chain.setHeading({ level: Number(value.slice(1)) }).run();
  };
  const closeLink = () => {
    setLinkOpen(false);
    editor.commands.focus();
  };
  return (
    <>
      <div
        className="sync-editor-toolbar"
        role="toolbar"
        aria-label="Định dạng tài liệu"
      >
        <div className="sync-editor-toolgroup">
          {button(
            'Hoàn tác',
            run((chain) => chain.undo()),
            undefined,
            !history.canUndo
          )}
          {button(
            'Làm lại',
            run((chain) => chain.redo()),
            undefined,
            !history.canRedo
          )}
        </div>
        <div className="sync-editor-toolgroup">
          <select
            aria-label="Kiểu đoạn văn"
            value={state.block}
            disabled={disabled}
            onChange={(event) => setBlock(event.target.value)}
          >
            <option value="p">Văn bản thường</option>
            <option value="h1">Tiêu đề 1</option>
            <option value="h2">Tiêu đề 2</option>
            <option value="h3">Tiêu đề 3</option>
            <option value="quote">Trích dẫn</option>
          </select>
        </div>
        <div className="sync-editor-toolgroup">
          {formatButtons.map(({ label, command, mark }) =>
            button(
              label,
              run((chain) => chain[command]()),
              state[mark]
            )
          )}
          {button(
            'Bỏ định dạng',
            run((chain) => chain.unsetAllMarks().clearNodes())
          )}
        </div>
        <div className="sync-editor-toolgroup">
          {listButtons.map(({ label, command, mark }) =>
            button(
              label,
              run((chain) => chain[command]()),
              state[mark]
            )
          )}
          {button('Liên kết', () => setLinkOpen(true), state.link)}
        </div>
        <div className="sync-editor-toolgroup">
          {alignmentButtons.map(({ label, alignment }) =>
            button(
              label,
              run((chain) => chain.setTextAlign(alignment)),
              state.alignment === alignment
            )
          )}
        </div>
      </div>
      {linkOpen && (
        <EditorLinkDialog
          editor={editor}
          disabled={disabled}
          onClose={closeLink}
        />
      )}
    </>
  );
}
