import { Extension } from '@tiptap/react';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

const paginationKey = new PluginKey('syncDocPagination');

const readPixels = (value) => Number.parseFloat(value) || 0;

const uniqueSorted = (positions) =>
  [...new Set(positions.filter((position) => Number.isFinite(position)))].sort(
    (a, b) => a - b
  );

const tableColumnCount = (doc, position) => {
  const resolved = doc.resolve(position);
  for (let depth = resolved.depth; depth >= 0; depth -= 1) {
    const table = resolved.node(depth);
    if (table.type.name !== 'table') continue;
    let columns = 0;
    table.firstChild?.forEach((cell) => {
      columns += cell.attrs.colspan || 1;
    });
    return columns;
  }
  return 0;
};

const createPageBreak = (kind, columns) => {
  const element = document.createElement(columns ? 'tr' : 'span');
  element.className = `sync-editor-page-break${columns ? ' is-table-row' : ''}`;
  if (columns) {
    const cell = document.createElement('td');
    cell.colSpan = columns;
    element.append(cell);
  }
  element.setAttribute('aria-hidden', 'true');
  element.dataset.kind = kind;
  element.contentEditable = 'false';
  return element;
};

const createDecorations = (doc, automaticPositions, manualPositions) => {
  const automatic = new Set(automaticPositions);
  return DecorationSet.create(
    doc,
    uniqueSorted([...automaticPositions, ...manualPositions]).map(
      (position) => {
        const kind = automatic.has(position) ? 'automatic' : 'manual';
        const columns =
          doc.nodeAt(position)?.type.name === 'tableRow'
            ? tableColumnCount(doc, position)
            : 0;
        return Decoration.widget(
          position,
          () => createPageBreak(kind, columns),
          {
            key: `${kind}-page-break-${position}`,
            side: -1,
            ignoreSelection: true,
          }
        );
      }
    )
  );
};

const mapPositions = (positions, transaction) =>
  uniqueSorted(
    positions
      .map((position) => transaction.mapping.map(position))
      .filter(
        (position) => position > 0 && position < transaction.doc.content.size
      )
  );

const collectTextLines = (element) => {
  if (typeof document === 'undefined' || !document.createTreeWalker) return [];
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const lines = [];
  let textNode = walker.nextNode();
  while (textNode) {
    for (let offset = 0; offset < textNode.nodeValue.length; offset += 1) {
      const range = document.createRange();
      range.setStart(textNode, offset);
      range.setEnd(textNode, offset + 1);
      const rect = range.getBoundingClientRect();
      range.detach?.();
      if (!rect.height) continue;
      const previous = lines[lines.length - 1];
      if (!previous || Math.abs(previous.top - rect.top) > 1) {
        lines.push({
          top: rect.top,
          bottom: rect.bottom,
          textNode,
          offset,
        });
      } else {
        previous.bottom = Math.max(previous.bottom, rect.bottom);
      }
    }
    textNode = walker.nextNode();
  }
  return lines;
};

const createPaginationPlugin = () =>
  new Plugin({
    key: paginationKey,
    state: {
      init: () => ({
        automaticPositions: [],
        manualPositions: [],
        decorations: DecorationSet.empty,
      }),
      apply(transaction, previous) {
        const meta = transaction.getMeta(paginationKey) || {};
        const automaticPositions = meta.automaticPositions
          ? uniqueSorted(meta.automaticPositions)
          : mapPositions(previous.automaticPositions, transaction);
        const manualPositions = meta.manualPositions
          ? uniqueSorted(meta.manualPositions)
          : mapPositions(previous.manualPositions, transaction);
        return {
          automaticPositions,
          manualPositions,
          decorations: createDecorations(
            transaction.doc,
            automaticPositions,
            manualPositions
          ),
        };
      },
    },
    props: {
      decorations: (state) => paginationKey.getState(state).decorations,
    },
    view(editorView) {
      let scheduledFrame = 0;
      const editor = editorView.dom;

      const measurePages = () => {
        if (scheduledFrame) cancelAnimationFrame(scheduledFrame);
        scheduledFrame = requestAnimationFrame(() => {
          scheduledFrame = 0;
          const style = getComputedStyle(editor);
          const zoom = readPixels(style.zoom) || 1;
          const measureHeight = (element) =>
            element.getBoundingClientRect().height / zoom;
          const pageHeight = readPixels(
            style.getPropertyValue('--editor-page-height')
          );
          const topPadding = readPixels(style.paddingTop);
          const bottomPadding = readPixels(style.paddingBottom);
          const pageGap = readPixels(
            style.getPropertyValue('--editor-page-gap')
          );
          const contentHeight = pageHeight - topPadding - bottomPadding;
          if (!contentHeight) return;

          // Decorations occupy space in the editor. Measure the document as if
          // those visual-only spacers were absent, so they cannot cause more
          // automatic breaks on the next pass.
          const visibleBreaks = [
            ...editor.querySelectorAll('.sync-editor-page-break'),
          ];
          visibleBreaks.forEach((element) => {
            element.style.display = 'none';
          });

          const current = paginationKey.getState(editorView.state);
          const manualPositions = current.manualPositions;
          try {
            const blocks = [];
            editorView.state.doc.forEach((node, position) => {
              const element = editorView.nodeDOM(position);
              if (element instanceof HTMLElement) {
                blocks.push({ node, position, element });
              }
            });

            let pageUsed = 0;
            let manualIndex = 0;
            const automaticPositions = [];
            const applyManualBreaks = (position) => {
              while (
                manualIndex < manualPositions.length &&
                manualPositions[manualIndex] <= position
              ) {
                pageUsed = 0;
                manualIndex += 1;
              }
            };
            const addBreakBefore = (position) => {
              if (position > 0 && !manualPositions.includes(position)) {
                automaticPositions.push(position);
              }
              pageUsed = 0;
            };

            const measureTextBlock = ({ node, position, element }) => {
              const lines = collectTextLines(element);
              if (!lines.length) {
                const height = measureHeight(element);
                if (pageUsed > 0 && pageUsed + height > contentHeight) {
                  addBreakBefore(position);
                }
                pageUsed += height;
                return;
              }
              const elementTop = element.getBoundingClientRect().top;
              let segmentTop = elementTop;
              for (const line of lines) {
                const linePosition = editorView.posAtDOM(
                  line.textNode,
                  line.offset
                );
                const nextManual = manualPositions[manualIndex];
                if (nextManual !== undefined && nextManual <= linePosition) {
                  applyManualBreaks(linePosition);
                  segmentTop = line.top;
                }
                if (
                  pageUsed > 0 &&
                  pageUsed + (line.bottom - segmentTop) / zoom > contentHeight
                ) {
                  if (line === lines[0]) {
                    addBreakBefore(position);
                    segmentTop = line.top;
                    continue;
                  }
                  if (
                    linePosition > position &&
                    linePosition < position + node.nodeSize
                  ) {
                    if (!manualPositions.includes(linePosition)) {
                      automaticPositions.push(linePosition);
                    }
                    pageUsed = 0;
                    segmentTop = line.top;
                  }
                }
              }
              pageUsed += Math.max(
                0,
                measureHeight(element) - (segmentTop - elementTop) / zoom
              );
            };

            blocks.forEach(({ node, position, element }) => {
              applyManualBreaks(position);
              const blockStyle = getComputedStyle(element);
              const marginTop = readPixels(blockStyle.marginTop);
              const marginBottom = readPixels(blockStyle.marginBottom);
              const elementHeight = measureHeight(element);
              const blockHeight = elementHeight + marginTop + marginBottom;

              if (
                node.type.name === 'bulletList' ||
                node.type.name === 'orderedList'
              ) {
                pageUsed += marginTop;
                const listRect = element.getBoundingClientRect();
                let previousBottom = listRect.top;
                node.forEach((child, childOffset) => {
                  const childPosition = position + 1 + childOffset;
                  applyManualBreaks(childPosition);
                  const childElement = editorView.nodeDOM(childPosition);
                  if (!(childElement instanceof HTMLElement)) return;
                  const childRect = childElement.getBoundingClientRect();
                  pageUsed += Math.max(
                    0,
                    (childRect.top - previousBottom) / zoom
                  );
                  const childHeight = childRect.height / zoom;
                  if (pageUsed > 0 && pageUsed + childHeight > contentHeight) {
                    addBreakBefore(childPosition);
                  }
                  const childParagraph = child.firstChild;
                  const paragraphPosition = childPosition + 1;
                  const paragraphElement =
                    childParagraph?.type.name === 'paragraph'
                      ? editorView.nodeDOM(paragraphPosition)
                      : null;
                  if (
                    childHeight > contentHeight &&
                    paragraphElement instanceof HTMLElement
                  ) {
                    measureTextBlock({
                      node: childParagraph,
                      position: paragraphPosition,
                      element: paragraphElement,
                    });
                    pageUsed += Math.max(
                      0,
                      childHeight - measureHeight(paragraphElement)
                    );
                  } else {
                    pageUsed += childHeight;
                  }
                  previousBottom = childRect.bottom;
                });
                pageUsed += Math.max(
                  0,
                  (listRect.bottom - previousBottom) / zoom
                );
                pageUsed += marginBottom;
                return;
              }

              if (node.type.name === 'table') {
                pageUsed += marginTop;
                node.forEach((_row, rowOffset, rowIndex) => {
                  const rowPosition = position + 1 + rowOffset;
                  applyManualBreaks(rowPosition);
                  const rowElement = editorView.nodeDOM(rowPosition);
                  if (!(rowElement instanceof HTMLElement)) return;
                  const rowHeight = measureHeight(rowElement);
                  if (pageUsed > 0 && pageUsed + rowHeight > contentHeight) {
                    addBreakBefore(rowIndex === 0 ? position : rowPosition);
                    if (rowIndex === 0) pageUsed = marginTop;
                  }
                  pageUsed += rowHeight;
                });
                pageUsed += marginBottom;
                return;
              }

              if (
                node.type.name === 'paragraph' &&
                pageUsed + blockHeight > contentHeight
              ) {
                pageUsed += marginTop;
                measureTextBlock({ node, position, element });
                pageUsed += marginBottom;
              } else {
                if (pageUsed > 0 && pageUsed + blockHeight > contentHeight) {
                  addBreakBefore(position);
                }
                pageUsed += blockHeight;
              }
            });

            const nextBreaks = uniqueSorted(automaticPositions);
            const hasChanged =
              nextBreaks.length !== current.automaticPositions.length ||
              nextBreaks.some(
                (position, index) =>
                  position !== current.automaticPositions[index]
              );
            if (hasChanged) {
              editorView.dispatch(
                editorView.state.tr.setMeta(paginationKey, {
                  automaticPositions: nextBreaks,
                  manualPositions,
                })
              );
            }
          } finally {
            visibleBreaks.forEach((element) => {
              element.style.removeProperty('display');
            });
          }

          const breaks = [
            ...editor.querySelectorAll('.sync-editor-page-break'),
          ];
          const pageCount = breaks.length + 1;
          const minimumHeight =
            pageCount * pageHeight + (pageCount - 1) * pageGap;
          if (editor.style.minHeight !== `${minimumHeight}px`) {
            editor.style.minHeight = `${minimumHeight}px`;
          }

          // Each break fills whatever is left of the current sheet, then the
          // gutter and the top margin of the next sheet. A fixed-height break
          // made the next page start in the middle of the visible paper.
          const editorTop = editor.getBoundingClientRect().top;
          breaks.forEach((element, index) => {
            const nextContentTop =
              editorTop +
              ((index + 1) * (pageHeight + pageGap) + topPadding) * zoom;
            const height = Math.max(
              0,
              (nextContentTop - element.getBoundingClientRect().top) / zoom
            );
            if (Math.abs(readPixels(element.style.height) - height) > 0.5) {
              element.style.height = `${height}px`;
            }
          });
        });
      };

      measurePages();
      window.addEventListener('resize', measurePages);
      const resizeObserver = new ResizeObserver(measurePages);
      resizeObserver.observe(editor);
      return {
        update: measurePages,
        destroy() {
          window.removeEventListener('resize', measurePages);
          resizeObserver.disconnect();
          if (scheduledFrame) cancelAnimationFrame(scheduledFrame);
        },
      };
    },
  });

export const Pagination = Extension.create({
  name: 'pagination',
  addCommands: () => ({
    insertPageBreak:
      () =>
      ({ state, dispatch }) => {
        const current = paginationKey.getState(state);
        const position = state.selection.to;
        if (!current || position <= 0 || position >= state.doc.content.size)
          return false;
        if (current.manualPositions.includes(position)) return true;
        if (dispatch) {
          dispatch(
            state.tr.setMeta(paginationKey, {
              automaticPositions: current.automaticPositions,
              manualPositions: [...current.manualPositions, position],
            })
          );
        }
        return true;
      },
  }),
  addProseMirrorPlugins() {
    return [createPaginationPlugin()];
  },
});
