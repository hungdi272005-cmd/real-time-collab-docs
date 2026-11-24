import mongoose from 'mongoose';

const documentStateSchema = new mongoose.Schema(
  {
    documentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Document',
      required: true,
      index: true,
    },
    // Mỗi tab có một trạng thái Yjs riêng.
    tabId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DocumentTab',
      required: true,
    },
    snapshot: { type: Buffer, required: true }, // Toàn bộ Yjs state đã gộp
  },
  { timestamps: true }
);

// Partial: dữ liệu cũ chưa có tabId không chặn việc tạo index trước khi migrate.
documentStateSchema.index(
  { tabId: 1 },
  { unique: true, partialFilterExpression: { tabId: { $type: 'objectId' } } }
);

export default mongoose.model('DocumentState', documentStateSchema);
