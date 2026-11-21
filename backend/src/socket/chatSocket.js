import jwt from 'jsonwebtoken';
import { isSessionActive } from '../services/authSession.js';
import mongoose from 'mongoose';
import { Server } from 'socket.io';
import {
  createMessage,
  getActiveMemberIds,
  isActiveMember,
} from '../services/chatService.js';

const ROOM_PREFIX = 'workspace:';
const roomOf = (workspaceId) =>
  `${ROOM_PREFIX}${String(workspaceId).toLowerCase()}`;

const FORBIDDEN = {
  ok: false,
  code: 'forbidden',
  message: 'Bạn không có quyền truy cập Workspace',
};

// Chat chạy chung tiến trình với Express. Mỗi workspace là một phòng.
// Membership luôn được đọc lại từ database: khi vào phòng, khi gửi, trước mỗi
// lần phát tin và theo chu kỳ, nên quyền bị thu hồi có hiệu lực mà không cần
// kết nối lại.
export const attachChatSocket = (
  httpServer,
  {
    corsOrigins,
    destroyUpgrade = true,
    sweepIntervalMs = 5000,
    rateLimit = { limit: 20, windowMs: 10000 },
  } = {}
) => {
  const io = new Server(httpServer, {
    cors: { origin: corsOrigins },
    maxHttpBufferSize: 16 * 1024,
    destroyUpgrade,
  });

  let closing = false;
  let closePromise;
  const pending = new Set();
  const track = (task) => {
    pending.add(task);
    const done = () => pending.delete(task);
    task.then(done, done);
  };

  io.use(async (socket, next) => {
    if (closing) return next(new Error('unavailable'));
    try {
      const {
        userId,
        sessionVersion = 0,
        exp,
        purpose,
      } = jwt.verify(socket.handshake.auth?.token, process.env.JWT_SECRET);
      if (
        purpose ||
        !mongoose.isValidObjectId(userId) ||
        !(await isSessionActive(userId, sessionVersion))
      )
        throw new Error('Invalid user');
      socket.data.sessionVersion = sessionVersion;
      socket.data.expiresAt = exp * 1000;
      socket.data.userId = String(userId);
      socket.data.sentAt = [];
      next();
    } catch {
      next(new Error('unauthorized'));
    }
  });

  const checkSession = async (socket) => {
    if (
      socket.data.expiresAt > Date.now() &&
      (await isSessionActive(socket.data.userId, socket.data.sessionVersion))
    )
      return true;
    if (socket.connected) {
      socket.emit('auth:revoked');
      socket.disconnect(true);
    }
    return false;
  };

  const evict = (socket, workspaceId) => {
    const room = roomOf(workspaceId);
    // Concurrent checks may hold the same socket after another check evicted it.
    if (!socket.rooms.has(room)) return;
    socket.leave(room);
    socket.emit('chat:revoked', { workspaceId });
  };

  // Loại khỏi phòng những kết nối mà người dùng không còn là thành viên.
  const syncRoom = async (workspaceId) => {
    const room = roomOf(workspaceId);
    const sockets = [...(io.sockets.adapter.rooms.get(room) || [])]
      .map((id) => io.sockets.sockets.get(id))
      .filter(Boolean);
    if (sockets.length === 0) return;
    const active = await getActiveMemberIds(
      workspaceId,
      sockets.map((socket) => socket.data.userId)
    );
    for (const socket of sockets) {
      if (!(await checkSession(socket))) continue;
      if (!active.has(socket.data.userId)) evict(socket, workspaceId);
    }
  };

  let sweeping = false;
  const sweep = setInterval(() => {
    if (closing) return;
    track(
      (async () => {
        if (sweeping) return;
        sweeping = true;
        try {
          await Promise.all([...io.sockets.sockets.values()].map(checkSession));
          const workspaceIds = [...io.sockets.adapter.rooms.keys()]
            .filter((room) => room.startsWith(ROOM_PREFIX))
            .map((room) => room.slice(ROOM_PREFIX.length));
          await Promise.all(workspaceIds.map(syncRoom));
        } catch (error) {
          console.error('Failed to recheck chat memberships:', error);
        } finally {
          sweeping = false;
        }
      })()
    );
  }, sweepIntervalMs);
  sweep.unref?.();

  const isRateLimited = (socket) => {
    const now = Date.now();
    const recent = socket.data.sentAt.filter(
      (time) => now - time < rateLimit.windowMs
    );
    socket.data.sentAt = recent;
    if (recent.length >= rateLimit.limit) return true;
    recent.push(now);
    return false;
  };

  // Bọc handler: luôn trả lời qua ack và không để lỗi làm rơi tiến trình.
  const handle = (socket, event, handler) => {
    const listener = async (payload, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      try {
        if (!(await checkSession(socket))) {
          reply({
            ok: false,
            code: 'unauthorized',
            message: 'Phiên đăng nhập đã kết thúc.',
          });
          return;
        }
        const workspaceId = payload?.workspaceId;
        if (
          typeof workspaceId !== 'string' ||
          !mongoose.isValidObjectId(workspaceId)
        ) {
          reply(FORBIDDEN);
          return;
        }
        reply(await handler(workspaceId, payload));
      } catch (error) {
        if (error.statusCode === 400) {
          reply({ ok: false, code: 'invalid', message: error.message });
          return;
        }
        console.error(`Chat event ${event} failed:`, error);
        reply({ ok: false, code: 'unavailable', message: 'Lỗi server' });
      }
    };
    socket.on(event, (payload, ack) => {
      if (closing) {
        if (typeof ack === 'function')
          ack({
            ok: false,
            code: 'unavailable',
            message: 'Server đang khởi động lại.',
          });
        return;
      }
      track(listener(payload, ack));
    });
  };

  io.on('connection', (socket) => {
    const { userId } = socket.data;

    handle(socket, 'chat:join', async (workspaceId) => {
      if (!(await isActiveMember(workspaceId, userId))) return FORBIDDEN;
      await socket.join(roomOf(workspaceId));
      return { ok: true };
    });

    handle(socket, 'chat:leave', async (workspaceId) => {
      await socket.leave(roomOf(workspaceId));
      return { ok: true };
    });

    handle(socket, 'chat:send', async (workspaceId, payload) => {
      if (!(await isActiveMember(workspaceId, userId))) {
        if (socket.rooms.has(roomOf(workspaceId))) evict(socket, workspaceId);
        return FORBIDDEN;
      }
      if (isRateLimited(socket)) {
        return {
          ok: false,
          code: 'rate-limited',
          message: 'Bạn gửi tin nhắn quá nhanh, vui lòng thử lại sau',
        };
      }
      const { message, duplicate } = await createMessage({
        workspaceId,
        userId,
        content: payload.content,
        clientId: payload.clientId,
      });
      if (!duplicate) {
        try {
          // Không phát tin cho người vừa bị thu hồi quyền.
          await syncRoom(workspaceId);
          io.to(roomOf(workspaceId)).emit('chat:message', message);
        } catch (error) {
          // Tin đã lưu; người nhận sẽ thấy khi tải lại lịch sử.
          console.error('Failed to broadcast chat message:', error);
        }
      }
      return { ok: true, message };
    });
  });

  return {
    io,
    close: () => {
      if (!closePromise) {
        closing = true;
        clearInterval(sweep);
        closePromise = (async () => {
          await Promise.allSettled([...pending]);
          await io.close();
        })();
      }
      return closePromise;
    },
  };
};
