import mongoose from 'mongoose';

const documentSchema = new mongoose.Schema(
  {
    workspaceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Workspace',
      required: true,
    },
    title: { type: String, required: true, default: 'Untitled Document' },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    content: {
      type: mongoose.Schema.Types.Mixed,
      default: () => ({
        type: 'doc',
        content: [{ type: 'paragraph' }],
      }),
    },
    // Số tab chưa xóa. Chỉ giảm có điều kiện (> 1) nên không bao giờ về 0.
    // null nghĩa là tài liệu cũ chưa khởi tạo tab.
    tabCount: { type: Number, default: null },
    isDeleted: { type: Boolean, default: false },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

documentSchema.index({ workspaceId: 1, isDeleted: 1, updatedAt: -1 });

export default mongoose.model('Document', documentSchema);
