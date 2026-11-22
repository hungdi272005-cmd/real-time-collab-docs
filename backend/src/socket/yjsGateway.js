import { createRequire } from 'node:module';
import jwt from 'jsonwebtoken';
import { WebSocketServer } from 'ws';
import {
  getRealtimeAccess,
  drainRealtimeMessages,
} from '../services/realtimeAuthorization.js';
import { setupDocumentConnection } from '../utils/readOnlyYjsConnection.js';
import { createDocumentPersistence } from '../services/documentPersistence.js';
import { realtimeEvents, TABS_CHANGED } from '../services/realtimeEvents.js';

const require = createRequire(import.meta.url);
const encoding = require('lib0/encoding');
const {
  docs,
  getYDoc,
  setContentInitializor,
  setPersistence,
} = require('y-websocket/bin/utils');
let activeGateway = false;

// Thông báo danh sách tab đã đổi (số 4 đã dùng cho trạng thái lưu).
export const TABS_MESSAGE = 5;

// Phòng của một tab: document:<documentId>:tab:<tabId>. Tên cũ
// document:<documentId> là tab mặc định (tabId = documentId) và được quy về
// cùng một tên để không bao giờ có hai Y.Doc cho cùng một tab.
export const parseRoomName = (roomName) => {
  const match = /^document:([a-f\d]{24})(?::tab:([a-f\d]{24}))?$/i.exec(
    roomName
  );
  if (!match) return null;
  const documentId = match[1].toLowerCase();
  const tabId = (match[2] || match[1]).toLowerCase();
  return {
    documentId,
    tabId,
    roomName: `document:${documentId}:tab:${tabId}`,
  };
};

const encodeTabsMessage = (payload) => {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, TABS_MESSAGE);
  encoding.writeVarString(encoder, JSON.stringify({ version: 1, ...payload }));
  return encoding.toUint8Array(encoder);
};

export const rejectUpgrade = (socket, statusCode, statusText) => {
  if (socket.destroyed || socket.writableEnded) return;
  socket.once('error', () => socket.destroy());
  socket.end(
    `HTTP/1.1 ${statusCode} ${statusText}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`,
    () => socket.destroy()
  );
};

export const createYjsGateway = ({
  path = '/yjs/',
  authorize = getRealtimeAccess,
  persistence = createDocumentPersistence(),
  handshakeTimeoutMs = 15000,
} = {}) => {
  if (activeGateway)
    throw new Error('Only one Yjs gateway is allowed per process');
  if (!path.startsWith('/') || !path.endsWith('/'))
    throw new Error('Yjs path must start and end with /');
  activeGateway = true;
  const initializations = new Set();
  const upgrades = new Set();
  const pendingSockets = new Set();
  const webSocketServer = new WebSocketServer({ noServer: true });
  let shuttingDown = false;
  let closePromise;

  setContentInitializor((ydoc) => {
    const room = parseRoomName(ydoc.name);
    if (!room) throw new Error('Invalid Yjs room name');
    const initialization = persistence.bind(room.tabId, ydoc);
    initializations.add(initialization);
    return initialization.finally(() => initializations.delete(initialization));
  });
  setPersistence({
    provider: null,
    bindState: () => {},
    // Wait for the final Mongo snapshot before y-websocket releases the room.
    writeState: (roomName) => persistence.close(parseRoomName(roomName).tabId),
  });

  // Báo cho mọi người đang mở bất kỳ tab nào của tài liệu tải lại danh sách
  // tab. Người đang ở tab vừa bị xóa bị đóng kết nối ngay, không chờ guard.
  const onTabsChanged = ({ documentId, deletedTabId }) => {
    const message = encodeTabsMessage({ deletedTabId });
    docs.forEach((ydoc, roomName) => {
      const room = parseRoomName(roomName);
      if (room?.documentId !== documentId) return;
      ydoc.conns?.forEach((_clients, socket) => {
        if (socket.readyState !== 1) return;
        socket.send(message, (error) => {
          if (error) socket.terminate();
        });
        if (room.tabId === deletedTabId) socket.close(4004, 'tab-deleted');
      });
    });
  };
  realtimeEvents.on(TABS_CHANGED, onTabsChanged);

  const authorizeConnection = async (request, roomName) => {
    const ticket = new URL(request.url, 'http://localhost').searchParams.get(
      'ticket'
    );
    if (!ticket || !process.env.JWT_SECRET) {
      return false;
    }

    let claims;
    try {
      claims = jwt.verify(ticket, process.env.JWT_SECRET, {
        audience: 'yjs-websocket',
        issuer: 'collab-backend',
      });
    } catch {
      return false;
    }

    const room = parseRoomName(roomName);
    if (
      !room ||
      claims.purpose !== 'yjs-connect' ||
      String(claims.documentId).toLowerCase() !== room.documentId ||
      // Vé cũ không có tabId chỉ mở được tab mặc định.
      String(claims.tabId ?? claims.documentId).toLowerCase() !== room.tabId ||
      !claims.workspaceId ||
      !claims.sub
    ) {
      return false;
    }

    const identity = {
      documentId: room.documentId,
      tabId: room.tabId,
      workspaceId: claims.workspaceId,
      userId: claims.sub,
      sessionVersion: claims.sessionVersion ?? 0,
    };
    const access = await authorize(identity);
    return access.role ? { identity, role: access.role } : null;
  };

  const handleUpgrade = (request, socket, head) => {
    let pathname;
    try {
      pathname = new URL(request.url, 'http://localhost').pathname;
    } catch {
      rejectUpgrade(socket, 400, 'Bad Request');
      return;
    }
    if (!pathname.startsWith(path)) {
      rejectUpgrade(socket, 404, 'Not Found');
      return;
    }
    if (shuttingDown) {
      rejectUpgrade(socket, 503, 'Service Unavailable');
      return;
    }
    let requestedRoom;
    try {
      requestedRoom = decodeURIComponent(pathname.slice(path.length));
    } catch {
      rejectUpgrade(socket, 400, 'Bad Request');
      return;
    }
    const room = parseRoomName(requestedRoom);
    if (!room) {
      rejectUpgrade(socket, 400, 'Bad Request');
      return;
    }
    const { roomName } = room;
    pendingSockets.add(socket);
    const onError = () => socket.destroy();
    socket.on('error', onError);
    const timeout = setTimeout(() => socket.destroy(), handshakeTimeoutMs);
    timeout.unref?.();
    const operation = (async () => {
      await authorizeConnection(request, roomName)
        .then(async (authorized) => {
          if (shuttingDown) {
            rejectUpgrade(socket, 503, 'Service Unavailable');
            return;
          }
          if (!authorized) {
            rejectUpgrade(socket, 403, 'Forbidden');
            return;
          }

          if (socket.destroyed || socket.writableEnded) return;
          const ydoc = getYDoc(roomName);
          try {
            await ydoc.whenInitialized;
          } catch (error) {
            if (docs.get(roomName) === ydoc) docs.delete(roomName);
            ydoc.destroy();
            console.error(`Failed to initialize Yjs room ${roomName}:`, error);
            rejectUpgrade(socket, 500, 'Internal Server Error');
            return;
          }

          if (socket.destroyed || socket.writableEnded) return;
          if (shuttingDown) {
            rejectUpgrade(socket, 503, 'Service Unavailable');
            return;
          }
          // Initialization may involve slow storage I/O; recheck before sending data.
          const currentAccess = await authorize(authorized.identity);
          if (shuttingDown) {
            rejectUpgrade(socket, 503, 'Service Unavailable');
            return;
          }
          if (!currentAccess.role || socket.destroyed) {
            if (!socket.destroyed) rejectUpgrade(socket, 403, 'Forbidden');
            return;
          }
          webSocketServer.handleUpgrade(request, socket, head, (webSocket) => {
            clearTimeout(timeout);
            setupDocumentConnection(webSocket, request, {
              docName: roomName,
              readOnly: currentAccess.role === 'viewer',
              role: currentAccess.role,
              authorize: () => authorize(authorized.identity),
            });
            persistence.sendStatus(room.tabId, webSocket);
          });
        })
        .catch((error) => {
          console.error('Failed to authorize Yjs WebSocket connection:', error);
          rejectUpgrade(socket, 500, 'Internal Server Error');
        });
    })().finally(() => {
      clearTimeout(timeout);
      socket.off('error', onError);
      pendingSockets.delete(socket);
      upgrades.delete(operation);
    });
    upgrades.add(operation);
  };

  return {
    handleUpgrade,
    close() {
      if (!closePromise) {
        shuttingDown = true;
        realtimeEvents.off(TABS_CHANGED, onTabsChanged);
        // Reject in-progress handshakes before waiting for their database work.
        pendingSockets.forEach((socket) =>
          rejectUpgrade(socket, 503, 'Service Unavailable')
        );
        closePromise = (async () => {
          await Promise.allSettled([...upgrades]);
          await Promise.allSettled([...initializations]);
          await Promise.all(
            [...webSocketServer.clients].map(drainRealtimeMessages)
          );
          webSocketServer.clients.forEach((socket) => socket.terminate());
          await persistence.closeAll();
          docs.forEach((doc) => doc.destroy());
          docs.clear();
          await new Promise((resolve) => webSocketServer.close(resolve));
          setPersistence(null);
          setContentInitializor(() => Promise.resolve());
          activeGateway = false;
        })();
      }
      return closePromise;
    },
  };
};
