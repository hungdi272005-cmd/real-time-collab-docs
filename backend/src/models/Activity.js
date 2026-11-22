import mongoose from 'mongoose';

const activitySchema = new mongoose.Schema(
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
    action: { type: String, required: true }, // Ví dụ: 'CREATED_DOCUMENT', 'JOINED_WORKSPACE', 'SENT_MESSAGE'
    targetId: { type: mongoose.Schema.Types.ObjectId }, // ID của tài liệu, tab hoặc tin nhắn (nếu có)
    // Với hoạt động trên tab: tài liệu chứa tab đó.
    documentId: { type: mongoose.Schema.Types.ObjectId, default: undefined },
    // Tên đối tượng tại thời điểm thao tác (ví dụ tên tab).
    targetTitle: { type: String, default: undefined },
  },
  { timestamps: true }
);

export default mongoose.model('Activity', activitySchema);
