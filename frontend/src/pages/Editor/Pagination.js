import { Extension } from '@tiptap/react';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

const paginationKey = new PluginKey('syncDocPagination');

const readPixels = (value) => Number.parseFloat(value) || 0;

const createPageBreak = () => {
  const element = document.createElement('div');
  element.className = 'sync-editor-page-break';
  element.setAttribute('aria-hidden', 'true');
  element.contentEditable = 'false';
  return element;
};

const createPaginationPlugin = () =>
  new Plugin({
    key: paginationKey,
    state: {
      init: () => DecorationSet.empty,
      apply(transaction, decorations) {
        const replacement = transaction.getMeta(paginationKey);
        return (
          replacement || decorations.map(transaction.mapping, transaction.doc)
        );
      },
    },
    props: {
      decorations: (state) => paginationKey.getState(state),
    },
    view(editorView) {
      let scheduledFrame = 0;
      let pageBreakPositions = [];
      const editor = editorView.dom;

      const measurePages = () => {
        if (scheduledFrame) cancelAnimationFrame(scheduledFrame);
        scheduledFrame = requestAnimationFrame(() => {
          scheduledFrame = 0;
          const style = getComputedStyle(editor);
          const pageHeight = readPixels(
            style.getPropertyValue('--editor-page-height')
          );
          const topPadding = readPixels(style.paddingTop);
          const bottomPadding = readPixels(style.paddingBottom);
          const contentHeight = pageHeight - topPadding - bottomPadding;
          if (!contentHeight) return;

          const blocks = [];
          editorView.state.doc.forEach((node, position) => {
            const element = editorView.nodeDOM(position);
            if (element instanceof HTMLElement) {
              blocks.push({ node, position, element });
            }
          });

          let pageUsed = 0;
          const nextBreaks = [];
          blocks.forEach(({ position, element }) => {
            const blockStyle = getComputedStyle(element);
            const blockHeight =
              element.getBoundingClientRect().height +
              readPixels(blockStyle.marginTop) +
              readPixels(blockStyle.marginBottom);
            if (pageUsed > 0 && pageUsed + blockHeight > contentHeight) {
              nextBreaks.push(position);
              pageUsed = 0;
            }
            pageUsed += blockHeight;
          });

          if (
            nextBreaks.length === pageBreakPositions.length &&
            nextBreaks.every(
              (position, index) => position === pageBreakPositions[index]
            )
          )
            return;

          pageBreakPositions = nextBreaks;
          const decorations = nextBreaks.map((position) =>
            Decoration.widget(position, createPageBreak, {
              key: `page-break-${position}`,
              side: -1,
              ignoreSelection: true,
            })
          );
          editorView.dispatch(
            editorView.state.tr.setMeta(
              paginationKey,
              DecorationSet.create(editorView.state.doc, decorations)
            )
          );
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
  addProseMirrorPlugins() {
    return [createPaginationPlugin()];
  },
});
