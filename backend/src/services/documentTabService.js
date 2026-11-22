import { createRequire } from 'node:module';
import mongoose from 'mongoose';
import Activity from '../models/Activity.js';
import Document from '../models/Document.js';
import DocumentState from '../models/DocumentState.js';
import DocumentTab from '../models/DocumentTab.js';
import DocumentUpdate from '../models/DocumentUpdate.js';
import { createAppError } from '../utils/controllerError.js';
import { keyBetween } from '../utils/fractionalIndex.js';
import { notifyTabsChanged } from './realtimeEvents.js';

const require = createRequire(import.meta.url);
const Y = require('yjs');
const { yDocToProsemirrorJSON } = require('y-prosemirror');

export const MAX_TABS_PER_DOCUMENT = 50;
export const MAX_TAB_TITLE_LENGTH = 100;
export const DEFAULT_TAB_TITLE = 'Tab 1';
const EMPTY_CONTENT = { type: 'doc', content: [{ type: 'paragraph' }] };
const TAB_FIELDS = '_id documentId title order createdBy createdAt updatedAt';

const ensureObjectId = (value, name) => {
  if (!mongoose.isValidObjectId(value))
    throw createAppError(`${name} không hợp lệ`, 400);
};

const parseTitle = (rawTitle, { required = true } = {}) => {
  if (rawTitle === undefined && !required) return undefined;
  if (typeof rawTitle !== 'string')
    throw createAppError('Tên tab phải là chuỗi', 400);
  const title = rawTitle.trim();
  if (!title) throw createAppError('Tên tab không được để trống', 400);
  if (title.length > MAX_TAB_TITLE_LENGTH)
    throw createAppError(`Tên tab tối đa ${MAX_TAB_TITLE_LENGTH} ký tự`, 400);
  return title;
};

const isDuplicateKey = (error) => error?.code === 11000;

// Tab mặc định dùng chính _id tài liệu. Idempotent, an toàn khi chạy song song.
export const createDefaultTab = async ({ _id, workspaceId, createdBy }) => {
  try {
    await DocumentTab.updateOne(
      { _id },
      {
        $setOnInsert: {
          documentId: _id,
          workspaceId,
          title: DEFAULT_TAB_TITLE,
          order: keyBetween(),
          createdBy: createdBy ?? null,
          isDeleted: false,
        },
      },
      { upsert: true }
    );
  } catch (error) {
    if (!isDuplicateKey(error)) throw error;
  }
};

// Tài liệu tạo trước khi có tab: tạo tab mặc định và khởi tạo bộ đếm.
export const ensureDocumentTabs = async (document) => {
  if (document.tabCount != null) return document;
  await createDefaultTab(document);
  const count = await DocumentTab.countDocuments({
    documentId: document._id,
    isDeleted: { $ne: true },
  });
  // Không đổi updatedAt: khởi tạo tab không phải là sửa tài liệu.
  await Document.updateOne(
    { _id: document._id, tabCount: null },
    { $set: { tabCount: Math.max(count, 1) } },
    { timestamps: false }
  );
  document.tabCount = Math.max(count, 1);
  return document;
};

const findActiveDocument = async (workspaceId, documentId) => {
  ensureObjectId(documentId, 'documentId');
  const document = await Document.findOne({
    _id: documentId,
    workspaceId,
    isDeleted: { $ne: true },
  });
  if (!document)
    throw createAppError('Không tìm thấy tài liệu trong Workspace', 404);
  return ensureDocumentTabs(document);
};

const listActiveTabs = (documentId) =>
  DocumentTab.find({ documentId, isDeleted: { $ne: true } })
    .select(TAB_FIELDS)
    .sort({ order: 1, _id: 1 })
    .lean();

const tabResponse = (tab) => ({
  _id: tab._id,
  documentId: tab.documentId,
  title: tab.title,
  order: tab.order,
  isDefault: String(tab._id) === String(tab.documentId),
  createdBy: tab.createdBy ?? null,
  createdAt: tab.createdAt,
  updatedAt: tab.updatedAt,
});

export const getTabs = async (workspaceId, documentId) => {
  const document = await findActiveDocument(workspaceId, documentId);
  return (await listActiveTabs(document._id)).map(tabResponse);
};

// Tab đang hoạt động thuộc tài liệu đang hoạt động. tabId bỏ trống nghĩa là
// tab đầu tiên (giữ tương thích với client chưa biết tới tab).
export const resolveActiveTab = async (workspaceId, documentId, tabId) => {
  const document = await findActiveDocument(workspaceId, documentId);
  if (tabId === undefined || tabId === null || tabId === '') {
    const [first] = await listActiveTabs(document._id);
    if (!first) throw createAppError('Tài liệu chưa có tab nào', 404);
    return { document, tab: first };
  }
  ensureObjectId(tabId, 'tabId');
  const tab = await DocumentTab.findOne({
    _id: tabId,
    documentId: document._id,
    isDeleted: { $ne: true },
  })
    .select(TAB_FIELDS)
    .lean();
  if (!tab) throw createAppError('Không tìm thấy tab trong tài liệu', 404);
  return { document, tab };
};

const logActivity = (workspaceId, userId, action, tab) =>
  Activity.create({
    workspaceId,
    userId,
    action,
    targetId: tab._id,
    documentId: tab.documentId,
    targetTitle: tab.title,
  });

export const createTab = async (workspaceId, documentId, userId, body = {}) => {
  const document = await findActiveDocument(workspaceId, documentId);
  if (document.tabCount >= MAX_TABS_PER_DOCUMENT)
    throw createAppError(
      `Mỗi tài liệu có tối đa ${MAX_TABS_PER_DOCUMENT} tab`,
      409
    );
  const tabs = await listActiveTabs(document._id);
  if (tabs.length >= MAX_TABS_PER_DOCUMENT)
    throw createAppError(
      `Mỗi tài liệu có tối đa ${MAX_TABS_PER_DOCUMENT} tab`,
      409
    );
  const title =
    parseTitle(body.title, { required: false }) ?? `Tab ${tabs.length + 1}`;
  const tab = await DocumentTab.create({
    documentId: document._id,
    workspaceId: document.workspaceId,
    title,
    order: keyBetween(tabs.at(-1)?.order ?? null, null),
    createdBy: userId,
  });
  // Tăng bộ đếm SAU khi tab tồn tại: nếu bước này lỗi, bộ đếm chỉ thấp hơn
  // thực tế, tức là chặn bớt thao tác xóa chứ không bao giờ cho xóa hết tab.
  await Document.updateOne({ _id: document._id }, { $inc: { tabCount: 1 } });
  await logActivity(workspaceId, userId, 'CREATED_TAB', tab);
  notifyTabsChanged(document._id);
  return tabResponse(tab);
};

export const renameTab = async (
  workspaceId,
  documentId,
  tabId,
  userId,
  rawTitle
) => {
  const { document } = await resolveActiveTab(workspaceId, documentId, tabId);
  const title = parseTitle(rawTitle);
  const tab = await DocumentTab.findOneAndUpdate(
    { _id: tabId, documentId: document._id, isDeleted: { $ne: true } },
    { title },
    { new: true, runValidators: true }
  )
    .select(TAB_FIELDS)
    .lean();
  if (!tab) throw createAppError('Không tìm thấy tab trong tài liệu', 404);
  await logActivity(workspaceId, userId, 'RENAMED_TAB', tab);
  notifyTabsChanged(document._id);
  return tabResponse(tab);
};

// afterTabId = null: đưa tab lên đầu. Chỉ ghi lại khóa của tab được chuyển,
// nên hai người sắp xếp cùng lúc không ghi đè thứ tự của nhau.
export const moveTab = async (workspaceId, documentId, tabId, afterTabId) => {
  const { document } = await resolveActiveTab(workspaceId, documentId, tabId);
  if (afterTabId !== null && afterTabId !== undefined)
    ensureObjectId(afterTabId, 'afterTabId');
  else if (afterTabId === undefined)
    throw createAppError('Thiếu afterTabId (null để đưa lên đầu)', 400);
  if (afterTabId !== null && String(afterTabId) === String(tabId))
    throw createAppError('Không thể đặt tab sau chính nó', 400);
  const others = (await listActiveTabs(document._id)).filter(
    (tab) => String(tab._id) !== String(tabId)
  );
  const index =
    afterTabId === null
      ? -1
      : others.findIndex((tab) => String(tab._id) === String(afterTabId));
  if (afterTabId !== null && index === -1)
    throw createAppError('Không tìm thấy tab đích trong tài liệu', 404);
  const before = index >= 0 ? others[index].order : null;
  let after = others[index + 1]?.order ?? null;
  // Hai tab có thể trùng khóa nếu được chuyển đồng thời vào cùng một vị trí.
  if (before !== null && after !== null && before >= after) after = null;
  const tab = await DocumentTab.findOneAndUpdate(
    { _id: tabId, documentId: document._id, isDeleted: { $ne: true } },
    { order: keyBetween(before, after) },
    { new: true }
  )
    .select(TAB_FIELDS)
    .lean();
  if (!tab) throw createAppError('Không tìm thấy tab trong tài liệu', 404);
  notifyTabsChanged(document._id);
  return tabResponse(tab);
};

export const deleteTab = async (workspaceId, documentId, tabId, userId) => {
  const { document } = await resolveActiveTab(workspaceId, documentId, tabId);
  // Giảm bộ đếm có điều kiện TRƯỚC: hai người xóa hai tab cuối cùng cùng lúc
  // thì chỉ một người thành công, tài liệu luôn còn ít nhất một tab.
  const reserved = await Document.updateOne(
    { _id: document._id, isDeleted: { $ne: true }, tabCount: { $gt: 1 } },
    { $inc: { tabCount: -1 } }
  );
  if (reserved.modifiedCount !== 1)
    throw createAppError('Tài liệu phải còn ít nhất một tab', 409);
  let tab;
  try {
    tab = await DocumentTab.findOneAndUpdate(
      { _id: tabId, documentId: document._id, isDeleted: { $ne: true } },
      { isDeleted: true, deletedAt: new Date(), deletedBy: userId },
      { new: true }
    )
      .select(TAB_FIELDS)
      .lean();
  } catch (error) {
    await Document.updateOne({ _id: document._id }, { $inc: { tabCount: 1 } });
    throw error;
  }
  if (!tab) {
    await Document.updateOne({ _id: document._id }, { $inc: { tabCount: 1 } });
    throw createAppError('Không tìm thấy tab trong tài liệu', 404);
  }
  await logActivity(workspaceId, userId, 'DELETED_TAB', tab);
  notifyTabsChanged(document._id, { deletedTabId: tab._id });
  return tabResponse(tab);
};

// Dựng nội dung từ trạng thái Yjs đã lưu (snapshot + log update), không dùng
// bản JSON vì bản đó chỉ được cập nhật khi gộp snapshot và có thể chậm hơn.
export const readTabContent = async (tab, document) => {
  const [state, updates] = await Promise.all([
    DocumentState.findOne({ tabId: tab._id }).select('snapshot'),
    DocumentUpdate.find({ tabId: tab._id })
      .sort({ createdAt: 1, _id: 1 })
      .select('updateData'),
  ]);
  if (!state && updates.length === 0) {
    if (tab.content) return tab.content;
    return String(tab._id) === String(document._id) && document.content
      ? document.content
      : EMPTY_CONTENT;
  }
  const ydoc = new Y.Doc();
  try {
    if (state) Y.applyUpdate(ydoc, state.snapshot);
    for (const update of updates) Y.applyUpdate(ydoc, update.updateData);
    return yDocToProsemirrorJSON(ydoc, 'prosemirror');
  } finally {
    ydoc.destroy();
  }
};

export const getTabsContent = async (workspaceId, documentId) => {
  const document = await findActiveDocument(workspaceId, documentId);
  const tabs = await DocumentTab.find({
    documentId: document._id,
    isDeleted: { $ne: true },
  })
    .select(`${TAB_FIELDS} content`)
    .sort({ order: 1, _id: 1 })
    .lean();
  const contents = [];
  // Tuần tự để không dựng hàng chục Y.Doc trong bộ nhớ cùng lúc.
  for (const tab of tabs)
    contents.push({
      ...tabResponse(tab),
      content: await readTabContent(tab, document),
    });
  return { title: document.title, tabs: contents };
};
