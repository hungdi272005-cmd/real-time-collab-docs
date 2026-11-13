import mongoose from 'mongoose';
import Document from '../models/Document.js';
import Workspace from '../models/Workspace.js';
import WorkspaceMember from '../models/WorkspaceMember.js';
const drains = new WeakMap();
export const drainRealtimeMessages = (socket) =>
  drains.get(socket)?.() || Promise.resolve();

export const getRealtimeAccess = async ({
  documentId,
  workspaceId,
  userId,
}) => {
  if (![documentId, workspaceId, userId].every(mongoose.isValidObjectId))
    return { reason: 'access-revoked' };
  const [document, membership, workspace] = await Promise.all([
    Document.findOne({ _id: documentId, workspaceId, isDeleted: { $ne: true } })
      .select('_id')
      .setOptions({ maxTimeMS: 2000, bufferCommands: false })
      .lean(),
    WorkspaceMember.findOne({
      workspaceId,
      userId,
      isActive: { $ne: false },
      role: { $in: ['owner', 'editor', 'viewer'] },
    })
      .select('role')
      .setOptions({ maxTimeMS: 2000, bufferCommands: false })
      .lean(),
    Workspace.findOne({ _id: workspaceId, isDeleted: { $ne: true } })
      .select('_id')
      .setOptions({ maxTimeMS: 2000, bufferCommands: false })
      .lean(),
  ]);
  if (!workspace) return { reason: 'workspace-deleted' };
  if (!document) return { reason: 'document-deleted' };
  return membership ? { role: membership.role } : { reason: 'access-revoked' };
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
          result?.reason === 'document-deleted' ? 4004 : 4003,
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
