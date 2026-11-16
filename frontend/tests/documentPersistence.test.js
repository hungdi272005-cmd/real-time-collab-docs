import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Buffer } from 'node:buffer';
import * as Y from 'yjs';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import {
  createPersistenceTracker,
  PERSISTENCE_MESSAGE,
} from '../src/pages/Editor/documentPersistence.js';

const setup = () => {
  const provider = new EventEmitter();
  provider.wsconnected = true;
  provider.synced = true;
  provider.messageHandlers = [];
  const doc = new Y.Doc();
  doc.getText('text').insert(0, 'Existing content');
  const tracker = createPersistenceTracker(provider, doc);
  const acknowledge = (message = {}) => {
    const encoder = encoding.createEncoder();
    encoding.writeVarString(
      encoder,
      JSON.stringify({
        version: 1,
        status: 'saved',
        checkpoint: Buffer.from(Y.encodeSnapshot(Y.snapshot(doc))).toString(
          'base64'
        ),
        ...message,
      })
    );
    provider.messageHandlers[PERSISTENCE_MESSAGE](
      null,
      decoding.createDecoder(encoding.toUint8Array(encoder))
    );
  };
  return {
    provider,
    doc,
    tracker,
    acknowledge,
    close: () => {
      tracker.destroy();
      doc.destroy();
    },
  };
};

test('a new connection must receive a new server acknowledgement', () => {
  const { provider, tracker, acknowledge, close } = setup();
  try {
    acknowledge();
    assert.equal(tracker.getSnapshot(), 'saved');
    provider.wsconnected = false;
    provider.emit('status', { status: 'disconnected' });
    provider.wsconnected = true;
    provider.synced = true;
    provider.emit('status', { status: 'connected' });
    assert.equal(tracker.getSnapshot(), 'waiting');
    acknowledge();
    assert.equal(tracker.getSnapshot(), 'saved');
  } finally {
    close();
  }
});

test('delete-only edits remain unsaved even though the state vector has not changed', () => {
  const { doc, tracker, acknowledge, close } = setup();
  try {
    acknowledge();
    assert.equal(tracker.getSnapshot(), 'saved');
    const vector = Y.encodeStateVector(doc);
    doc.getText('text').delete(0, 8);
    assert.deepEqual(Y.encodeStateVector(doc), vector);
    assert.equal(tracker.getSnapshot(), 'saving');
    acknowledge();
    assert.equal(tracker.getSnapshot(), 'saved');
  } finally {
    close();
  }
});

test('old acknowledgements do not cover newer edits; forged Awareness is ignored', () => {
  const { provider, doc, tracker, acknowledge, close } = setup();
  try {
    const oldCheckpoint = Buffer.from(
      Y.encodeSnapshot(Y.snapshot(doc))
    ).toString('base64');
    provider.emit('awareness', {
      persistence: { status: 'saved', stateVector: 'fake' },
    });
    assert.equal(tracker.getSnapshot(), 'waiting');
    doc.getText('text').insert(0, 'New ');
    acknowledge({ checkpoint: oldCheckpoint });
    assert.equal(tracker.getSnapshot(), 'saving');
    acknowledge();
    assert.equal(tracker.getSnapshot(), 'saved');
    provider.wsconnected = false;
    provider.emit('status', { status: 'disconnected' });
    assert.equal(tracker.getSnapshot(), 'offline');
  } finally {
    close();
  }
});

test('error recovery and malformed acknowledgements never silently report saved', () => {
  const { provider, tracker, acknowledge, close } = setup();
  try {
    acknowledge({ status: 'error' });
    assert.equal(tracker.getSnapshot(), 'error');
    acknowledge({ checkpoint: 'invalid' });
    assert.equal(tracker.getSnapshot(), 'unverified');
    acknowledge();
    assert.equal(tracker.getSnapshot(), 'saved');
    close();
    assert.equal(provider.listenerCount('status'), 0);
    assert.equal(provider.messageHandlers[PERSISTENCE_MESSAGE], undefined);
  } finally {
    close();
  }
});

test('undo and redo need new persistence acknowledgements too', () => {
  const { doc, tracker, acknowledge, close } = setup();
  const undo = new Y.UndoManager(doc.getText('text'));
  try {
    acknowledge();
    doc.getText('text').insert(0, 'Added ');
    acknowledge();
    undo.undo();
    assert.equal(tracker.getSnapshot(), 'saving');
    acknowledge();
    undo.redo();
    assert.equal(tracker.getSnapshot(), 'saving');
    acknowledge();
    assert.equal(tracker.getSnapshot(), 'saved');
  } finally {
    undo.destroy();
    close();
  }
});
