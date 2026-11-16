import { useEffect, useState } from 'react';
import { useEditorState } from '@tiptap/react';
import { yUndoPluginKey } from 'y-prosemirror';
import EditorLinkDialog from './EditorLinkDialog';
import EditorTableDialog from './EditorTableDialog';
import ToolbarIcon from './ToolbarIcon';
import { exportDocument } from './documentExport';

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
const tableActionGroups = [
  {
    label: 'Hàng',
    actions: [
      { label: 'Thêm hàng phía trên', command: 'addRowBefore' },
      { label: 'Thêm hàng phía dưới', command: 'addRowAfter' },
      { label: 'Xóa hàng', command: 'deleteRow' },
    ],
  },
  {
    label: 'Cột',
    actions: [
      { label: 'Thêm cột bên trái', command: 'addColumnBefore' },
      { label: 'Thêm cột bên phải', command: 'addColumnAfter' },
      { label: 'Xóa cột', command: 'deleteColumn' },
    ],
  },
  {
    label: 'Ô',
    actions: [
      { label: 'Gộp các ô đang chọn', command: 'mergeCells' },
      { label: 'Tách ô', command: 'splitCell' },
    ],
  },
  {
    label: 'Bảng',
    actions: [
      { label: 'Bật/tắt hàng tiêu đề', command: 'toggleHeaderRow' },
      { label: 'Xóa bảng', command: 'deleteTable' },
    ],
  },
];
const tableCommands = tableActionGroups.flatMap(({ actions }) =>
  actions.map(({ command }) => command)
);

const selectToolbarState = ({ editor }) => {
  const inTable = editor.isActive('table');
  const can = inTable ? editor.can() : null;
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
    inTable,
    tableActions: tableCommands.filter((command) => can?.[command]()),
    block: editor.isActive('blockquote')
      ? 'quote'
      : heading
        ? `h${heading}`
        : 'p',
    alignment,
    textColor: editor.getAttributes('textColor').color || '#1e293b',
    highlightColor: editor.getAttributes('textHighlight').color || '#fff2a8',
    fontSize: Number.parseInt(
      editor.getAttributes('fontSize').size || '15px',
      10
    ),
    fontFamily: editor.getAttributes('fontFamily').family || 'Arial',
  };
};

export default function EditorToolbar({ editor, disabled, documentTitle }) {
  const [linkOpen, setLinkOpen] = useState(false);
  const [exportFormat, setExportFormat] = useState('pdf');
  const [tableOpen, setTableOpen] = useState(false);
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
  const closeTable = () => {
    setTableOpen(false);
    editor.commands.focus();
  };
  const runTableAction = (command) => {
    if (disabled || !editor.isEditable || !tableCommands.includes(command))
      return;
    editor.chain().focus()[command]().run();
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
        <div className="sync-editor-toolgroup" aria-label="Phông và cỡ chữ">
          <select
            aria-label="Phông chữ"
            value={state.fontFamily}
            disabled={disabled}
            onChange={(event) =>
              editor.chain().focus().setFontFamily(event.target.value).run()
            }
          >
            <option value="Arial">Arial</option>
            <option value="Georgia">Georgia</option>
            <option value="Times New Roman">Times New Roman</option>
            <option value="Verdana">Verdana</option>
            <option value="Courier New">Courier New</option>
          </select>
          <select
            aria-label="Cỡ chữ"
            value={state.fontSize}
            disabled={disabled}
            onChange={(event) =>
              editor.chain().focus().setFontSize(event.target.value).run()
            }
          >
            {[10, 12, 14, 15, 16, 18, 24, 32, 48].map((size) => (
              <option key={size} value={size}>
                {size} px
              </option>
            ))}
          </select>
          <label className="sync-editor-color-control" title="Màu chữ">
            <span aria-hidden="true">A</span>
            <input
              aria-label="Màu chữ"
              type="color"
              value={state.textColor}
              disabled={disabled}
              onChange={(event) =>
                editor.chain().focus().setTextColor(event.target.value).run()
              }
            />
          </label>
          <label
            className="sync-editor-color-control is-highlight"
            title="Màu tô sáng"
          >
            <span aria-hidden="true">▰</span>
            <input
              aria-label="Màu tô sáng"
              type="color"
              value={state.highlightColor}
              disabled={disabled}
              onChange={(event) =>
                editor
                  .chain()
                  .focus()
                  .setTextHighlight(event.target.value)
                  .run()
              }
            />
          </label>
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
        <div className="sync-editor-toolgroup sync-editor-export-group">
          <select
            aria-label="Định dạng xuất tài liệu"
            value={exportFormat}
            onChange={(event) => setExportFormat(event.target.value)}
          >
            <option value="pdf">PDF</option>
            <option value="md">Markdown</option>
            <option value="txt">TXT</option>
          </select>
          <button
            type="button"
            className="sync-editor-export-button"
            onClick={() => exportDocument(editor, documentTitle, exportFormat)}
          >
            Xuất {exportFormat.toUpperCase()}
          </button>
        </div>
        <div className="sync-editor-toolgroup">
          {/* A table inside a table cell cannot be resized or paginated sanely. */}
          {button(
            'Chèn bảng',
            () => setTableOpen(true),
            undefined,
            state.inTable
          )}
          <select
            aria-label="Thao tác bảng"
            title={
              state.inTable
                ? 'Thao tác bảng'
                : 'Đặt con trỏ vào bảng để dùng các thao tác bảng'
            }
            value=""
            disabled={disabled || !state.inTable}
            onChange={(event) => runTableAction(event.target.value)}
          >
            <option value="">Thao tác bảng</option>
            {tableActionGroups.map(({ label, actions }) => (
              <optgroup key={label} label={label}>
                {actions.map(({ label: actionLabel, command }) => (
                  <option
                    key={command}
                    value={command}
                    disabled={!state.tableActions.includes(command)}
                  >
                    {actionLabel}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
      </div>
      {tableOpen && (
        <EditorTableDialog
          editor={editor}
          disabled={disabled}
          onClose={closeTable}
        />
      )}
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
