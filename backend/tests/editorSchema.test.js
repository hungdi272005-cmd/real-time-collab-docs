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
  const expected = editorSchema.nodeFromJSON(content).toJSON();
  const source = prosemirrorJSONToYDoc(editorSchema, content, 'prosemirror');
  const restored = new Y.Doc();
  try {
    Y.applyUpdate(restored, Y.encodeStateAsUpdate(source));
    // Yjs JSON omits attributes whose value is null; the schema restores defaults.
    expect(
      editorSchema
        .nodeFromJSON(yDocToProsemirrorJSON(restored, 'prosemirror'))
        .toJSON()
    ).toEqual(expected);
  } finally {
    source.destroy();
    restored.destroy();
  }
});
