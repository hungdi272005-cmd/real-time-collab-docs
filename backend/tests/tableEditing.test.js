import { createRequire } from 'node:module';
import { editorSchema } from '../src/utils/editorSchema.js';

// The persistence schema loads ProseMirror through CommonJS. Use the same
// module instance here; mixing ESM and CJS constructors breaks mergeCells.
const require = createRequire(import.meta.url);
const { EditorState, TextSelection } = require('@tiptap/pm/state');
const {
  CellSelection,
  addColumnAfter,
  addRowAfter,
  deleteColumn,
  deleteRow,
  deleteTable,
  mergeCells,
  splitCell,
} = require('@tiptap/pm/tables');

const cell = (type, text) => ({
  type,
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});

const createState = () =>
  EditorState.create({
    schema: editorSchema,
    doc: editorSchema.nodeFromJSON({
      type: 'doc',
      content: [
        {
          type: 'table',
          content: [
            {
              type: 'tableRow',
              content: [
                cell('tableHeader', 'Tên'),
                cell('tableHeader', 'Tuổi'),
              ],
            },
            {
              type: 'tableRow',
              content: [cell('tableCell', 'Lan'), cell('tableCell', '20')],
            },
          ],
        },
        { type: 'paragraph' },
      ],
    }),
  });

const cellPositions = (state) => {
  const result = [];
  state.doc.descendants((node, pos) => {
    if (node.type.name === 'tableCell' || node.type.name === 'tableHeader')
      result.push(pos);
  });
  return result;
};

const selectCell = (state, index) =>
  state.apply(
    state.tr.setSelection(
      TextSelection.create(state.doc, cellPositions(state)[index] + 2)
    )
  );

const run = (state, command) => {
  let next;
  expect(
    command(state, (transaction) => {
      next = state.apply(transaction);
    })
  ).toBe(true);
  expect(next).toBeDefined();
  next.doc.check();
  return next;
};

test('table commands add/remove rows and columns and edit cell content', () => {
  let state = selectCell(createState(), 0);
  state = run(state, addRowAfter);
  expect(state.doc.firstChild.childCount).toBe(3);

  state = selectCell(state, 2);
  state = run(state, deleteRow);
  expect(state.doc.firstChild.childCount).toBe(2);

  state = selectCell(state, 2);
  state = run(state, addColumnAfter);
  expect(state.doc.firstChild.firstChild.childCount).toBe(3);

  state = selectCell(state, 4);
  state = run(state, deleteColumn);
  expect(state.doc.firstChild.firstChild.childCount).toBe(2);

  state = selectCell(state, 2);
  state = state.apply(state.tr.insertText('Bạn ', state.selection.from));
  expect(state.doc.firstChild.child(1).child(0).textContent).toBe('Bạn Lan');
});

test('selected table cells merge, split, and the whole table can be deleted', () => {
  let state = createState();
  const [first, second] = cellPositions(state);
  state = state.apply(
    state.tr.setSelection(
      new CellSelection(state.doc.resolve(first), state.doc.resolve(second))
    )
  );
  state = run(state, mergeCells);
  expect(state.doc.firstChild.firstChild.childCount).toBe(1);
  expect(state.doc.firstChild.firstChild.firstChild.attrs.colspan).toBe(2);

  state = selectCell(state, 0);
  state = run(state, splitCell);
  expect(state.doc.firstChild.firstChild.childCount).toBe(2);

  state = selectCell(state, 0);
  state = run(state, deleteTable);
  expect(state.doc.firstChild.type.name).toBe('paragraph');
});
