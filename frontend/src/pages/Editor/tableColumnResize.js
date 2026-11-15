import { Plugin, PluginKey } from '@tiptap/pm/state';
import { TableMap, columnResizingPluginKey } from '@tiptap/pm/tables';

// Pure width maths for a drag on the border between `column` and the next
// one. The two neighbours trade width so the table keeps its total width, as
// in Word or Google Docs. The table's outer borders are not draggable.
export const resizeColumns = (widths, column, delta, minWidth) => {
  const next = [...widths];
  if (column < 0 || column >= widths.length - 1) return next;
  const shrinkLimit = Math.min(0, minWidth - widths[column]);
  const growLimit = Math.max(0, widths[column + 1] - minWidth);
  const change = Math.max(shrinkLimit, Math.min(growLimit, delta));
  next[column] += change;
  next[column + 1] -= change;
  return next;
};

const findTable = (view) => {
  const handle = columnResizingPluginKey.getState(view.state)?.activeHandle;
  if (handle == null || handle < 0) return null;
  const $cell = view.state.doc.resolve(handle);
  const cell = $cell.nodeAfter;
  const table = $cell.node(-1);
  if (!cell || table?.type.spec.tableRole !== 'table') return null;
  const start = $cell.start(-1);
  const map = TableMap.get(table);
  let dom = view.domAtPos(start).node;
  while (dom && dom.nodeName !== 'TABLE') dom = dom.parentNode;
  if (!dom) return null;
  return {
    table,
    start,
    map,
    dom,
    column: map.colCount($cell.pos - start) + cell.attrs.colspan - 1,
  };
};

// Rendered widths, so columns that never had an explicit width start from
// what the user currently sees.
const measureColumns = (view, { table, start, map }) => {
  const widths = new Array(map.width).fill(0);
  for (let column = 0; column < map.width; column += 1) {
    for (let row = 0; row < map.height; row += 1) {
      const position = map.map[row * map.width + column];
      const element = view.nodeDOM(start + position);
      if (!(element instanceof HTMLElement)) continue;
      const { colspan } = table.nodeAt(position).attrs;
      widths[column] = Math.floor(
        element.getBoundingClientRect().width / colspan
      );
      if (colspan === 1) break;
    }
  }
  return widths;
};

const previewColumns = (dom, widths) => {
  const columns = dom.querySelector('colgroup')?.children || [];
  widths.forEach((width, index) => {
    if (columns[index]) columns[index].style.width = `${width}px`;
  });
  dom.style.minWidth = '';
  dom.style.width = `${widths.reduce((sum, width) => sum + width, 0)}px`;
};

const commitColumns = (view, { table, start, map }, widths) => {
  const transaction = view.state.tr;
  const seen = new Set();
  map.map.forEach((position, index) => {
    if (seen.has(position)) return;
    seen.add(position);
    const { attrs } = table.nodeAt(position);
    const column = index % map.width;
    const colwidth = widths.slice(column, column + attrs.colspan);
    if (
      attrs.colwidth?.length !== colwidth.length ||
      colwidth.some((width, offset) => width !== attrs.colwidth[offset])
    )
      transaction.setNodeMarkup(start + position, null, { ...attrs, colwidth });
  });
  if (transaction.docChanged) view.dispatch(transaction);
};

// Adding or removing a column next to fixed-width columns would move the
// table's outer border. Dropping the widths lets the table fall back to an
// even layout that spans the page again.
export const clearColumnWidths = (transaction) => {
  const { $from } = transaction.selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const table = $from.node(depth);
    if (table.type.spec.tableRole !== 'table') continue;
    const start = $from.start(depth);
    table.descendants((node, position) => {
      const role = node.type.spec.tableRole;
      if (role === 'row') return true;
      if (node.attrs.colwidth)
        transaction.setNodeMarkup(start + position, null, {
          ...node.attrs,
          colwidth: null,
        });
      return false;
    });
    return;
  }
};

// Runs ahead of prosemirror-tables' columnResizing plugin: that plugin still
// finds and draws the resize handle, while this one owns the drag itself.
export const createColumnResizePlugin = ({ minWidth }) => {
  let dragging = false;
  return new Plugin({
    key: new PluginKey('syncDocColumnResize'),
    props: {
      handleDOMEvents: {
        // Keep the stock plugin from moving or clearing the handle mid-drag.
        mousemove: () => dragging,
        mouseleave: () => dragging,
        mousedown(view, event) {
          if (!view.editable || event.button !== 0) return false;
          const target = findTable(view);
          if (!target || target.column >= target.map.width - 1) return false;
          const initial = measureColumns(view, target);
          if (initial.some((width) => !width)) return false;
          event.preventDefault();
          dragging = true;
          const startX = event.clientX;
          let widths = initial;
          const ownerWindow = view.dom.ownerDocument.defaultView || window;
          const move = (moveEvent) => {
            if (!moveEvent.buttons) return finish();
            widths = resizeColumns(
              initial,
              target.column,
              moveEvent.clientX - startX,
              minWidth
            );
            previewColumns(target.dom, widths);
          };
          const finish = () => {
            ownerWindow.removeEventListener('mousemove', move);
            ownerWindow.removeEventListener('mouseup', finish);
            dragging = false;
            if (view.isDestroyed) return;
            // The table may have been changed by a collaborator mid-drag.
            const current = findTable(view);
            if (
              view.editable &&
              current?.dom === target.dom &&
              current.map.width === widths.length
            )
              commitColumns(view, current, widths);
            else if (target.dom.isConnected)
              previewColumns(target.dom, initial);
          };
          ownerWindow.addEventListener('mousemove', move);
          ownerWindow.addEventListener('mouseup', finish);
          return true;
        },
      },
    },
  });
};
