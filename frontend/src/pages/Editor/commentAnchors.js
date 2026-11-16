import * as Y from 'yjs';
import {
  absolutePositionToRelativePosition,
  relativePositionToAbsolutePosition,
  ySyncPluginKey,
} from 'y-prosemirror';
import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

export const resolveCommentAnchor = (editor, anchor) => {
  try {
    const sync = ySyncPluginKey.getState(editor.state);
    if (!sync?.binding || !anchor) return null;
    const from = relativePositionToAbsolutePosition(
      sync.doc,
      sync.type,
      Y.createRelativePositionFromJSON(anchor.from),
      sync.binding.mapping
    );
    const to = relativePositionToAbsolutePosition(
      sync.doc,
      sync.type,
      Y.createRelativePositionFromJSON(anchor.to),
      sync.binding.mapping
    );
    return Number.isInteger(from) &&
      Number.isInteger(to) &&
      from < to &&
      from >= 0 &&
      to <= editor.state.doc.content.size
      ? { from, to }
      : null;
  } catch {
    return null;
  }
};
export const captureCommentAnchor = (editor) => {
  const sync = ySyncPluginKey.getState(editor.state);
  if (!sync?.binding) return null;
  let { from, to } = editor.state.selection;
  const selection = window.getSelection();
  if (selection?.rangeCount && !selection.isCollapsed) {
    const range = selection.getRangeAt(0);
    if (editor.view.dom.contains(range.commonAncestorContainer)) {
      from = editor.view.posAtDOM(range.startContainer, range.startOffset);
      to = editor.view.posAtDOM(range.endContainer, range.endOffset);
    }
  }
  const quote = editor.state.doc.textBetween(from, to, ' ').trim();
  if (!quote || quote.length > 2000 || from >= to) return null;
  return {
    quote,
    anchor: {
      from: Y.relativePositionToJSON(
        absolutePositionToRelativePosition(
          from,
          sync.type,
          sync.binding.mapping
        )
      ),
      to: Y.relativePositionToJSON(
        absolutePositionToRelativePosition(to, sync.type, sync.binding.mapping)
      ),
    },
  };
};
const key = new PluginKey('commentHighlights');
export const CommentHighlights = Extension.create({
  name: 'commentHighlights',
  addCommands() {
    return {
      setCommentThreads:
        (threads) =>
        ({ tr, dispatch }) => {
          if (dispatch) dispatch(tr.setMeta(key, threads));
          return true;
        },
    };
  },
  addProseMirrorPlugins() {
    const editor = this.editor;
    return [
      new Plugin({
        key,
        state: {
          init: () => [],
          apply: (tr, threads) => tr.getMeta(key) ?? threads,
        },
        props: {
          decorations: (state) =>
            DecorationSet.create(
              state.doc,
              (key.getState(state) || [])
                .filter((thread) => !thread.isResolved)
                .flatMap((thread) => {
                  const range = resolveCommentAnchor(editor, thread.anchor);
                  return range
                    ? [
                        Decoration.inline(range.from, range.to, {
                          class: 'comment-highlight',
                          'data-comment-id': thread._id,
                        }),
                      ]
                    : [];
                })
            ),
        },
      }),
    ];
  },
});
