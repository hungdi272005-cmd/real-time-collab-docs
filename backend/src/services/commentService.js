import mongoose from 'mongoose';
import Comment from '../models/Comment.js';
import { createAppError } from '../utils/controllerError.js';
import { resolveActiveTab } from './documentTabService.js';

const text = (value) => {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 2000)
    throw createAppError('Nội dung phải từ 1 đến 2000 ký tự', 400);
  return value.trim();
};
const position = (value) => {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw createAppError('Mốc đoạn văn không hợp lệ', 400);
  const id = (entry) =>
    entry &&
    Number.isSafeInteger(entry.client) &&
    entry.client >= 0 &&
    Number.isSafeInteger(entry.clock) &&
    entry.clock >= 0;
  if (
    !(id(value.type) || value.tname === 'prosemirror') ||
    (value.type != null && !id(value.type)) ||
    (value.item != null && !id(value.item)) ||
    (value.assoc != null && ![-1, 0, 1].includes(value.assoc))
  )
    throw createAppError('Mốc đoạn văn không hợp lệ', 400);
  return {
    ...(value.type
      ? { type: { client: value.type.client, clock: value.type.clock } }
      : { tname: value.tname }),
    ...(value.item
      ? { item: { client: value.item.client, clock: value.item.clock } }
      : {}),
    assoc: value.assoc || 0,
  };
};
// Bình luận thuộc một tab còn hoạt động. tabId bỏ trống = tab mặc định
// (_id = documentId), đúng với dữ liệu và client có từ trước khi có tab.
export const ensureCommentTab = async (workspaceId, documentId, tabId) => {
  if (!mongoose.isValidObjectId(documentId))
    throw createAppError('documentId không hợp lệ', 400);
  const { tab } = await resolveActiveTab(
    workspaceId,
    documentId,
    tabId || documentId
  );
  return tab;
};
const tabFilter = (tab) =>
  String(tab._id) === String(tab.documentId)
    ? { $or: [{ tabId: tab._id }, { tabId: { $exists: false } }] }
    : { tabId: tab._id };
const populated = (query) =>
  query
    .populate('authorId', 'name email')
    .populate('replies.authorId', 'name email');
const response = (comment) => {
  const result = comment.toObject();
  result.replies = result.replies.filter((reply) => !reply.isDeleted);
  return result;
};
export const listComments = async (workspaceId, documentId, before, tabId) => {
  const tab = await ensureCommentTab(workspaceId, documentId, tabId);
  if (before && !mongoose.isValidObjectId(before))
    throw createAppError('Cursor không hợp lệ', 400);
  const comments = await populated(
    Comment.find({
      workspaceId,
      documentId,
      ...tabFilter(tab),
      isDeleted: { $ne: true },
      ...(before ? { _id: { $lt: before } } : {}),
    })
      .sort({ _id: -1 })
      .limit(51)
  );
  const hasMore = comments.length > 50;
  const page = comments.slice(0, 50);
  return {
    comments: page.map(response),
    nextCursor: hasMore ? String(page.at(-1)._id) : null,
  };
};
export const createComment = async (workspaceId, documentId, userId, body) => {
  if (!body || typeof body !== 'object' || Array.isArray(body))
    throw createAppError('Dữ liệu bình luận không hợp lệ', 400);
  const tab = await ensureCommentTab(workspaceId, documentId, body.tabId);
  const comment = await Comment.create({
    workspaceId,
    documentId,
    tabId: tab._id,
    authorId: userId,
    body: text(body.body),
    quote: text(body.quote),
    anchor: {
      from: position(body.anchor?.from),
      to: position(body.anchor?.to),
    },
  });
  return response(await populated(Comment.findById(comment._id)));
};
export const changeComment = async (
  workspaceId,
  documentId,
  commentId,
  userId,
  role,
  action,
  body = {},
  replyId
) => {
  if (!mongoose.isValidObjectId(documentId))
    throw createAppError('documentId không hợp lệ', 400);
  if (
    !mongoose.isValidObjectId(commentId) ||
    (replyId && !mongoose.isValidObjectId(replyId))
  )
    throw createAppError('ID bình luận không hợp lệ', 400);
  const comment = await Comment.findOne({
    _id: commentId,
    workspaceId,
    documentId,
    isDeleted: { $ne: true },
  });
  if (!comment) throw createAppError('Không tìm thấy bình luận', 404);
  // Bình luận của tab đã xóa mềm bị ẩn và không sửa được.
  await ensureCommentTab(workspaceId, documentId, comment.tabId);
  const own = String(comment.authorId) === String(userId);
  let update;
  let filter = { _id: comment._id, isDeleted: { $ne: true } };
  if (action === 'reply') {
    if (comment.isResolved)
      throw createAppError('Hãy mở lại bình luận trước khi trả lời', 409);
    filter = { ...filter, isResolved: false, 'replies.99': { $exists: false } };
    update = {
      $push: { replies: { authorId: userId, body: text(body.body) } },
    };
  } else if (action === 'deleteReply') {
    const reply = comment.replies.id(replyId);
    if (!reply || reply.isDeleted)
      throw createAppError('Không tìm thấy trả lời', 404);
    if (String(reply.authorId) !== String(userId) && role !== 'owner')
      throw createAppError('Không có quyền xóa trả lời', 403);
    filter['replies._id'] = reply._id;
    update = { $set: { 'replies.$.isDeleted': true } };
  } else {
    if (action === 'delete' || Object.hasOwn(body, 'body')) {
      if (!own && !(action === 'delete' && role === 'owner'))
        throw createAppError('Không có quyền sửa/xóa bình luận', 403);
    }
    const changes = {};
    if (action === 'delete') changes.isDeleted = true;
    else {
      if (Object.hasOwn(body, 'body')) changes.body = text(body.body);
      if (Object.hasOwn(body, 'isResolved')) {
        if (typeof body.isResolved !== 'boolean')
          throw createAppError('isResolved phải là boolean', 400);
        if (!own && !['owner', 'editor'].includes(role))
          throw createAppError('Không có quyền giải quyết bình luận', 403);
        changes.isResolved = body.isResolved;
        changes.resolvedBy = body.isResolved ? userId : null;
      }
      if (!Object.keys(changes).length)
        throw createAppError('Không có thay đổi hợp lệ', 400);
    }
    update = { $set: changes };
  }
  const changed = await populated(
    Comment.findOneAndUpdate(filter, update, { new: true, runValidators: true })
  );
  if (!changed)
    throw createAppError(
      'Bình luận đã thay đổi hoặc đạt tối đa 100 trả lời. Hãy tải lại.',
      409
    );
  return response(changed);
};
