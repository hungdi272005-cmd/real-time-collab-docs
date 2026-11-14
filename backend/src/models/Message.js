import mongoose from 'mongoose';

const messageSchema = new mongoose.Schema(
  {
    workspaceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Workspace',
      required: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    content: { type: String, required: true },
    // Mã do client sinh cho mỗi lần gửi. Gửi lại cùng mã (mất mạng, bấm hai lần)
    // không tạo thêm tin nhắn.
    clientId: { type: String },
  },
  { timestamps: true }
);

// Phân trang lịch sử theo _id trong từng workspace.
messageSchema.index({ workspaceId: 1, _id: -1 });
messageSchema.index(
  { workspaceId: 1, userId: 1, clientId: 1 },
  { unique: true, partialFilterExpression: { clientId: { $type: 'string' } } }
);

export default mongoose.model('Message', messageSchema);
