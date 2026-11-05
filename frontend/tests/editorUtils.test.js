import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeLink,
  countText,
  createDocumentStatsSelector,
} from '../src/pages/Editor/editorUtils.js';

test('normalizes supported links and rejects executable or malformed URLs', () => {
  assert.equal(normalizeLink('example.com/docs'), 'https://example.com/docs');
  assert.equal(
    normalizeLink(' https://example.com/a?q=1 '),
    'https://example.com/a?q=1'
  );
  assert.equal(
    normalizeLink('mailto:editor@example.com'),
    'mailto:editor@example.com'
  );
  for (const value of [
    '',
    'javascript:alert(1)',
    'data:text/html,test',
    'file:///tmp/file',
    'vbscript:test',
    'java\nscript:alert(1)',
    'https://exa mple.com',
    'http://',
  ]) {
    assert.equal(normalizeLink(value), null, value);
  }
});

test('counts Vietnamese text, blank content and mixed whitespace', () => {
  assert.deepEqual(countText(' \n\t '), { words: 0, characters: 0 });
  assert.deepEqual(countText('  Xin chào\nnhóm\tSyncDoc  '), {
    words: 4,
    characters: 'Xin chào\nnhóm\tSyncDoc'.length,
  });
});

test('moving the selection does not rescan content; document changes refresh the count', () => {
  let reads = 0;
  let text = 'Một tài liệu';
  const editor = {
    state: { doc: {} },
    getText: () => {
      reads += 1;
      return text;
    },
  };
  const select = createDocumentStatsSelector();
  assert.deepEqual(select({ editor: null }), { words: 0, characters: 0 });
  const original = select({ editor });
  for (let index = 0; index < 100; index += 1) {
    editor.state.selection = { from: index, to: index };
    assert.strictEqual(select({ editor }), original);
  }
  assert.equal(reads, 1);
  editor.state.doc = {};
  text = 'Nội dung đã cập nhật';
  assert.deepEqual(select({ editor }), { words: 5, characters: text.length });
  assert.equal(reads, 2);
});
