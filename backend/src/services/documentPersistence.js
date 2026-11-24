import { createRequire } from 'node:module';
import Document from '../models/Document.js';
import DocumentTab from '../models/DocumentTab.js';
import DocumentState from '../models/DocumentState.js';
import DocumentUpdate from '../models/DocumentUpdate.js';
import { editorSchema } from '../utils/editorSchema.js';
import { ensureDocumentTabs } from './documentTabService.js';

const require = createRequire(import.meta.url);
const Y = require('yjs');
const {
  prosemirrorJSONToYDoc,
  yDocToProsemirrorJSON,
} = require('y-prosemirror');
const encoding = require('lib0/encoding');
export const PERSISTENCE_MESSAGE = 4;
const RESTORE_ORIGIN = Symbol('mongo-restore');
const EMPTY_CONTENT = { type: 'doc', content: [{ type: 'paragraph' }] };

// Tab mặc định (_id = documentId) còn đọc được bản ghi Yjs cũ chưa có tabId,
// nên server vẫn đúng kể cả khi migration chưa chạy xong.
export const tabStorageFilter = (tabId, isDefault) =>
  isDefault
    ? {
        $or: [{ tabId }, { documentId: tabId, tabId: { $exists: false } }],
      }
    : { tabId };

// Tab đang hoạt động thuộc tài liệu đang hoạt động. Tài liệu cũ chưa có tab
// được tạo tab mặc định ngay tại đây.
const loadTab = async (tabId) => {
  let tab = await DocumentTab.findById(tabId).select(
    'documentId content isDeleted'
  );
  if (!tab) {
    const legacy = await Document.findOne({
      _id: tabId,
      isDeleted: { $ne: true },
    });
    if (legacy) {
      await ensureDocumentTabs(legacy);
      tab = await DocumentTab.findById(tabId).select(
        'documentId content isDeleted'
      );
    }
  }
  if (!tab || tab.isDeleted)
    throw new Error('Document tab does not exist or has been deleted');
  const document = await Document.findOne({
    _id: tab.documentId,
    isDeleted: { $ne: true },
  }).select('content');
  if (!document) throw new Error('Document does not exist or has been deleted');
  return { tab, document, isDefault: String(tab._id) === String(document._id) };
};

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
  onError = (error, tabId) =>
    console.error(`Document persistence failed (tab ${tabId}):`, error),
} = {}) => {
  const rooms = new Map();

  const publish = (state, status, checkpoint = state.status.checkpoint) => {
    state.status = { version: 1, status, checkpoint, updatedAt: Date.now() };
    const message = encodePersistenceMessage(state.status);
    state.ydoc.conns?.forEach((_clients, socket) => send(socket, message));
    onStatus(state.tabId, state.status);
  };

  const schedule = (state, delay) => {
    if (state.timer || !rooms.has(state.tabId)) return;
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
    rooms.delete(state.tabId);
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
          tabId: state.tabId,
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
          state.storageFilter,
          { documentId: state.documentId, tabId: state.tabId, snapshot },
          { upsert: true }
        );
        const projection = await DocumentTab.updateOne(
          { _id: state.tabId },
          { content }
        );
        if (projection.matchedCount !== 1)
          throw new Error('Document tab disappeared while saving content');
        // Tab mặc định vẫn ghi Document.content cho các chỗ đọc kiểu cũ.
        if (state.isDefault) {
          const legacy = await Document.updateOne(
            { _id: state.documentId },
            { content }
          );
          if (legacy.matchedCount !== 1)
            throw new Error('Document disappeared while saving content');
        }
        // Never discard the update log until BOTH snapshot and JSON projection are durable.
        // The single writer per room prevents later batches from being included in this delete.
        if (cutoff)
          await DocumentUpdate.deleteMany({
            ...state.storageFilter,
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
      onError(error, state.tabId);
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

  // Mỗi tab là một phòng Yjs. Với tài liệu cũ, tabId = documentId.
  const bind = async (rawTabId, ydoc) => {
    const tabId = String(rawTabId).toLowerCase();
    const previous = rooms.get(tabId);
    if (previous?.closing) await previous.closePromise;
    else if (previous) {
      if (previous.ydoc !== ydoc)
        throw new Error('Document already has an active persistence writer');
      return;
    }
    const { tab, document, isDefault } = await loadTab(tabId);
    const documentId = String(document._id);
    const storageFilter = tabStorageFilter(tab._id, isDefault);
    const [snapshot, updates] = await Promise.all([
      DocumentState.findOne(storageFilter).select('snapshot'),
      DocumentUpdate.find(storageFilter)
        .sort({ createdAt: 1, _id: 1 })
        .select('_id updateData'),
    ]);
    if (snapshot) Y.applyUpdate(ydoc, snapshot.snapshot, RESTORE_ORIGIN);
    for (const update of updates)
      Y.applyUpdate(ydoc, update.updateData, RESTORE_ORIGIN);
    if (!snapshot && updates.length === 0) {
      const initial = prosemirrorJSONToYDoc(
        editorSchema,
        tab.content || (isDefault && document.content) || EMPTY_CONTENT,
        'prosemirror'
      );
      try {
        const update = Y.encodeStateAsUpdate(initial);
        Y.applyUpdate(ydoc, update, RESTORE_ORIGIN);
        updates.push(
          await DocumentUpdate.create({
            documentId,
            tabId,
            updateData: Buffer.from(update),
          })
        );
      } finally {
        initial.destroy();
      }
    }
    const state = {
      documentId,
      tabId,
      isDefault,
      storageFilter,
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
    rooms.set(tabId, state);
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

  const close = (rawTabId) => {
    const state = rooms.get(String(rawTabId).toLowerCase());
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
    sendStatus: (rawTabId, socket) => {
      const state = rooms.get(String(rawTabId).toLowerCase());
      if (state) send(socket, encodePersistenceMessage(state.status));
    },
    flushNow: (rawTabId) => {
      const state = rooms.get(String(rawTabId).toLowerCase());
      if (!state) return Promise.resolve();
      clearTimeout(state.timer);
      state.timer = null;
      return flush(state);
    },
  };
};
