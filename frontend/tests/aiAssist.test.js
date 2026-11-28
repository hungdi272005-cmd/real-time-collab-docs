import test from 'node:test';
import assert from 'node:assert/strict';
import * as Y from 'yjs';
import { getSchema, Node } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Table } from '@tiptap/extension-table';
import { TableRow } from '@tiptap/extension-table-row';
import { TableCell } from '@tiptap/extension-table-cell';
import { TableHeader } from '@tiptap/extension-table-header';
import { EditorState, Plugin, TextSelection } from '@tiptap/pm/state';
import {
  initProseMirrorDoc,
  prosemirrorJSONToYDoc,
  updateYFragment,
  ySyncPluginKey,
} from 'y-prosemirror';
import {
  applyAiResult,
  captureAiSelection,
  checkAiSelection,
  recaptureAiSelection,
} from '../src/pages/Editor/aiAssist.js';

const InlineImage = Node.create({
  name: 'image',
  group: 'inline',
  inline: true,
  atom: true,
});
const schema = getSchema([
  StarterKit,
  Table,
  TableRow,
  TableCell,
  TableHeader,
  InlineImage,
]);
const text = (value, marks) => ({
  type: 'text',
  text: value,
  ...(marks ? { marks } : {}),
});
const paragraph = (...content) => ({ type: 'paragraph', content });
const docJSON = (...content) => ({ type: 'doc', content });

// Editor tối giản trên Y.Doc thật: dispatch ghi qua updateYFragment với origin
// ySyncPluginKey, giống cách ySyncPlugin đẩy thay đổi cục bộ vào Yjs.
const editorFor = (ydoc, { from, to } = {}, editable = true) => {
  const type = ydoc.getXmlFragment('prosemirror');
  const { doc, meta } = initProseMirrorDoc(type, schema);
  let state = EditorState.create({
    schema,
    doc,
    selection:
      from === undefined ? undefined : TextSelection.create(doc, from, to),
    plugins: [
      new Plugin({
        key: ySyncPluginKey,
        state: {
          init: () => ({ doc: ydoc, type, binding: { mapping: meta.mapping } }),
          apply: (_tr, value) => value,
        },
      }),
    ],
  });
  return {
    isEditable: editable,
    get state() {
      return state;
    },
    view: {
      dispatch: (tr) => {
        state = state.apply(tr);
        ydoc.transact(
          () => updateYFragment(ydoc, type, state.doc, meta),
          ySyncPluginKey
        );
      },
    },
  };
};
const plain = (ydoc) => {
  const { doc } = initProseMirrorDoc(
    ydoc.getXmlFragment('prosemirror'),
    schema
  );
  return doc.textBetween(0, doc.content.size, '|');
};
// Hai bản sao Y.Doc đồng bộ hai chiều như hai người cộng tác.
const collaborators = (json) => {
  const mine = prosemirrorJSONToYDoc(schema, json, 'prosemirror');
  const theirs = new Y.Doc();
  Y.applyUpdate(theirs, Y.encodeStateAsUpdate(mine));
  mine.on('update', (update, origin) => {
    if (origin !== 'remote') Y.applyUpdate(theirs, update, 'remote');
  });
  theirs.on('update', (update, origin) => {
    if (origin !== 'remote') Y.applyUpdate(mine, update, 'remote');
  });
  return { mine, theirs };
};
const firstText = (ydoc, index = 0) =>
  ydoc.getXmlFragment('prosemirror').get(index).get(0);
const limits = { maxChars: 4000 };

// "Hello world" → vị trí của "world" là [7, 12).
const helloDoc = () => docJSON(paragraph(text('Hello world')));

test('capturing requires a non-empty selection within the length limit', () => {
  const { mine } = collaborators(
    docJSON(paragraph(text('First line')), paragraph(text('Second')))
  );
  assert.match(captureAiSelection(editorFor(mine), limits).error, /bôi đen/);
  assert.match(
    captureAiSelection(editorFor(mine, { from: 1, to: 19 }), { maxChars: 5 })
      .error,
    /vượt giới hạn 5/
  );
  const { snapshot } = captureAiSelection(
    editorFor(mine, { from: 1, to: 19 }),
    limits
  );
  assert.equal(snapshot.text, 'First line\n\nSecond');
  assert.equal(snapshot.replaceBlocker, null);
  // Mốc vẫn dùng được sau khi tuần tự hóa JSON (lưu state, gửi đi nơi khác).
  const restored = {
    ...snapshot,
    anchor: JSON.parse(JSON.stringify(snapshot.anchor)),
  };
  assert.equal(checkAiSelection(editorFor(mine), restored).status, 'ok');
});

test('selection check follows edits before it and detects edits inside it', () => {
  const { mine, theirs } = collaborators(helloDoc());
  const { snapshot } = captureAiSelection(
    editorFor(mine, { from: 7, to: 12 }),
    limits
  );
  assert.equal(snapshot.text, 'world');

  firstText(theirs).insert(0, 'Oh, ');
  let check = checkAiSelection(editorFor(mine), snapshot);
  assert.equal(check.status, 'ok');
  assert.equal(check.currentText, 'world');

  firstText(theirs).format(4 + 6, 5, { bold: {} });
  check = checkAiSelection(editorFor(mine), snapshot);
  assert.equal(check.status, 'changed', 'formatting by others counts as edit');

  firstText(theirs).insert(4 + 8, 'X');
  check = checkAiSelection(editorFor(mine), snapshot);
  assert.equal(check.status, 'changed');
  assert.equal(check.currentText, 'woXrld');
  assert.equal(
    recaptureAiSelection(editorFor(mine), snapshot, limits).snapshot.text,
    'woXrld'
  );

  firstText(theirs).delete(4 + 6, 6);
  assert.equal(checkAiSelection(editorFor(mine), snapshot).status, 'missing');
  assert.match(
    recaptureAiSelection(editorFor(mine), snapshot, limits).error,
    /bị xóa/
  );
});

test('replace changes only the selected range and syncs to collaborators', () => {
  const { mine, theirs } = collaborators(
    docJSON(paragraph(text('Hello world')), paragraph(text('Keep me')))
  );
  const editor = editorFor(mine, { from: 7, to: 12 });
  const { snapshot } = captureAiSelection(editor, limits);
  // Người khác sửa đoạn khác trong lúc chờ AI: không ảnh hưởng thay thế.
  firstText(theirs, 1).insert(0, 'Please ');
  const fresh = editorFor(mine);
  assert.equal(
    applyAiResult(fresh, snapshot, 'planet', 'replace').status,
    'applied'
  );
  assert.equal(plain(theirs), 'Hello planet|Please Keep me');
});

test('AI output is inserted as literal text with paragraphs, never parsed as HTML', () => {
  const { mine, theirs } = collaborators(helloDoc());
  const editor = editorFor(mine, { from: 1, to: 12 });
  const { snapshot } = captureAiSelection(editor, limits);
  const output = '<img src=x onerror=alert(1)> **bold**\n\nSecond\nline';
  assert.equal(
    applyAiResult(editor, snapshot, output, 'replace').status,
    'applied'
  );
  const { doc } = initProseMirrorDoc(
    theirs.getXmlFragment('prosemirror'),
    schema
  );
  assert.equal(doc.childCount, 2);
  assert.equal(
    doc.child(0).textContent,
    '<img src=x onerror=alert(1)> **bold**'
  );
  assert.deepEqual(
    doc
      .child(1)
      .content.toJSON()
      .map((node) => node.type),
    ['text', 'hardBreak', 'text']
  );
  let hasImage = false;
  doc.descendants((node) => {
    if (node.type.name === 'image') hasImage = true;
  });
  assert.equal(hasImage, false);
});

test('formatting shared by the whole selection is kept on replace', () => {
  const { mine, theirs } = collaborators(
    docJSON(paragraph(text('Bold text', [{ type: 'bold' }])))
  );
  const editor = editorFor(mine, { from: 1, to: 10 });
  const { snapshot } = captureAiSelection(editor, limits);
  applyAiResult(editor, snapshot, 'Bolder text', 'replace');
  const { doc } = initProseMirrorDoc(
    theirs.getXmlFragment('prosemirror'),
    schema
  );
  assert.equal(doc.textContent, 'Bolder text');
  assert.deepEqual(
    doc
      .child(0)
      .child(0)
      .marks.map((mark) => mark.type.name),
    ['bold']
  );
});

test('a changed selection blocks replace but still allows insert; nothing is overwritten', () => {
  const { mine, theirs } = collaborators(helloDoc());
  const { snapshot } = captureAiSelection(
    editorFor(mine, { from: 7, to: 12 }),
    limits
  );
  firstText(theirs).insert(8, 'X'); // "Hello woXrld"
  const before = plain(mine);
  assert.equal(
    applyAiResult(editorFor(mine), snapshot, 'planet', 'replace').status,
    'changed'
  );
  assert.equal(plain(mine), before);
  assert.equal(
    applyAiResult(editorFor(mine), snapshot, 'Summary', 'insert').status,
    'applied'
  );
  assert.equal(plain(theirs), 'Hello woXrld|Summary');

  firstText(theirs).delete(6, 6);
  assert.equal(
    applyAiResult(editorFor(mine), snapshot, 'Summary', 'insert').status,
    'missing'
  );
});

test('read-only editors (viewers, disconnected) never change the document', () => {
  const { mine } = collaborators(helloDoc());
  const viewer = editorFor(mine, { from: 7, to: 12 }, false);
  const { snapshot } = captureAiSelection(viewer, limits);
  assert.equal(snapshot.text, 'world', 'viewers can still capture to read');
  const before = plain(mine);
  for (const mode of ['replace', 'insert'])
    assert.equal(applyAiResult(viewer, snapshot, 'x', mode).status, 'readonly');
  assert.equal(plain(mine), before);
});

test('undo reverts only the AI change and keeps collaborator edits', () => {
  const { mine, theirs } = collaborators(
    docJSON(paragraph(text('Hello world')), paragraph(text('Other')))
  );
  const type = mine.getXmlFragment('prosemirror');
  // Giống yUndoPlugin: chỉ theo dõi thay đổi cục bộ (origin ySyncPluginKey).
  const undoManager = new Y.UndoManager(type, {
    trackedOrigins: new Set([ySyncPluginKey]),
  });
  const editor = editorFor(mine, { from: 7, to: 12 });
  const { snapshot } = captureAiSelection(editor, limits);
  applyAiResult(editor, snapshot, 'planet', 'replace');
  firstText(theirs, 1).insert(5, ' edit');
  assert.equal(plain(mine), 'Hello planet|Other edit');
  undoManager.undo();
  assert.equal(plain(mine), 'Hello world|Other edit');
  assert.equal(plain(theirs), 'Hello world|Other edit');
});

test('selections crossing table cells or containing images cannot be replaced', () => {
  const cell = (value) => ({
    type: 'tableCell',
    content: [paragraph(text(value))],
  });
  const { mine } = collaborators(
    docJSON(paragraph(text('A'), { type: 'image' }, text('B')), {
      type: 'table',
      content: [{ type: 'tableRow', content: [cell('one'), cell('two')] }],
    })
  );
  const withImage = editorFor(mine, { from: 1, to: 4 });
  const image = captureAiSelection(withImage, limits).snapshot;
  assert.match(image.replaceBlocker, /ảnh/);
  assert.equal(
    applyAiResult(withImage, image, 'AB', 'replace').status,
    'blocked'
  );

  const { doc } = withImage.state;
  let cells = [];
  doc.descendants((node, pos) => {
    if (node.type.name === 'tableCell') cells.push(pos);
  });
  const acrossCells = editorFor(mine, { from: cells[0] + 2, to: cells[1] + 5 });
  const table = captureAiSelection(acrossCells, limits).snapshot;
  assert.match(table.replaceBlocker, /ô bảng/);
  const insideCell = editorFor(mine, { from: cells[0] + 2, to: cells[0] + 5 });
  assert.equal(
    captureAiSelection(insideCell, limits).snapshot.replaceBlocker,
    null
  );
  const result = applyAiResult(acrossCells, table, 'note', 'insert');
  assert.equal(result.status, 'applied');
});
