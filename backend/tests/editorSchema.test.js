import { createRequire } from 'node:module';
import { editorSchema } from '../src/utils/editorSchema.js';

const require = createRequire(import.meta.url);
const Y = require('yjs');
const {
  prosemirrorJSONToYDoc,
  yDocToProsemirrorJSON,
} = require('y-prosemirror');

test('snapshot roundtrip preserves toolbar marks, text alignment and lists', () => {
  const content = {
    type: 'doc',
    content: [
      {
        type: 'heading',
        attrs: { level: 2, textAlign: 'center' },
        content: [{ type: 'text', text: 'Tiêu đề' }],
      },
      {
        type: 'paragraph',
        attrs: { textAlign: 'right' },
        content: [
          {
            type: 'text',
            text: 'Định dạng',
            marks: [
              { type: 'bold' },
              { type: 'italic' },
              { type: 'underline' },
            ],
          },
          {
            type: 'text',
            text: 'Liên kết',
            marks: [
              {
                type: 'link',
                attrs: {
                  href: 'https://example.com',
                  target: '_blank',
                  rel: 'noopener noreferrer nofollow',
                  class: null,
                },
              },
            ],
          },
        ],
      },
      {
        type: 'orderedList',
        attrs: { start: 1 },
        content: [
          {
            type: 'listItem',
            content: [
              {
                type: 'paragraph',
                attrs: { textAlign: null },
                content: [{ type: 'text', text: 'Mục danh sách' }],
              },
            ],
          },
        ],
      },
    ],
  };
  expectSnapshotRoundtrip(content);
});

test('snapshot roundtrip preserves extended text and paragraph formatting', () => {
  const content = {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        attrs: {
          textAlign: 'left',
          lineHeight: '1.5',
          paragraphSpacing: '18',
          indentLevel: 2,
        },
        content: [
          {
            type: 'text',
            text: 'Định dạng mở rộng',
            marks: [
              { type: 'strike' },
              { type: 'subscript' },
              { type: 'superscript' },
            ],
          },
        ],
      },
    ],
  };

  const restored = expectSnapshotRoundtrip(content);
  expect(restored.content[0].attrs).toMatchObject({
    lineHeight: '1.5',
    paragraphSpacing: '18',
    indentLevel: 2,
  });
  expect(restored.content[0].content[0].marks).toEqual([
    { type: 'strike' },
    { type: 'subscript' },
    { type: 'superscript' },
  ]);
});

const cell = (type, text, attrs = {}) => ({
  type,
  attrs: { colspan: 1, rowspan: 1, colwidth: null, ...attrs },
  content: [
    {
      type: 'paragraph',
      attrs: { textAlign: null },
      content: text ? [{ type: 'text', text }] : undefined,
    },
  ],
});

test('snapshot roundtrip preserves table structure, merged cells and column widths', () => {
  const content = {
    type: 'doc',
    content: [
      {
        type: 'table',
        content: [
          {
            type: 'tableRow',
            content: [
              cell('tableHeader', 'Hạng mục', { colwidth: [180] }),
              cell('tableHeader', 'Ghi chú', {
                colspan: 2,
                colwidth: [90, 240],
              }),
            ],
          },
          {
            type: 'tableRow',
            content: [
              cell('tableCell', 'Gộp dọc', { rowspan: 2, colwidth: [180] }),
              cell('tableCell', 'A', { colwidth: [90] }),
              cell('tableCell', '', { colwidth: [240] }),
            ],
          },
          {
            type: 'tableRow',
            content: [
              cell('tableCell', 'B', { colwidth: [90] }),
              cell('tableCell', 'C', { colwidth: [240] }),
            ],
          },
        ],
      },
      { type: 'paragraph', attrs: { textAlign: null } },
    ],
  };
  const restored = expectSnapshotRoundtrip(content);
  const table = restored.content[0];
  expect(table.content.map((row) => row.content.length)).toEqual([2, 3, 2]);
  expect(table.content[0].content[1].attrs).toMatchObject({
    colspan: 2,
    colwidth: [90, 240],
  });
  expect(table.content[1].content[0].attrs.rowspan).toBe(2);
});

function expectSnapshotRoundtrip(content) {
  const expected = editorSchema.nodeFromJSON(content);
  expected.check();
  const source = prosemirrorJSONToYDoc(editorSchema, content, 'prosemirror');
  const restored = new Y.Doc();
  try {
    Y.applyUpdate(restored, Y.encodeStateAsUpdate(source));
    // Yjs JSON omits attributes whose value is null; the schema restores defaults.
    const result = editorSchema
      .nodeFromJSON(yDocToProsemirrorJSON(restored, 'prosemirror'))
      .toJSON();
    expect(result).toEqual(expected.toJSON());
    return result;
  } finally {
    source.destroy();
    restored.destroy();
  }
}
