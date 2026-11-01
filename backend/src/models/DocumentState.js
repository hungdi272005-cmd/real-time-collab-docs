import mongoose from 'mongoose';

const documentStateSchema = new mongoose.Schema(
  {
    documentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Document',
      required: true,
      unique: true,
    },
    snapshot: { type: Buffer, required: true }, // Toàn bộ Yjs state đã gộp
  },
  { timestamps: true }
);

export default mongoose.model('DocumentState', documentStateSchema);
