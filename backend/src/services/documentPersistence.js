import { createRequire } from 'node:module';
import Document from '../models/Document.js';
import DocumentState from '../models/DocumentState.js';
import DocumentUpdate from '../models/DocumentUpdate.js';
import { editorSchema } from '../utils/editorSchema.js';

const require = createRequire(import.meta.url);
const Y = require('yjs');
const {
  prosemirrorJSONToYDoc,
  yDocToProsemirrorJSON,
} = require('y-prosemirror');
const encoding = require('lib0/encoding');
export const PERSISTENCE_MESSAGE = 4;
const RESTORE_ORIGIN = Symbol('mongo-restore');

export const encodePersistenceMessage = (status) => {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, PERSISTENCE_MESSAGE);
  encoding.writeVarString(encoder, JSON.stringify(status));
  return encoding.toUint8Array(encoder);
};

const send = (socket, message) => {
  if (socket.readyState === 1)
    socket.send(message, (error) => {
      if (error) socket.terminate();
    });
};

export const createDocumentPersistence = ({
  batchDelayMs = 100,
  retryDelayMs = 1000,
  maxRetryDelayMs = 10000,
  snapshotIntervalMs = 30000,
  snapshotUpdateLimit = 100,
  onStatus = () => {},
  onError = (error, documentId) =>
    console.error(`Document persistence failed (${documentId}):`, error),
} = {}) => {
  const rooms = new Map();

  const publish = (state, status, checkpoint = state.status.checkpoint) => {
    state.status = { version: 1, status, checkpoint, updatedAt: Date.now() };
    const message = encodePersistenceMessage(state.status);
    state.ydoc.conns?.forEach((_clients, socket) => send(socket, message));
    onStatus(state.documentId, state.status);
  };

  const schedule = (state, delay) => {
    if (state.timer || !rooms.has(state.documentId)) return;
    state.timer = setTimeout(() => {
      state.timer = null;
      void flush(state);
    }, delay);
    state.timer.unref?.();
  };

  const release = (state) => {
    clearTimeout(state.timer);
    clearInterval(state.interval);
    state.ydoc.off('update', state.onUpdate);
    rooms.delete(state.documentId);
  };

  const run = async (state) => {
    const batch = state.pending.splice(0);
    const compact =
      state.closing ||
      state.snapshotDue ||
      state.updatesSinceSnapshot + batch.length >= snapshotUpdateLimit;
    if (!batch.length && !compact) return;
    let batchStored = batch.length === 0;
    let failed = false;
    try {
      // Capture state, delete-set and projection together BEFORE any asynchronous write.
      // Incoming edits during MongoDB I/O belong to the next batch.
      const checkpoint = Buffer.from(
        Y.encodeSnapshot(Y.snapshot(state.ydoc))
      ).toString('base64');
      const snapshot = compact
        ? Buffer.from(Y.encodeStateAsUpdate(state.ydoc))
        : null;
      const content = compact
        ? yDocToProsemirrorJSON(state.ydoc, 'prosemirror')
        : null;
      state.snapshotDue = false;
      if (batch.length) {
        const update = await DocumentUpdate.create({
          documentId: state.documentId,
          updateData: Buffer.from(Y.mergeUpdates(batch)),
        });
        state.lastUpdateId = update._id;
        state.updatesSinceSnapshot += batch.length;
        batchStored = true;
        publish(state, 'saved', checkpoint);
      }
      if (compact) {
        const cutoff = state.lastUpdateId;
        await DocumentState.updateOne(
          { documentId: state.documentId },
          { snapshot },
          { upsert: true }
        );
        const projection = await Document.updateOne(
          { _id: state.documentId },
          { content }
        );
        if (projection.matchedCount !== 1)
          throw new Error('Document disappeared while saving content');
        // Never discard the update log until BOTH snapshot and JSON projection are durable.
        // The single writer per room prevents later batches from being included in this delete.
        if (cutoff)
          await DocumentUpdate.deleteMany({
            documentId: state.documentId,
            _id: { $lte: cutoff },
          });
        state.updatesSinceSnapshot = 0;
        publish(state, 'saved', checkpoint);
      }
      state.retries = 0;
    } catch (error) {
      failed = true;
      if (!batchStored) state.pending.unshift(...batch);
      if (compact) state.snapshotDue = true;
      state.retries += 1;
      publish(state, 'error');
      onError(error, state.documentId);
    } finally {
      if (
        !failed &&
        compact &&
        state.closing &&
        state.pending.length === 0 &&
        !state.snapshotDue
      ) {
        release(state);
        state.resolveClose();
      } else if (failed) {
        schedule(
          state,
          Math.min(
            retryDelayMs * 2 ** Math.min(state.retries - 1, 10),
            maxRetryDelayMs
          )
        );
      } else if (state.pending.length || state.snapshotDue || state.closing) {
        schedule(state, state.closing ? 0 : batchDelayMs);
      }
    }
  };

  const flush = (state) => {
    if (state.running) return state.running;
    state.running = run(state).finally(() => {
      state.running = null;
    });
    return state.running;
  };

  const bind = async (documentId, ydoc) => {
    const previous = rooms.get(documentId);
    if (previous?.closing) await previous.closePromise;
    else if (previous) {
      if (previous.ydoc !== ydoc)
        throw new Error('Document already has an active persistence writer');
      return;
    }
    const document = await Document.findOne({
      _id: documentId,
      isDeleted: { $ne: true },
    }).select('content');
    if (!document)
      throw new Error('Document does not exist or has been deleted');
    const [snapshot, updates] = await Promise.all([
      DocumentState.findOne({ documentId }).select('snapshot'),
      DocumentUpdate.find({ documentId })
        .sort({ createdAt: 1, _id: 1 })
        .select('_id updateData'),
    ]);
    if (snapshot) Y.applyUpdate(ydoc, snapshot.snapshot, RESTORE_ORIGIN);
    for (const update of updates)
      Y.applyUpdate(ydoc, update.updateData, RESTORE_ORIGIN);
    if (!snapshot && updates.length === 0) {
      const initial = prosemirrorJSONToYDoc(
        editorSchema,
        document.content || { type: 'doc', content: [{ type: 'paragraph' }] },
        'prosemirror'
      );
      try {
        const update = Y.encodeStateAsUpdate(initial);
        Y.applyUpdate(ydoc, update, RESTORE_ORIGIN);
        updates.push(
          await DocumentUpdate.create({
            documentId,
            updateData: Buffer.from(update),
          })
        );
      } finally {
        initial.destroy();
      }
    }
    const state = {
      documentId,
      ydoc,
      pending: [],
      running: null,
      timer: null,
      closing: false,
      closePromise: null,
      resolveClose: null,
      snapshotDue: false,
      updatesSinceSnapshot: updates.length,
      retries: 0,
      lastUpdateId: updates.at(-1)?._id,
      status: { checkpoint: null },
    };
    state.onUpdate = (update, origin) => {
      if (origin === RESTORE_ORIGIN) return;
      state.pending.push(update);
      schedule(state, state.closing ? 0 : batchDelayMs);
    };
    rooms.set(documentId, state);
    ydoc.on('update', state.onUpdate);
    state.interval = setInterval(() => {
      if (state.updatesSinceSnapshot > 0) {
        state.snapshotDue = true;
        schedule(state, 0);
      }
    }, snapshotIntervalMs);
    state.interval.unref?.();
    publish(
      state,
      'saved',
      Buffer.from(Y.encodeSnapshot(Y.snapshot(ydoc))).toString('base64')
    );
  };

  const close = (documentId) => {
    const state = rooms.get(documentId);
    if (!state) return Promise.resolve();
    if (!state.closing) {
      state.closing = true;
      state.closePromise = new Promise((resolve) => {
        state.resolveClose = resolve;
      });
      clearTimeout(state.timer);
      state.timer = null;
      schedule(state, 0);
    }
    return state.closePromise;
  };

  return {
    bind,
    close,
    closeAll: () => Promise.all([...rooms.keys()].map(close)),
    sendStatus: (documentId, socket) => {
      const state = rooms.get(documentId);
      if (state) send(socket, encodePersistenceMessage(state.status));
    },
    flushNow: (documentId) => {
      const state = rooms.get(documentId);
      if (!state) return Promise.resolve();
      clearTimeout(state.timer);
      state.timer = null;
      return flush(state);
    },
  };
};
