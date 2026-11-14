import mongoose from 'mongoose';
import Message from '../models/Message.js';
import WorkspaceMember from '../models/WorkspaceMember.js';
import { createAppError } from '../utils/controllerError.js';

export const MAX_MESSAGE_LENGTH = 2000;
export const DEFAULT_PAGE_SIZE = 30;
export const MAX_PAGE_SIZE = 100;
const CLIENT_ID_PATTERN = /^[\w-]{8,64}$/;

const toMessageResponse = (message) => ({
  id: String(message._id),
  workspaceId: String(message.workspaceId),
  user: message.userId?._id
    ? { id: String(message.userId._id), name: message.userId.name }
    : null,
  content: message.content,
  clientId: message.clientId,
  createdAt: message.createdAt,
});

// Trả về tập userId (chuỗi) còn là thành viên đang hoạt động của workspace.
export const getActiveMemberIds = async (workspaceId, userIds) => {
  if (!mongoose.isValidObjectId(workspaceId)) return new Set();
  const ids = [...new Set(userIds)].filter(mongoose.isValidObjectId);
  if (ids.length === 0) return new Set();
  const memberships = await WorkspaceMember.find({
    workspaceId,
    userId: { $in: ids },
    isActive: { $ne: false },
  })
    .select('userId')
    .lean();
  return new Set(memberships.map((membership) => String(membership.userId)));
};

export const isActiveMember = async (workspaceId, userId) =>
  (await getActiveMemberIds(workspaceId, [userId])).has(String(userId));

const parseLimit = (value) => {
  if (value === undefined) return DEFAULT_PAGE_SIZE;
  const limit = Number(value);
  if (!Number.isInteger(limit) || limit < 1) {
    throw createAppError('limit phải là số nguyên dương', 400);
  }
  return Math.min(limit, MAX_PAGE_SIZE);
};

const parseCursor = (value, name) => {
  if (value === undefined) return null;
  // Chỉ nhận chuỗi, để toán tử truy vấn không lọt vào MongoDB.
  if (typeof value !== 'string' || !mongoose.isValidObjectId(value)) {
    throw createAppError(`${name} không hợp lệ`, 400);
  }
  return new mongoose.Types.ObjectId(value);
};

// Không có con trỏ: trang mới nhất. `before`: các tin cũ hơn. `after`: các tin
// mới hơn (dùng để bù tin bị lỡ sau khi mất mạng). Luôn trả theo thứ tự cũ -> mới.
export const listMessages = async (workspaceId, query = {}) => {
  const limit = parseLimit(query.limit);
  const before = parseCursor(query.before, 'before');
  const after = parseCursor(query.after, 'after');
  if (before && after) {
    throw createAppError('Chỉ dùng một trong hai tham số before, after', 400);
  }

  const filter = { workspaceId };
  if (before) filter._id = { $lt: before };
  if (after) filter._id = { $gt: after };

  const found = await Message.find(filter)
    .sort({ _id: after ? 1 : -1 })
    .limit(limit + 1)
    .populate('userId', 'name')
    .lean();
  const hasMore = found.length > limit;
  const page = found.slice(0, limit);
  if (!after) page.reverse();

  return { messages: page.map(toMessageResponse), hasMore };
};

export const validateMessageInput = ({ content, clientId }) => {
  if (typeof content !== 'string' || !content.trim()) {
    throw createAppError('Nội dung tin nhắn không được để trống', 400);
  }
  const trimmed = content.trim();
  if (trimmed.length > MAX_MESSAGE_LENGTH) {
    throw createAppError(
      `Tin nhắn không được dài quá ${MAX_MESSAGE_LENGTH} ký tự`,
      400
    );
  }
  if (typeof clientId !== 'string' || !CLIENT_ID_PATTERN.test(clientId)) {
    throw createAppError('clientId không hợp lệ', 400);
  }
  return { content: trimmed, clientId };
};

// Người gọi phải kiểm tra membership trước. Trả về tin đã lưu; `duplicate` là
// true khi clientId này đã được lưu từ lần gửi trước.
export const createMessage = async ({
  workspaceId,
  userId,
  content,
  clientId,
}) => {
  const input = validateMessageInput({ content, clientId });
  const key = { workspaceId, userId, clientId: input.clientId };
  let message;
  let duplicate = false;
  try {
    message = await Message.create({ ...key, content: input.content });
  } catch (error) {
    if (error.code !== 11000) throw error;
    duplicate = true;
    message = await Message.findOne(key);
    if (!message) throw error;
  }
  await message.populate('userId', 'name');
  return { message: toMessageResponse(message), duplicate };
};
