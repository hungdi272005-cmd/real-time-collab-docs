import mongoose from 'mongoose';

// Mỗi tab là một phòng Yjs riêng. Tab mặc định của tài liệu cũ dùng chính
// _id của tài liệu, nhờ vậy DocumentState/DocumentUpdate và mốc bình luận cũ
// vẫn trỏ đúng mà không phải chép lại dữ liệu nhị phân.
const documentTabSchema = new mongoose.Schema(
  {
    documentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Document',
      required: true,
    },
    workspaceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Workspace',
      required: true,
    },
    title: { type: String, required: true, trim: true, maxlength: 100 },
    // Khóa phân số: chèn giữa hai tab chỉ cần ghi một bản ghi.
    order: { type: String, required: true },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    // Bản JSON chỉ để đọc nhanh; nguồn sự thật là trạng thái Yjs.
    content: { type: mongoose.Schema.Types.Mixed, default: null },
    isDeleted: { type: Boolean, default: false },
    deletedAt: { type: Date, default: null },
    deletedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  { timestamps: true }
);

documentTabSchema.index({ documentId: 1, isDeleted: 1, order: 1 });

export const isDefaultTab = (tab) =>
  String(tab._id ?? tab) === String(tab.documentId ?? '');

export default mongoose.model('DocumentTab', documentTabSchema);
