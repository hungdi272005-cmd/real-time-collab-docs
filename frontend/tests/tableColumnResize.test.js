import test from 'node:test';
import assert from 'node:assert/strict';
import { resizeColumns } from '../src/pages/Editor/tableColumnResize.js';

const total = (widths) => widths.reduce((sum, width) => sum + width, 0);

test('dragging an inner border trades width with the next column', () => {
  assert.deepEqual(
    resizeColumns([150, 150, 150, 150], 1, 60, 48),
    [150, 210, 90, 150]
  );
  assert.deepEqual(
    resizeColumns([150, 150, 150, 150], 1, -60, 48),
    [150, 90, 210, 150]
  );
});

test('an inner border stops when either neighbour reaches the minimum width', () => {
  assert.deepEqual(
    resizeColumns([150, 150, 150, 150], 0, 500, 48),
    [252, 48, 150, 150]
  );
  assert.deepEqual(
    resizeColumns([150, 150, 150, 150], 0, -500, 48),
    [48, 252, 150, 150]
  );
});

test('the table keeps its total width and its outer border cannot be dragged', () => {
  for (const delta of [-500, -40, 40, 500]) {
    assert.equal(total(resizeColumns([100, 200, 300], 0, delta, 48)), 600);
    assert.deepEqual(
      resizeColumns([100, 200, 300], 2, delta, 48),
      [100, 200, 300]
    );
  }
});
