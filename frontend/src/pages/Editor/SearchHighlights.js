import { Extension } from '@tiptap/react';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { findTextMatches } from './searchUtils';

export const searchHighlightPluginKey = new PluginKey('searchHighlights');

const createDecorations = (doc, query, activeIndex) => {
  const matches = findTextMatches(doc, query);
  const decorations = matches.map((match, index) =>
    Decoration.inline(match.from, match.to, {
      class:
        index === activeIndex
          ? 'sync-editor-search-match is-current'
          : 'sync-editor-search-match',
    })
  );

  return DecorationSet.create(doc, decorations);
};

export const SearchHighlights = Extension.create({
  name: 'searchHighlights',

  addCommands() {
    return {
      setSearchHighlights:
        ({ query = '', activeIndex = -1 }) =>
        ({ tr, dispatch }) => {
          if (dispatch)
            dispatch(
              tr.setMeta(searchHighlightPluginKey, { query, activeIndex })
            );
          return true;
        },
    };
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: searchHighlightPluginKey,
        state: {
          init: () => ({
            query: '',
            activeIndex: -1,
            decorations: DecorationSet.empty,
          }),
          apply: (transaction, previous, _oldState, newState) => {
            const options = transaction.getMeta(searchHighlightPluginKey);
            if (!transaction.docChanged && !options) return previous;

            const query = options?.query ?? previous.query;
            const requestedIndex = options
              ? options.activeIndex
              : previous.activeIndex;
            const matches = findTextMatches(newState.doc, query);
            const activeIndex = matches.length
              ? Math.min(Math.max(requestedIndex, 0), matches.length - 1)
              : -1;

            return {
              query,
              activeIndex,
              decorations: createDecorations(newState.doc, query, activeIndex),
            };
          },
        },
        props: {
          decorations(state) {
            return this.getState(state)?.decorations || null;
          },
        },
      }),
    ];
  },
});
