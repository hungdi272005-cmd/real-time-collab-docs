import jwt from 'jsonwebtoken';
import Document from '../models/Document.js';
import WorkspaceMember from '../models/WorkspaceMember.js';

export const CLOSE_ACCESS_REVOKED = 4403;
export const CLOSE_ROLE_CHANGED = 4409;
const INTERNAL_AUDIENCE = 'yjs-internal';
const INTERNAL_ISSUER = 'collab-backend';
const ACCESS_CHANGED_PURPOSE = 'access-changed';

/** Quyền hiện tại trong DB: null nếu không còn truy cập, ngược lại { readOnly }. */
export const checkDocumentAccess = async ({
  workspaceId,
  userId,
  documentId,
}) => {
  const [document, membership] = await Promise.all([
    Document.findOne({
      _id: documentId,
      workspaceId,
      isDeleted: { $ne: true },
    }).select('_id'),
    WorkspaceMember.findOne({
      workspaceId,
      userId,
      role: { $in: ['owner', 'editor', 'viewer'] },
      isActive: { $ne: false },
    }).select('role'),
  ]);
  return document && membership
    ? { readOnly: membership.role === 'viewer' }
    : null;
};

const matches = (info, filter) =>
  Object.entries(filter).every(
    ([key, value]) => value === undefined || info[key] === String(value)
  );

/**
 * Theo dõi các kết nối Yjs đang mở để thu hồi hoặc đổi quyền khi role thay đổi.
 * Kết nối sai quyền bị chặn ngay (access object) rồi đóng; client tự xin vé
 * mới: còn quyền thì nối lại với role mới, mất quyền thì API vé trả 403/404.
 */
export const createConnectionRegistry = ({
  checkAccess = checkDocumentAccess,
  logger = console,
  terminateAfter = 2000,
} = {}) => {
  const connections = new Map();

  const closeConnection = (socket, code, reason) => {
    socket.close(code, reason);
    // Không chờ client hợp tác khi bắt tay đóng kết nối.
    const timer = setTimeout(() => {
      if (socket.readyState !== socket.CLOSED) socket.terminate();
    }, terminateAfter);
    timer.unref?.();
  };

  const register = (socket, { workspaceId, userId, documentId }, access) => {
    connections.set(socket, {
      info: {
        workspaceId: String(workspaceId),
        userId: String(userId),
        documentId: String(documentId),
      },
      access,
    });
    socket.once('close', () => connections.delete(socket));
  };

  /** Kiểm tra lại các kết nối khớp filter ({ workspaceId, userId, documentId }). */
  const revalidate = async (filter = {}) => {
    const targets = [...connections.entries()].filter(([, { info }]) =>
      matches(info, filter)
    );
    const checks = new Map();
    const lookup = (info) => {
      const key = `${info.workspaceId}:${info.userId}:${info.documentId}`;
      if (!checks.has(key)) checks.set(key, checkAccess(info));
      return checks.get(key);
    };

    let closed = 0;
    await Promise.all(
      targets.map(async ([socket, { info, access }]) => {
        let current;
        try {
          current = await lookup(info);
        } catch (error) {
          // DB lỗi: giữ nguyên kết nối, lần kiểm tra sau sẽ xử lý.
          logger.error('Failed to recheck Yjs connection access:', error);
          return;
        }
        if (!connections.has(socket) || access.revoked) return;
        if (!current) {
          access.revoked = true;
          closeConnection(socket, CLOSE_ACCESS_REVOKED, 'Access revoked');
          closed += 1;
        } else if (current.readOnly !== access.readOnly) {
          // Hạ quyền có hiệu lực ngay; nâng quyền chỉ sau khi kết nối lại.
          if (current.readOnly) access.readOnly = true;
          closeConnection(socket, CLOSE_ROLE_CHANGED, 'Role changed');
          closed += 1;
        }
      })
    );
    return closed;
  };

  return { register, revalidate, size: () => connections.size };
};

export const signAccessChangedToken = (scope) =>
  jwt.sign(
    { purpose: ACCESS_CHANGED_PURPOSE, ...scope },
    process.env.JWT_SECRET,
    { audience: INTERNAL_AUDIENCE, issuer: INTERNAL_ISSUER, expiresIn: '30s' }
  );

/** POST /internal/access-changed: API báo quyền vừa đổi, xử lý ngay. */
export const handleAccessChangedRequest = async (
  request,
  response,
  registry
) => {
  const send = (status, body) => {
    response.writeHead(status, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify(body));
  };

  const token = /^Bearer (.+)$/.exec(request.headers.authorization || '')?.[1];
  let claims;
  try {
    claims = jwt.verify(token, process.env.JWT_SECRET, {
      audience: INTERNAL_AUDIENCE,
      issuer: INTERNAL_ISSUER,
    });
  } catch {
    send(401, { message: 'Unauthorized' });
    return;
  }
  if (claims.purpose !== ACCESS_CHANGED_PURPOSE || !claims.workspaceId) {
    send(400, { message: 'Invalid access change' });
    return;
  }

  try {
    const closed = await registry.revalidate({
      workspaceId: claims.workspaceId,
      userId: claims.userId,
      documentId: claims.documentId,
    });
    send(200, { closed });
  } catch (error) {
    console.error('Failed to handle access change:', error);
    send(500, { message: 'Failed to recheck connections' });
  }
};
