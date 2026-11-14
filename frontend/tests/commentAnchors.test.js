import test from 'node:test';
import assert from 'node:assert/strict';
import * as Y from 'yjs';
import { getSchema } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { EditorState, Plugin } from '@tiptap/pm/state';
import {
  prosemirrorJSONToYDoc,
  initProseMirrorDoc,
  absolutePositionToRelativePosition,
  ySyncPluginKey,
} from 'y-prosemirror';
import { resolveCommentAnchor } from '../src/pages/Editor/commentAnchors.js';

const schema = getSchema([StarterKit]);
const editorFor = (ydoc) => {
  const type = ydoc.getXmlFragment('prosemirror');
  const { doc, mapping } = initProseMirrorDoc(type, schema);
  return {
    state: EditorState.create({
      schema,
      doc,
      plugins: [
        new Plugin({
          key: ySyncPluginKey,
          state: {
            init: () => ({ doc: ydoc, type, binding: { mapping } }),
            apply: (_tr, value) => value,
          },
        }),
      ],
    }),
  };
};
const setup = () => {
  const doc = prosemirrorJSONToYDoc(
    schema,
    {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Hello world' }] },
      ],
    },
    'prosemirror'
  );
  const editor = editorFor(doc);
  const sync = ySyncPluginKey.getState(editor.state);
  const anchor = {
    from: Y.relativePositionToJSON(
      absolutePositionToRelativePosition(7, sync.type, sync.binding.mapping)
    ),
    to: Y.relativePositionToJSON(
      absolutePositionToRelativePosition(12, sync.type, sync.binding.mapping)
    ),
  };
  return { doc, anchor };
};
test('comment anchors follow preceding inserts and survive serialization/reload', () => {
  const { doc, anchor } = setup();
  const restored = new Y.Doc();
  try {
    doc.getXmlFragment('prosemirror').get(0).get(0).insert(0, 'Prefix ');
    Y.applyUpdate(restored, Y.encodeStateAsUpdate(doc));
    const editor = editorFor(restored);
    const range = resolveCommentAnchor(
      editor,
      JSON.parse(JSON.stringify(anchor))
    );
    assert.ok(range);
    assert.equal(editor.state.doc.textBetween(range.from, range.to), 'world');
  } finally {
    doc.destroy();
    restored.destroy();
  }
});
test('deleting the quoted text produces an orphaned anchor without a wrong highlight', () => {
  const { doc, anchor } = setup();
  try {
    doc.getXmlFragment('prosemirror').get(0).get(0).delete(6, 5);
    assert.equal(resolveCommentAnchor(editorFor(doc), anchor), null);
    assert.equal(
      resolveCommentAnchor(editorFor(doc), { from: {}, to: {} }),
      null
    );
  } finally {
    doc.destroy();
  }
});
