import mongoose from 'mongoose';

const documentImageSchema = new mongoose.Schema(
  {
    workspaceId: { type: mongoose.Schema.Types.ObjectId, required: true },
    documentId: { type: mongoose.Schema.Types.ObjectId, required: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, required: true },
    contentType: { type: String, required: true },
    data: { type: Buffer, required: true },
  },
  { timestamps: true }
);

documentImageSchema.index({ workspaceId: 1, documentId: 1 });

export default mongoose.model('DocumentImage', documentImageSchema);
