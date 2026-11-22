import mongoose from 'mongoose';

const replySchema = new mongoose.Schema(
  {
    authorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    body: { type: String, required: true, maxlength: 2000 },
    isDeleted: { type: Boolean, default: false },
  },
  { timestamps: true }
);
const commentSchema = new mongoose.Schema(
  {
    workspaceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Workspace',
      required: true,
    },
    documentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Document',
      required: true,
    },
    // Mốc bình luận là vị trí Yjs, chỉ có nghĩa trong đúng tab đã tạo nó.
    // Bình luận cũ chưa có tabId thuộc tab mặc định (_id = documentId).
    tabId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DocumentTab',
    },
    authorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    body: { type: String, required: true, maxlength: 2000 },
    anchor: { type: mongoose.Schema.Types.Mixed, required: true },
    quote: { type: String, required: true, maxlength: 2000 },
    isResolved: { type: Boolean, default: false },
    resolvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    isDeleted: { type: Boolean, default: false },
    replies: [replySchema],
  },
  { timestamps: true }
);
commentSchema.index({ documentId: 1, isDeleted: 1, _id: -1 });
commentSchema.index({ tabId: 1, isDeleted: 1, _id: -1 });
export default mongoose.model('Comment', commentSchema);
