import assert from 'node:assert/strict';
import test from 'node:test';
import {
  hydrateImages,
  parseImageReference,
  validateImageFile,
} from '../src/pages/Editor/documentImageSource.js';
import {
  exportDocument,
  toPlainText,
} from '../src/pages/Editor/documentExport.js';

const reference =
  'syncdoc-image:aaaaaaaaaaaaaaaaaaaaaaaa:bbbbbbbbbbbbbbbbbbbbbbbb:cccccccccccccccccccccccc';

test('validates upload and parses only scoped image references', () => {
  assert.deepEqual(parseImageReference(reference), {
    workspaceId: 'aaaaaaaaaaaaaaaaaaaaaaaa',
    documentId: 'bbbbbbbbbbbbbbbbbbbbbbbb',
    imageId: 'cccccccccccccccccccccccc',
  });
  assert.equal(parseImageReference('syncdoc-image:bad'), null);
  assert.equal(parseImageReference('https://example.com/image.png'), null);
  assert.doesNotThrow(() =>
    validateImageFile({ type: 'image/png', size: 2 * 1024 * 1024 })
  );
  assert.throws(
    () => validateImageFile({ type: 'image/svg+xml', size: 20 }),
    /PNG, JPEG, GIF/
  );
  assert.throws(
    () => validateImageFile({ type: 'image/png', size: 2 * 1024 * 1024 + 1 }),
    /2 MB/
  );
});

test('rehydrates image in nested content without changing shared editor state', async () => {
  const source = {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'hello' }] },
      { type: 'image', attrs: { src: reference, alt: 'Biểu đồ' } },
    ],
  };
  const copy = await hydrateImages(
    source,
    async () => 'data:image/png;base64,AAAA'
  );
  assert.equal(copy.content[1].attrs.src, 'data:image/png;base64,AAAA');
  assert.equal(source.content[1].attrs.src, reference);
  assert.equal(toPlainText(source), 'hello\n\n[Ảnh: Biểu đồ]\n\n');
});

test('Markdown export embeds stored image bytes in portable file', async (t) => {
  const originalDocument = globalThis.document;
  const originalWindow = globalThis.window;
  const originalCreate = URL.createObjectURL;
  const originalRevoke = URL.revokeObjectURL;
  const blobs = [];
  t.after(() => {
    globalThis.document = originalDocument;
    globalThis.window = originalWindow;
    URL.createObjectURL = originalCreate;
    URL.revokeObjectURL = originalRevoke;
  });
  globalThis.document = {
    body: { append() {} },
    createElement: () => ({ click() {}, remove() {} }),
  };
  globalThis.window = { setTimeout: (callback) => callback() };
  URL.createObjectURL = (blob) => {
    blobs.push(blob);
    return 'blob:test';
  };
  URL.revokeObjectURL = () => {};
  await exportDocument(
    {
      getJSON: () => ({
        type: 'doc',
        content: [{ type: 'image', attrs: { src: reference, alt: 'Biểu đồ' } }],
      }),
    },
    'Ảnh',
    'md',
    { loadImage: async () => 'data:image/png;base64,AAAA' }
  );
  assert.equal(
    await blobs[0].text(),
    '![Biểu đồ](data:image/png;base64,AAAA)\n'
  );
});
