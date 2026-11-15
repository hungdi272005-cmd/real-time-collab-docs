import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeLink,
  countText,
  createDocumentStatsSelector,
  createPresenceUser,
  collectParticipants,
  parseTableSize,
} from '../src/pages/Editor/editorUtils.js';

test('accepts table sizes only as whole numbers within the limit', () => {
  assert.equal(parseTableSize('3', 10), 3);
  assert.equal(parseTableSize(' 10 ', 10), 10);
  assert.equal(parseTableSize(1, 10), 1);
  for (const value of ['', '0', '11', '-2', '2.5', '1e1', 'abc', null])
    assert.equal(parseTableSize(value, 10), null);
});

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

test('presence identity uses the account id returned by the login API', () => {
  const account = { id: 'a1', name: 'An', email: 'an@example.com' };
  const presence = createPresenceUser(account);

  assert.equal(presence.id, 'a1');
  assert.equal(presence.name, 'An');
  assert.deepEqual(createPresenceUser({ ...account }), presence);
  assert.equal(createPresenceUser({ _id: 'legacy', name: 'An' }).id, 'legacy');
  assert.deepEqual(createPresenceUser(null), {
    id: null,
    name: 'Thành viên',
    color: createPresenceUser(undefined).color,
  });
});

test('one account open in several tabs counts as one participant', () => {
  const an = createPresenceUser({ id: 'a1', name: 'An' });
  const binh = createPresenceUser({ id: 'b2', name: 'Bình' });
  const states = new Map([
    [1, { user: an }],
    [2, { user: an }],
    [3, { user: binh }],
    [4, { cursor: {} }],
    [5, { user: { id: null, name: 'Khách' } }],
    [6, { user: { id: null, name: 'Khách' } }],
  ]);

  const participants = collectParticipants(states);

  assert.deepEqual(
    participants.map(({ clientId, name }) => [clientId, name]),
    [
      [1, 'An'],
      [3, 'Bình'],
      [5, 'Khách'],
      [6, 'Khách'],
    ]
  );
});
