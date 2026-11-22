import Comment from '../models/Comment.js';
import Document from '../models/Document.js';
import DocumentState from '../models/DocumentState.js';
import DocumentUpdate from '../models/DocumentUpdate.js';
import { ensureDocumentTabs } from '../services/documentTabService.js';

// Chuyển dữ liệu có từ trước khi có tab sang tab mặc định (_id = documentId).
// Không chép hay dựng lại dữ liệu Yjs: chỉ gắn tabId = documentId, nên mốc
// bình luận (Y.RelativePosition) vẫn trỏ đúng. Chạy lại nhiều lần vẫn an toàn.
export const migrateDocumentTabs = async ({ log = console.log } = {}) => {
  const backfill = [{ $set: { tabId: '$documentId' } }];
  const missing = { tabId: { $exists: false } };
  const [states, updates, comments] = await Promise.all([
    DocumentState.updateMany(missing, backfill),
    DocumentUpdate.updateMany(missing, backfill),
    Comment.updateMany(missing, backfill),
  ]);
  // Bỏ index unique cũ trên DocumentState.documentId: một tài liệu giờ có
  // nhiều trạng thái Yjs (mỗi tab một bản). Phải chạy SAU khi đã gắn tabId.
  await DocumentState.syncIndexes();
  await Promise.all([DocumentUpdate.init(), Comment.init()]);

  let documents = 0;
  const cursor = Document.find({ tabCount: null }).cursor();
  for await (const document of cursor) {
    await ensureDocumentTabs(document);
    documents += 1;
  }
  const changed =
    states.modifiedCount +
    updates.modifiedCount +
    comments.modifiedCount +
    documents;
  if (changed)
    log(
      `Document tabs migration: ${documents} documents, ${states.modifiedCount} states, ${updates.modifiedCount} update batches, ${comments.modifiedCount} comments`
    );
  return {
    documents,
    states: states.modifiedCount,
    updates: updates.modifiedCount,
    comments: comments.modifiedCount,
  };
};
