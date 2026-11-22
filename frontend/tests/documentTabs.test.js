import assert from 'node:assert/strict';
import test from 'node:test';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import {
  afterTabIdForIndex,
  afterTabIdForOffset,
  applyMove,
  dragShiftFor,
  dragTargetIndex,
  listenForTabChanges,
  neighbourAfterDelete,
  pickActiveTab,
  roomNameFor,
  TABS_MESSAGE,
  validateTabTitle,
} from '../src/pages/Editor/documentTabs.js';
import {
  exportFilename,
  toMultiTabMarkdown,
  toMultiTabText,
} from '../src/pages/Editor/documentExport.js';

const tabs = ['a', 'b', 'c', 'd'].map((id) => ({ _id: id, title: id }));
const ids = (list) => list.map((tab) => tab._id);

test('the URL tab is opened; a deleted tab falls back to its neighbour', () => {
  assert.equal(pickActiveTab(tabs, 'c')._id, 'c');
  assert.equal(pickActiveTab(tabs, null)._id, 'a');
  assert.equal(pickActiveTab(tabs, 'missing')._id, 'a');
  assert.equal(pickActiveTab([], 'a'), null);
  const withoutC = tabs.filter((tab) => tab._id !== 'c');
  assert.equal(pickActiveTab(withoutC, 'c', tabs)._id, 'd');
  const withoutD = tabs.filter((tab) => tab._id !== 'd');
  assert.equal(pickActiveTab(withoutD, 'd', tabs)._id, 'c');
  // Cả tab kề sau cũng vừa bị xóa: lấy tab còn lại gần nhất.
  assert.equal(
    pickActiveTab(
      tabs.filter((tab) => !['c', 'd'].includes(tab._id)),
      'c',
      tabs
    )._id,
    'b'
  );
  assert.equal(neighbourAfterDelete(tabs, 'b')._id, 'c');
  assert.equal(neighbourAfterDelete(tabs, 'd')._id, 'c');
  assert.equal(neighbourAfterDelete([tabs[0]], 'a'), null);
});

test('moving computes the tab to place after, or undefined for no-ops', () => {
  assert.equal(afterTabIdForOffset(tabs, 'c', -1), 'a');
  assert.equal(afterTabIdForOffset(tabs, 'b', -1), null);
  assert.equal(afterTabIdForOffset(tabs, 'b', 1), 'c');
  assert.equal(afterTabIdForOffset(tabs, 'a', -1), undefined);
  assert.equal(afterTabIdForOffset(tabs, 'd', 1), undefined);

  assert.deepEqual(ids(applyMove(tabs, 'd', null)), ['d', 'a', 'b', 'c']);
  assert.deepEqual(ids(applyMove(tabs, 'a', 'c')), ['b', 'c', 'a', 'd']);
  assert.deepEqual(ids(applyMove(tabs, 'a', 'gone')), ['b', 'c', 'd', 'a']);
  for (const tab of tabs)
    for (const offset of [-3, -1, 1, 3]) {
      const afterTabId = afterTabIdForOffset(tabs, tab._id, offset);
      if (afterTabId === undefined) continue;
      const moved = ids(applyMove(tabs, tab._id, afterTabId));
      const expected = Math.max(
        0,
        Math.min(tabs.length - 1, ids(tabs).indexOf(tab._id) + offset)
      );
      assert.equal(moved.indexOf(tab._id), expected);
    }
});

test('tab titles and rooms', () => {
  assert.deepEqual(validateTabTitle('  Ngân sách  '), { title: 'Ngân sách' });
  assert.ok(validateTabTitle('   ').error);
  assert.ok(validateTabTitle('x'.repeat(101)).error);
  assert.equal(roomNameFor('doc', 'tab'), 'document:doc:tab:tab');
});

test('tab change notifications are decoded from the Yjs connection', () => {
  const provider = { messageHandlers: [] };
  const previous = () => {};
  provider.messageHandlers[TABS_MESSAGE] = previous;
  const events = [];
  const stop = listenForTabChanges(provider, (event) => events.push(event));
  const deliver = (payload) => {
    const encoder = encoding.createEncoder();
    encoding.writeVarString(encoder, payload);
    provider.messageHandlers[TABS_MESSAGE](
      null,
      decoding.createDecoder(encoding.toUint8Array(encoder))
    );
  };
  deliver(JSON.stringify({ version: 1, deletedTabId: 'b' }));
  deliver(JSON.stringify({ version: 1 }));
  deliver(JSON.stringify({ version: 2 }));
  deliver('not json');
  assert.deepEqual(events, [{ deletedTabId: 'b' }, { deletedTabId: null }]);
  stop();
  assert.equal(provider.messageHandlers[TABS_MESSAGE], previous);
});

const paragraph = (text) => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});

test('multi-tab Markdown and text keep tab order with one heading per tab', () => {
  const sections = [
    { title: 'Mở đầu', content: paragraph('Xin chào') },
    { title: '# Phụ lục *A*', content: paragraph('Bảng số liệu') },
  ];
  assert.equal(
    toMultiTabMarkdown(sections),
    '# Mở đầu\n\nXin chào\n\n# \\# Phụ lục \\*A\\*\n\nBảng số liệu\n'
  );
  assert.equal(
    toMultiTabText(sections),
    'Mở đầu\n======\n\nXin chào\n\n\n# Phụ lục *A*\n=============\n\nBảng số liệu\n'
  );
});

test('export file names include the tab only when exporting one of several', () => {
  assert.equal(
    exportFilename('Kế hoạch', {
      scope: 'tab',
      tabTitle: 'Tab 1',
      tabCount: 1,
    }),
    'Kế hoạch'
  );
  assert.equal(
    exportFilename('Kế hoạch', {
      scope: 'tab',
      tabTitle: 'Ngân sách',
      tabCount: 3,
    }),
    'Kế hoạch - Ngân sách'
  );
  assert.equal(
    exportFilename('Kế hoạch', {
      scope: 'all',
      tabTitle: 'Ngân sách',
      tabCount: 3,
    }),
    'Kế hoạch'
  );
  assert.equal(
    exportFilename('Báo cáo', { scope: 'tab', tabTitle: 'A/B', tabCount: 2 }),
    'Báo cáo - A-B'
  );
});

test('dragging a tab finds its target slot and shifts the others aside', () => {
  // Bốn tab rộng 100px, cách nhau 2px (tâm: 50, 152, 254, 356).
  const rects = [0, 102, 204, 306].map((left) => ({ left, width: 100 }));
  // Chỉ đổi chỗ khi tâm tab đang kéo vượt qua tâm tab kế bên.
  assert.equal(dragTargetIndex(rects, 0, 0), 0);
  assert.equal(dragTargetIndex(rects, 0, 101), 0);
  assert.equal(dragTargetIndex(rects, 0, 103), 1);
  assert.equal(dragTargetIndex(rects, 0, 306), 3);
  assert.equal(dragTargetIndex(rects, 3, -160), 2);
  assert.equal(dragTargetIndex(rects, 3, -210), 1);
  assert.equal(dragTargetIndex(rects, 3, -306), 0);
  // Kéo tab đầu tới cuối: ba tab còn lại trượt trái đúng một ô.
  assert.deepEqual(
    [0, 1, 2, 3].map((index) => dragShiftFor(index, 0, 3, 102)),
    [0, -102, -102, -102]
  );
  // Kéo tab cuối về vị trí 1: tab 1 và 2 trượt phải, tab 0 đứng yên.
  assert.deepEqual(
    [0, 1, 2, 3].map((index) => dragShiftFor(index, 3, 1, 102)),
    [0, 102, 102, 0]
  );
  // Thả đúng vị trí cũ: không tab nào dịch và không gọi API.
  assert.deepEqual(
    [0, 1, 2, 3].map((index) => dragShiftFor(index, 2, 2, 102)),
    [0, 0, 0, 0]
  );
  assert.equal(afterTabIdForIndex(tabs, 'c', 2), undefined);
  // Thứ tự sau khi thả khớp đúng vị trí đích đã hiển thị lúc kéo.
  for (const [from, dx] of [
    [0, 260],
    [3, -200],
    [1, 120],
    [2, -999],
  ]) {
    const target = dragTargetIndex(rects, from, dx);
    const afterTabId = afterTabIdForIndex(tabs, tabs[from]._id, target);
    if (afterTabId === undefined) continue;
    assert.equal(
      ids(applyMove(tabs, tabs[from]._id, afterTabId)).indexOf(tabs[from]._id),
      target
    );
  }
});
