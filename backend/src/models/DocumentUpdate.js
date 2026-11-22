import mongoose from 'mongoose';

const documentUpdateSchema = new mongoose.Schema(
  {
    documentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Document',
      required: true,
    },
    tabId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DocumentTab',
      required: true,
    },
    updateData: { type: Buffer, required: true }, // Yjs updates are binary data
  },
  { timestamps: true }
);

documentUpdateSchema.index({ documentId: 1, createdAt: 1 });
documentUpdateSchema.index({ tabId: 1, createdAt: 1 });

export default mongoose.model('DocumentUpdate', documentUpdateSchema);
