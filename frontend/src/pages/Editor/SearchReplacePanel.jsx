import { useCallback, useEffect, useState } from 'react';
import { TextSelection } from '@tiptap/pm/state';
import { findTextMatches } from './searchUtils';

export default function SearchReplacePanel({
  editor,
  disabled,
  searchInputRef,
  replacementInputRef,
  onClose,
}) {
  const [query, setQuery] = useState('');
  const [replacement, setReplacement] = useState('');
  const [matches, setMatches] = useState([]);
  const [activeIndex, setActiveIndex] = useState(-1);

  const refresh = useCallback(() => {
    const next = findTextMatches(editor.state.doc, query);
    setMatches(next);
    setActiveIndex((index) =>
      next.length ? Math.min(Math.max(index, 0), next.length - 1) : -1
    );
  }, [editor, query]);

  useEffect(() => {
    refresh();
    const refreshOnEdit = ({ transaction }) => {
      if (transaction.docChanged) refresh();
    };
    editor.on('transaction', refreshOnEdit);
    return () => editor.off('transaction', refreshOnEdit);
  }, [editor, refresh]);

  useEffect(() => {
    editor.commands.setSearchHighlights({ query, activeIndex });
  }, [editor, query, activeIndex]);

  useEffect(
    () => () =>
      editor.commands.setSearchHighlights({ query: '', activeIndex: -1 }),
    [editor]
  );

  const selectMatch = useCallback(
    (index) => {
      if (!matches.length) return;
      const nextIndex = (index + matches.length) % matches.length;
      const match = matches[nextIndex];
      editor.view.dispatch(
        editor.state.tr
          .setSelection(
            TextSelection.create(editor.state.doc, match.from, match.to)
          )
          .scrollIntoView()
      );
      setActiveIndex(nextIndex);
    },
    [editor, matches]
  );

  useEffect(() => {
    const handleShortcut = (event) => {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.target?.closest?.('[role="dialog"], dialog')
      )
        return;
      if (event.key === 'F3') {
        event.preventDefault();
        selectMatch(activeIndex + (event.shiftKey ? -1 : 1));
      } else if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, [activeIndex, onClose, selectMatch]);

  const replaceCurrent = () => {
    if (disabled || activeIndex < 0 || !matches[activeIndex]) return;
    const { from, to } = matches[activeIndex];
    editor.view.dispatch(editor.state.tr.insertText(replacement, from, to));
    setActiveIndex(Math.min(activeIndex, Math.max(matches.length - 2, 0)));
  };

  const replaceAll = () => {
    if (disabled || !matches.length) return;
    const transaction = editor.state.tr;
    [...matches]
      .reverse()
      .forEach(({ from, to }) => transaction.insertText(replacement, from, to));
    editor.view.dispatch(transaction);
    setActiveIndex(-1);
  };

  const handleSearchKeyDown = (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      selectMatch(activeIndex + (event.shiftKey ? -1 : 1));
    }
  };

  return (
    <section
      id="sync-editor-search-panel"
      className="sync-editor-search-panel"
      aria-label={disabled ? 'Tìm kiếm' : 'Tìm kiếm và thay thế'}
    >
      <div className="sync-editor-search-fields">
        <label>
          Tìm
          <input
            ref={searchInputRef}
            type="search"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={handleSearchKeyDown}
            placeholder="Tìm trong tài liệu"
          />
        </label>
        {!disabled && (
          <label>
            Thay bằng
            <input
              ref={replacementInputRef}
              value={replacement}
              onChange={(event) => setReplacement(event.target.value)}
              onKeyDown={handleSearchKeyDown}
              placeholder="Văn bản thay thế"
            />
          </label>
        )}
        <span className="sync-editor-search-count" role="status">
          {matches.length
            ? `${activeIndex + 1} / ${matches.length}`
            : query.trim()
              ? 'Không có kết quả'
              : 'Nhập nội dung cần tìm'}
        </span>
      </div>
      <div className="sync-editor-search-actions">
        <button
          type="button"
          disabled={!matches.length}
          title="Kết quả trước (Shift + F3)"
          onClick={() => selectMatch(activeIndex - 1)}
        >
          Trước
        </button>
        <button
          type="button"
          disabled={!matches.length}
          title="Kết quả tiếp theo (F3)"
          onClick={() => selectMatch(activeIndex + 1)}
        >
          Tiếp
        </button>
        {!disabled && (
          <>
            <button
              type="button"
              disabled={activeIndex < 0}
              onClick={replaceCurrent}
            >
              Thay thế
            </button>
            <button
              type="button"
              disabled={!matches.length}
              onClick={replaceAll}
            >
              Thay tất cả
            </button>
          </>
        )}
        <button type="button" aria-label="Đóng tìm kiếm" onClick={onClose}>
          Đóng
        </button>
      </div>
    </section>
  );
}
