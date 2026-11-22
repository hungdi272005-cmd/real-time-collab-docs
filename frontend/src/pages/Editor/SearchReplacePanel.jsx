import { useCallback, useEffect, useState } from 'react';
import { TextSelection } from '@tiptap/pm/state';

const findTextMatches = (doc, query) => {
  const term = query.trim().toLocaleLowerCase();
  if (!term) return [];
  const matches = [];

  doc.descendants((block, blockPosition) => {
    if (!block.isTextblock) return;
    let text = '';
    const positions = [];
    block.descendants((child, childPosition) => {
      const absolutePosition = blockPosition + 1 + childPosition;
      if (child.isText) {
        text += child.text;
        for (let index = 0; index < child.text.length; index += 1)
          positions.push(absolutePosition + index);
      } else if (child.isInline) {
        text += '\n';
        positions.push(absolutePosition);
      }
    });

    const searchable = text.toLocaleLowerCase();
    let cursor = 0;
    while (cursor <= searchable.length - term.length) {
      const index = searchable.indexOf(term, cursor);
      if (index < 0) break;
      matches.push({
        from: positions[index],
        to: positions[index + term.length - 1] + 1,
      });
      cursor = index + term.length;
    }
  });
  return matches;
};

export default function SearchReplacePanel({ editor, disabled, onClose }) {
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
    editor.on('transaction', refresh);
    return () => editor.off('transaction', refresh);
  }, [editor, refresh]);

  const selectMatch = (index) => {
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
  };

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
    } else if (event.key === 'Escape') onClose();
  };

  return (
    <section
      className="sync-editor-search-panel"
      aria-label="Tìm kiếm và thay thế"
    >
      <div className="sync-editor-search-fields">
        <label>
          Tìm
          <input
            autoFocus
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
        <label>
          Thay bằng
          <input
            value={replacement}
            onChange={(event) => setReplacement(event.target.value)}
            onKeyDown={handleSearchKeyDown}
            placeholder="Văn bản thay thế"
          />
        </label>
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
          onClick={() => selectMatch(activeIndex - 1)}
        >
          Trước
        </button>
        <button
          type="button"
          disabled={!matches.length}
          onClick={() => selectMatch(activeIndex + 1)}
        >
          Tiếp
        </button>
        <button
          type="button"
          disabled={disabled || activeIndex < 0}
          onClick={replaceCurrent}
        >
          Thay thế
        </button>
        <button
          type="button"
          disabled={disabled || !matches.length}
          onClick={replaceAll}
        >
          Thay tất cả
        </button>
        <button type="button" aria-label="Đóng tìm kiếm" onClick={onClose}>
          Đóng
        </button>
      </div>
    </section>
  );
}
