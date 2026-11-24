import mongoose from 'mongoose';
import User from '../models/User.js';
import { sessionMatches } from './authSession.js';
import Document from '../models/Document.js';
import DocumentTab from '../models/DocumentTab.js';
import Workspace from '../models/Workspace.js';
import WorkspaceMember from '../models/WorkspaceMember.js';
const drains = new WeakMap();
export const drainRealtimeMessages = (socket) =>
  drains.get(socket)?.() || Promise.resolve();

// Gộp nhiều lần hỏi thành một truy vấn mà không dùng dữ liệu cũ: lô mới chỉ
// bắt đầu sau khi lô đang chạy kết thúc, nên mỗi người hỏi luôn nhận kết quả
// của một lần đọc database bắt đầu SAU lúc họ hỏi. Đây không phải cache.
// load(keys) trả về Map(key -> value).
export const createBatchedReader = (load) => {
  let active = Promise.resolve();
  let pending = null;
  return (key) => {
    if (!pending) {
      const batch = { keys: new Set() };
      const start = () => {
        pending = null;
        active = load([...batch.keys]);
        return active;
      };
      batch.result = active.then(start, start);
      pending = batch;
    }
    const { result } = pending;
    pending.keys.add(key);
    return result.then((values) => values.get(key));
  };
};

const QUERY_OPTIONS = { maxTimeMS: 2000, bufferCommands: false };

// key: `${documentId}:${workspaceId}` -> true nếu tài liệu còn tồn tại.
const readDocument = createBatchedReader(async (keys) => {
  const documents = await Document.find({
    _id: { $in: keys.map((key) => key.split(':')[0]) },
    isDeleted: { $ne: true },
  })
    .select('_id workspaceId')
    .setOptions(QUERY_OPTIONS)
    .lean();
  return new Map(
    documents.map((document) => [
      `${document._id}:${document.workspaceId}`,
      true,
    ])
  );
});

// key: tabId -> { documentId, isDeleted } của tab (không có nếu chưa tạo).
const readTab = createBatchedReader(async (keys) => {
  const tabs = await DocumentTab.find({ _id: { $in: keys } })
    .select('_id documentId isDeleted')
    .setOptions(QUERY_OPTIONS)
    .lean();
  return new Map(
    tabs.map((tab) => [
      String(tab._id),
      {
        documentId: String(tab.documentId),
        isDeleted: tab.isDeleted === true,
      },
    ])
  );
});

// Tab mặc định của tài liệu cũ (tabId = documentId) có thể chưa có bản ghi:
// nó sẽ được tạo khi phòng khởi tạo. Mọi tab khác phải tồn tại và chưa xóa.
export const isTabAvailable = (tab, tabId, documentId) =>
  tab ? !tab.isDeleted && tab.documentId === documentId : tabId === documentId;

// key: `${workspaceId}:${userId}` -> role của membership đang hoạt động.
const readRole = createBatchedReader(async (keys) => {
  const usersByWorkspace = new Map();
  for (const key of keys) {
    const [workspaceId, userId] = key.split(':');
    if (!usersByWorkspace.has(workspaceId))
      usersByWorkspace.set(workspaceId, []);
    usersByWorkspace.get(workspaceId).push(userId);
  }
  const memberships = await Promise.all(
    [...usersByWorkspace].map(([workspaceId, userIds]) =>
      WorkspaceMember.find({
        workspaceId,
        userId: { $in: userIds },
        isActive: { $ne: false },
        role: { $in: ['owner', 'editor', 'viewer'] },
      })
        .select('workspaceId userId role')
        .setOptions(QUERY_OPTIONS)
        .lean()
    )
  );
  return new Map(
    memberships
      .flat()
      .map(({ workspaceId, userId, role }) => [
        `${workspaceId}:${userId}`,
        role,
      ])
  );
});

const readWorkspace = createBatchedReader(async (keys) => {
  const workspaces = await Workspace.find({
    _id: { $in: keys },
    isDeleted: { $ne: true },
  })
    .select('_id')
    .setOptions(QUERY_OPTIONS)
    .lean();
  return new Map(workspaces.map((workspace) => [String(workspace._id), true]));
});

const readUser = createBatchedReader(async (keys) => {
  const users = await User.find({ _id: { $in: keys } })
    .select('sessionVersion')
    .setOptions(QUERY_OPTIONS)
    .lean();
  return new Map(users.map((user) => [String(user._id), user]));
});

export const getRealtimeAccess = async ({
  documentId,
  tabId = documentId,
  workspaceId,
  userId,
  sessionVersion = 0,
}) => {
  if (![documentId, tabId, workspaceId, userId].every(mongoose.isValidObjectId))
    return { reason: 'access-revoked' };
  // ObjectId hợp lệ có thể viết hoa; database trả về dạng chữ thường.
  const ids = [documentId, workspaceId, userId, tabId].map((id) =>
    String(id).toLowerCase()
  );
  const [exists, role, workspaceExists, user, tab] = await Promise.all([
    readDocument(`${ids[0]}:${ids[1]}`),
    readRole(`${ids[1]}:${ids[2]}`),
    readWorkspace(ids[1]),
    readUser(ids[2]),
    readTab(ids[3]),
  ]);
  if (!sessionMatches(user, sessionVersion))
    return { reason: 'session-revoked' };
  if (!workspaceExists) return { reason: 'workspace-deleted' };
  if (!exists) return { reason: 'document-deleted' };
  if (!isTabAvailable(tab, ids[3], ids[0])) return { reason: 'tab-deleted' };
  // Tab không có quyền riêng: luôn kế thừa vai trò trong workspace.
  return role ? { role } : { reason: 'access-revoked' };
};

// Express and Yjs run in separate processes. Read the shared database rather
// than trusting a stale ticket role or an in-process event from Express.
export const guardRealtimeMessages = (
  socket,
  handleMessage,
  { authorize, role, checkIntervalMs = 2000, timeoutMs = 3000, maxPending = 64 }
) => {
  let closed = false;
  let pending = 0;
  let queue = Promise.resolve();
  let checking = false;
  let accepting = true;
  const close = (code, reason) => {
    if (closed) return;
    closed = true;
    clearInterval(interval);
    socket.close(code, reason);
  };
  const check = async () => {
    if (closed || socket.readyState !== 1) return false;
    let timer;
    try {
      const result = await Promise.race([
        authorize(),
        new Promise((_resolve, reject) => {
          timer = setTimeout(
            () => reject(new Error('Permission check timed out')),
            timeoutMs
          );
        }),
      ]);
      if (closed || socket.readyState !== 1) return false;
      if (!result?.role) {
        close(
          ['document-deleted', 'tab-deleted'].includes(result?.reason)
            ? 4004
            : 4003,
          result?.reason || 'access-revoked'
        );
        return false;
      }
      if (result.role !== role) {
        close(4003, 'role-changed');
        return false;
      }
      return true;
    } catch {
      // Fail closed when MongoDB is unavailable. A reconnect will reauthorize.
      close(1013, 'authorization-unavailable');
      return false;
    } finally {
      clearTimeout(timer);
    }
  };
  const interval = setInterval(async () => {
    if (checking || closed) return;
    checking = true;
    try {
      await check();
    } finally {
      checking = false;
    }
  }, checkIntervalMs);
  interval.unref?.();
  const onMessage = (message) => {
    if (closed || !accepting) return;
    if (++pending > maxPending) {
      close(1013, 'too-many-pending-messages');
      return;
    }
    queue = queue
      .then(async () => {
        if (await check()) handleMessage(message);
      })
      .catch(() => close(1008, 'invalid-message'))
      .finally(() => {
        pending--;
      });
  };
  socket.on('message', onMessage);
  drains.set(socket, () => {
    accepting = false;
    return queue;
  });
  socket.once('close', () => {
    closed = true;
    clearInterval(interval);
    drains.delete(socket);
    socket.off('message', onMessage);
  });
};
