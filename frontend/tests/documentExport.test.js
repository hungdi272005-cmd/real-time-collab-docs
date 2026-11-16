import assert from 'node:assert/strict';
import test from 'node:test';
import {
  exportDocument,
  toMarkdown,
} from '../src/pages/Editor/documentExport.js';

test('Markdown preserves Vietnamese text, basic marks, links and lists', () => {
  const document = {
    type: 'doc',
    content: [
      {
        type: 'heading',
        attrs: { level: 2 },
        content: [{ type: 'text', text: 'Tiếng Việt' }],
      },
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'Nội dung ' },
          { type: 'text', text: 'in đậm', marks: [{ type: 'bold' }] },
          { type: 'text', text: ' và ' },
          {
            type: 'text',
            text: 'liên kết',
            marks: [{ type: 'link', attrs: { href: 'https://example.com' } }],
          },
        ],
      },
      {
        type: 'bulletList',
        content: [
          {
            type: 'listItem',
            content: [
              {
                type: 'paragraph',
                content: [{ type: 'text', text: 'Mục một' }],
              },
            ],
          },
        ],
      },
    ],
  };

  assert.equal(
    toMarkdown(document),
    '## Tiếng Việt\n\nNội dung **in đậm** và [liên kết](https://example.com)\n\n- Mục một\n'
  );
});

test('Markdown preserves simple tables and merged cells with explicit widths', () => {
  const paragraph = (text, marks) => ({
    type: 'paragraph',
    content: [{ type: 'text', text, ...(marks ? { marks } : {}) }],
  });
  const cell = (type, text, attrs, marks) => ({
    type,
    attrs,
    content: [paragraph(text, marks)],
  });
  const simple = {
    type: 'doc',
    content: [
      {
        type: 'table',
        content: [
          {
            type: 'tableRow',
            content: [
              cell('tableHeader', 'Tên'),
              cell('tableHeader', 'Ghi chú'),
            ],
          },
          {
            type: 'tableRow',
            content: [
              cell('tableCell', 'Hà Nội'),
              cell('tableCell', 'A | B', undefined, [{ type: 'bold' }]),
            ],
          },
        ],
      },
    ],
  };
  assert.equal(
    toMarkdown(simple),
    '| Tên | Ghi chú |\n| --- | --- |\n| Hà Nội | **A \\| B** |\n'
  );

  const merged = {
    type: 'doc',
    content: [
      {
        type: 'table',
        content: [
          {
            type: 'tableRow',
            content: [
              cell('tableHeader', 'Gộp', {
                colspan: 2,
                rowspan: 1,
                colwidth: [140, 200],
              }),
            ],
          },
          {
            type: 'tableRow',
            content: [
              cell('tableCell', 'Một <hai> & ba', { rowspan: 2 }),
              cell('tableCell', 'B'),
            ],
          },
          {
            type: 'tableRow',
            content: [cell('tableCell', 'C')],
          },
        ],
      },
    ],
  };
  const markdown = toMarkdown(merged);
  assert.match(markdown, /<col style="width:140px"><col style="width:200px">/);
  assert.match(markdown, /<th colspan="2">Gộp<\/th>/);
  assert.match(markdown, /<td rowspan="2">Một &lt;hai&gt; &amp; ba<\/td>/);
  assert.doesNotMatch(markdown, /<hai>/);
});

test('TXT and Markdown read current state and report export errors', async (t) => {
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  const previousCreate = URL.createObjectURL;
  const previousRevoke = URL.revokeObjectURL;
  const previousError = console.error;
  t.after(() => {
    globalThis.document = previousDocument;
    globalThis.window = previousWindow;
    URL.createObjectURL = previousCreate;
    URL.revokeObjectURL = previousRevoke;
    console.error = previousError;
  });

  const files = [];
  const blobs = [];
  const alerts = [];
  globalThis.document = {
    body: { append() {} },
    createElement: () => ({
      click() {
        files.push(this.download);
      },
      remove() {},
    }),
  };
  globalThis.window = {
    setTimeout: (callback) => callback(),
    alert: (message) => alerts.push(message),
  };
  console.error = () => {};
  URL.createObjectURL = (blob) => {
    blobs.push(blob);
    return 'blob:export-check';
  };
  URL.revokeObjectURL = () => {};

  let currentText = 'Bản cũ';
  let currentJSON = null;
  const editor = {
    getText: () => currentText,
    getJSON: () =>
      currentJSON || {
        type: 'doc',
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: currentText }] },
        ],
      },
  };

  currentText = 'Bản TXT mới';
  await exportDocument(editor, 'Tài liệu', 'txt');
  currentText = 'Bản Markdown mới';
  await exportDocument(editor, 'Tài liệu', 'md');

  assert.deepEqual(files, ['Tài liệu.txt', 'Tài liệu.md']);
  assert.equal(await blobs[0].text(), 'Bản TXT mới\n');
  assert.equal(await blobs[1].text(), 'Bản Markdown mới\n');

  currentJSON = {
    type: 'doc',
    content: [
      {
        type: 'table',
        content: [
          {
            type: 'tableRow',
            content: [
              {
                type: 'tableCell',
                content: [
                  {
                    type: 'paragraph',
                    content: [{ type: 'text', text: 'Tên' }],
                  },
                ],
              },
              {
                type: 'tableCell',
                content: [
                  {
                    type: 'paragraph',
                    content: [{ type: 'text', text: 'Tuổi' }],
                  },
                ],
              },
            ],
          },
          {
            type: 'tableRow',
            content: [
              {
                type: 'tableCell',
                content: [
                  {
                    type: 'paragraph',
                    content: [{ type: 'text', text: 'Lan' }],
                  },
                ],
              },
              {
                type: 'tableCell',
                content: [
                  {
                    type: 'paragraph',
                    content: [{ type: 'text', text: '20' }],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  };
  await exportDocument(editor, 'Bảng', 'txt');
  assert.equal(await blobs[2].text(), 'Tên\tTuổi\nLan\t20\n');

  await exportDocument(
    {
      getText: () => {
        throw new Error('Không thể đọc nội dung');
      },
    },
    'Tài liệu',
    'txt'
  );
  assert.deepEqual(alerts, ['Không thể xuất TXT. Vui lòng thử lại.']);
  assert.equal(files.length, 3);
});
