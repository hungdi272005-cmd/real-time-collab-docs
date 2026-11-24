import assert from 'node:assert/strict';
import test from 'node:test';
import { Schema } from '@tiptap/pm/model';
import { findTextMatches } from '../src/pages/Editor/searchUtils.js';

const schema = new Schema({
  nodes: {
    doc: { content: 'paragraph+' },
    paragraph: { content: 'inline*', group: 'block' },
    text: { group: 'inline' },
  },
  marks: { bold: {} },
});

test('search finds Vietnamese text across marks without spanning paragraphs', () => {
  const document = schema.node('doc', null, [
    schema.node('paragraph', null, [
      schema.text('Xin ch'),
      schema.text('ào', [schema.mark('bold')]),
      schema.text(' bạn. Chào lần nữa.'),
    ]),
    schema.node('paragraph', null, [schema.text('Chào ở đoạn hai.')]),
  ]);

  const matches = findTextMatches(document, 'CHÀO');
  assert.equal(matches.length, 3);
  assert.deepEqual(
    matches.map(({ from, to }) => document.textBetween(from, to)),
    ['chào', 'Chào', 'Chào']
  );
  assert.deepEqual(findTextMatches(document, 'nữa.Chào'), []);
  assert.deepEqual(findTextMatches(document, '  '), []);
});
