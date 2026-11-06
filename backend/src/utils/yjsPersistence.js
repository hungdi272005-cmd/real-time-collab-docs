import { createRequire } from 'node:module';
import Document from '../models/Document.js';
import DocumentState from '../models/DocumentState.js';
import DocumentUpdate from '../models/DocumentUpdate.js';
import { editorSchema } from './editorSchema.js';

const require = createRequire(import.meta.url);
const Y = require('yjs');
const {
  prosemirrorJSONToYDoc,
  yDocToProsemirrorJSON,
} = require('y-prosemirror');

export const RESTORE_ORIGIN = Symbol('mongo-restore');
const EMPTY_TIPTAP_DOCUMENT = {
  type: 'doc',
  content: [{ type: 'paragraph' }],
};

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export const withRetry = async (operation, { attempts, baseDelay }) => {
  let lastError;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (attempt < attempts - 1) await wait(baseDelay * 2 ** attempt);
    }
  }
  throw lastError;
};

/**
 * Lưu Yjs vào MongoDB mà không làm mất nội dung khi DB lỗi tạm thời:
 * - Mỗi update được ghi lại vài lần trước khi coi là lỗi.
 * - Khi đang lỗi, bỏ qua từng update lẻ và định kỳ ghi toàn bộ state
 *   (update Yjs gộp được và idempotent nên ghi trùng không sao).
 * - Nếu phòng đóng mà vẫn không lưu được, giữ state trong RAM, áp lại khi
 *   phòng mở lại và tiếp tục thử lưu.
 * onStatusChange(documentId, 'saved' | 'error') chỉ được gọi khi đổi trạng thái.
 */
export const createYjsPersistence = ({
  onStatusChange = () => {},
  retryAttempts = 3,
  retryBaseDelay = 200,
  recoveryInterval = 5000,
  logger = console,
} = {}) => {
  const retry = { attempts: retryAttempts, baseDelay: retryBaseDelay };
  const queues = new Map();
  const compactions = new Map();
  // documentId -> { getState: () => Uint8Array, timer }
  const pending = new Map();

  const enqueue = (documentId, task) => {
    const next = (queues.get(documentId) || Promise.resolve())
      .then(task)
      .catch((error) => {
        logger.error(`Yjs persistence task failed for ${documentId}:`, error);
      });
    queues.set(documentId, next);
    return next;
  };

  const scheduleRecovery = (documentId) => {
    const entry = pending.get(documentId);
    if (!entry || entry.timer) return;
    entry.timer = setTimeout(() => {
      entry.timer = null;
      enqueue(documentId, () => recover(documentId));
    }, recoveryInterval);
    entry.timer.unref?.();
  };

  const markFailed = (documentId, getState) => {
    const entry = pending.get(documentId);
    if (entry) {
      entry.getState = getState;
    } else {
      pending.set(documentId, { getState, timer: null });
      onStatusChange(documentId, 'error');
    }
    scheduleRecovery(documentId);
  };

  const recover = async (documentId) => {
    const entry = pending.get(documentId);
    if (!entry) return;
    try {
      await DocumentUpdate.create({
        documentId,
        updateData: Buffer.from(entry.getState()),
      });
    } catch (error) {
      logger.error(`Still unable to save document ${documentId}:`, error);
      scheduleRecovery(documentId);
      return;
    }
    if (pending.get(documentId) !== entry) return;
    clearTimeout(entry.timer);
    pending.delete(documentId);
    onStatusChange(documentId, 'saved');
  };

  const loadFromDatabase = async (ydoc, documentId) => {
    const document = await Document.findOne({
      _id: documentId,
      isDeleted: { $ne: true },
    }).select('content');
    if (!document) {
      throw new Error('Document does not exist or has been deleted');
    }

    const [state, updates] = await Promise.all([
      DocumentState.findOne({ documentId }).select('snapshot'),
      DocumentUpdate.find({ documentId })
        .sort({ createdAt: 1, _id: 1 })
        .select('updateData'),
    ]);

    if (state || updates.length > 0) {
      if (state) Y.applyUpdate(ydoc, state.snapshot, RESTORE_ORIGIN);
      for (const { updateData } of updates) {
        Y.applyUpdate(ydoc, updateData, RESTORE_ORIGIN);
      }
      return;
    }

    const initialYDoc = prosemirrorJSONToYDoc(
      editorSchema,
      document.content || EMPTY_TIPTAP_DOCUMENT,
      'prosemirror'
    );
    try {
      const initialUpdate = Y.encodeStateAsUpdate(initialYDoc);
      Y.applyUpdate(ydoc, initialUpdate, RESTORE_ORIGIN);
      await DocumentUpdate.create({
        documentId,
        updateData: Buffer.from(initialUpdate),
      });
    } finally {
      initialYDoc.destroy();
    }
  };

  const initialize = async (ydoc, documentId) => {
    // Phòng vừa đóng có thể đang gộp update; đọc lúc đó sẽ thiếu dữ liệu.
    await compactions.get(documentId);
    await loadFromDatabase(ydoc, documentId);

    // Nội dung chưa lưu được từ lần mở phòng trước vẫn còn trong RAM.
    const unsaved = pending.get(documentId);
    if (unsaved) {
      Y.applyUpdate(ydoc, unsaved.getState(), RESTORE_ORIGIN);
      unsaved.getState = () => Y.encodeStateAsUpdate(ydoc);
    }

    ydoc.on('update', (update, origin) => {
      if (origin === RESTORE_ORIGIN) return;
      enqueue(documentId, async () => {
        // Đang lỗi: lần phục hồi tới sẽ ghi toàn bộ state, gồm cả update này.
        if (pending.has(documentId)) return;
        try {
          await withRetry(
            () =>
              DocumentUpdate.create({
                documentId,
                updateData: Buffer.from(update),
              }),
            retry
          );
        } catch (error) {
          logger.error(`Failed to persist update for ${documentId}:`, error);
          markFailed(documentId, () => Y.encodeStateAsUpdate(ydoc));
        }
      });
    });
  };

  // Gộp snapshot cũ và các update đã lưu thành một snapshot mới, rồi xoá các update đó.
  const compactOnce = async (documentId, ydoc) => {
    const lastUpdate = await DocumentUpdate.findOne({ documentId })
      .sort({ _id: -1 })
      .select('_id');
    if (!lastUpdate && !pending.has(documentId)) return;

    await DocumentState.updateOne(
      { documentId },
      { snapshot: Buffer.from(Y.encodeStateAsUpdate(ydoc)) },
      { upsert: true }
    );
    if (lastUpdate) {
      await DocumentUpdate.deleteMany({
        documentId,
        _id: { $lte: lastUpdate._id },
      });
    }
    await Document.updateOne(
      { _id: documentId },
      { content: yDocToProsemirrorJSON(ydoc, 'prosemirror') }
    );
  };

  const compactDocument = async (documentId, ydoc) => {
    await queues.get(documentId);
    queues.delete(documentId);
    const entry = pending.get(documentId);
    if (entry) {
      clearTimeout(entry.timer);
      entry.timer = null;
    }

    try {
      await withRetry(() => compactOnce(documentId, ydoc), retry);
    } catch (error) {
      logger.error(`Failed to compact document ${documentId}:`, error);
      // ydoc sắp bị huỷ: giữ bản sao state để không mất nội dung.
      const state = Y.encodeStateAsUpdate(ydoc);
      markFailed(documentId, () => state);
      return;
    }

    const current = pending.get(documentId);
    if (current) {
      pending.delete(documentId);
      onStatusChange(documentId, 'saved');
    }
  };

  const compact = (documentId, ydoc) => {
    const compaction = compactDocument(documentId, ydoc).finally(() => {
      if (compactions.get(documentId) === compaction) {
        compactions.delete(documentId);
      }
    });
    compactions.set(documentId, compaction);
    return compaction;
  };

  return {
    initialize,
    compact,
    getStatus: (documentId) => (pending.has(documentId) ? 'error' : 'saved'),
    hasUnsaved: () => pending.size > 0,
    flush: () => Promise.allSettled([...compactions.values()]),
  };
};
