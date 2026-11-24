import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import Activity from '../models/Activity.js';
import Document from '../models/Document.js';
import { createAppError } from '../utils/controllerError.js';
import {
  createDefaultTab,
  ensureDocumentTabs,
  getTabs,
  resolveActiveTab,
} from './documentTabService.js';

const documentQuery = (workspaceId, documentId) => ({
  _id: documentId,
  workspaceId,
});

const ensureValidDocumentId = (documentId) => {
  if (!mongoose.isValidObjectId(documentId)) {
    throw createAppError('documentId không hợp lệ', 400);
  }
};

const findActiveDocument = async (workspaceId, documentId) => {
  return Document.findOne({
    ...documentQuery(workspaceId, documentId),
    // Vẫn đọc được các document cũ chưa có trường isDeleted.
    isDeleted: { $ne: true },
  });
};

export const getDocuments = async (workspaceId) => {
  return Document.find({
    workspaceId,
    isDeleted: { $ne: true },
  })
    .populate('createdBy', 'name email')
    .sort({ updatedAt: -1 });
};

export const getDocument = async (workspaceId, documentId, role) => {
  ensureValidDocumentId(documentId);

  const document = await findActiveDocument(workspaceId, documentId);
  if (!document) {
    throw createAppError('Không tìm thấy tài liệu trong Workspace', 404);
  }

  await ensureDocumentTabs(document);
  await document.populate('createdBy', 'name email');
  const tabs = await getTabs(workspaceId, documentId);

  return {
    document,
    tabs,
    role,
    isEditable: ['owner', 'editor'].includes(role),
  };
};

export const issueYjsTicket = async (
  workspaceId,
  documentId,
  userId,
  role,
  sessionVersion = 0,
  requestedTabId
) => {
  ensureValidDocumentId(documentId);

  if (!['owner', 'editor', 'viewer'].includes(role)) {
    throw createAppError('Bạn không có quyền truy cập tài liệu', 403);
  }

  if (!process.env.JWT_SECRET) {
    throw createAppError('JWT_SECRET chưa được cấu hình', 500);
  }

  // Bỏ trống tabId: mở tab đầu tiên (client cũ chưa biết tới tab).
  const { tab } = await resolveActiveTab(
    workspaceId,
    documentId,
    requestedTabId
  );
  const tabId = String(tab._id);

  const ticket = jwt.sign(
    {
      purpose: 'yjs-connect',
      sessionVersion,
      workspaceId,
      documentId,
      tabId,
      role,
    },
    process.env.JWT_SECRET,
    {
      subject: String(userId),
      audience: 'yjs-websocket',
      issuer: 'collab-backend',
      expiresIn: '60s',
    }
  );

  // Trả kèm role lúc cấp vé; Yjs server vẫn tự kiểm tra lại quyền trong DB.
  return {
    ticket,
    expiresIn: 60,
    tabId,
    room: `document:${String(documentId).toLowerCase()}:tab:${tabId}`,
    role,
    isEditable: ['owner', 'editor'].includes(role),
  };
};

export const createDocument = async (workspaceId, userId, rawTitle) => {
  const title =
    rawTitle === undefined
      ? 'Untitled Document'
      : typeof rawTitle === 'string'
        ? rawTitle.trim()
        : null;

  if (title === null) {
    throw createAppError('Tên tài liệu phải là chuỗi', 400);
  }

  if (!title) {
    throw createAppError('Tên tài liệu không được để trống', 400);
  }

  // Mọi tài liệu mới bắt đầu với một tab mặc định (_id = documentId). Tạo tab
  // trước: nếu tạo tài liệu lỗi, tab mồ côi vô hại; ngược lại tài liệu có
  // tabCount = 1 mà không có tab thì không bao giờ được tự sửa.
  const _id = new mongoose.Types.ObjectId();
  await createDefaultTab({ _id, workspaceId, createdBy: userId });
  const document = await Document.create({
    _id,
    workspaceId,
    title,
    createdBy: userId,
    tabCount: 1,
    isDeleted: false,
    deletedAt: null,
  });

  await Activity.create({
    workspaceId,
    userId,
    action: 'CREATED_DOCUMENT',
    targetId: document._id,
  });

  await document.populate('createdBy', 'name email');
  return document;
};

export const renameDocument = async (
  workspaceId,
  documentId,
  userId,
  rawTitle
) => {
  ensureValidDocumentId(documentId);

  const title = typeof rawTitle === 'string' ? rawTitle.trim() : '';
  if (!title) {
    throw createAppError('Tên tài liệu không được để trống', 400);
  }

  const document = await Document.findOneAndUpdate(
    {
      ...documentQuery(workspaceId, documentId),
      isDeleted: { $ne: true },
    },
    { title },
    { new: true, runValidators: true }
  );

  if (!document) {
    throw createAppError('Không tìm thấy tài liệu trong Workspace', 404);
  }

  await Activity.create({
    workspaceId,
    userId,
    action: 'RENAMED_DOCUMENT',
    targetId: document._id,
  });

  await document.populate('createdBy', 'name email');
  return document;
};

export const deleteDocument = async (workspaceId, documentId, userId) => {
  ensureValidDocumentId(documentId);

  const document = await Document.findOneAndUpdate(
    {
      ...documentQuery(workspaceId, documentId),
      isDeleted: { $ne: true },
    },
    {
      isDeleted: true,
      deletedAt: new Date(),
    },
    { new: true }
  );

  if (!document) {
    throw createAppError('Không tìm thấy tài liệu trong Workspace', 404);
  }

  await Activity.create({
    workspaceId,
    userId,
    action: 'DELETED_DOCUMENT',
    targetId: document._id,
  });

  return document;
};
