import dotenv from 'dotenv';
import { once } from 'node:events';
import http from 'node:http';
import { createRequire } from 'node:module';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { WebSocket, WebSocketServer } from 'ws';
import { setupDocumentConnection } from './utils/readOnlyYjsConnection.js';
import { encodeSaveStatus } from './utils/saveStatusMessage.js';
import {
  checkDocumentAccess,
  createConnectionRegistry,
  handleAccessChangedRequest,
} from './utils/yjsAccessControl.js';
import { createYjsPersistence } from './utils/yjsPersistence.js';

dotenv.config();

const require = createRequire(import.meta.url);
const {
  docs,
  getYDoc,
  setContentInitializor,
  setPersistence,
} = require('y-websocket/bin/utils');

const HOST = process.env.YJS_HOST || '127.0.0.1';
const PORT = Number(process.env.YJS_PORT || 1234);
// Lưới an toàn khi API không báo được thay đổi quyền (Yjs server tạm tắt, lỗi mạng).
const ACCESS_RECHECK_MS = Number(process.env.YJS_ACCESS_RECHECK_MS || 30000);
const connectionRegistry = createConnectionRegistry();

const getDocumentIdFromRoom = (roomName) => {
  const match = /^document:([a-f\d]{24})$/i.exec(roomName);
  return match?.[1] || null;
};

const sendSaveStatus = (socket, status) => {
  if (socket.readyState !== WebSocket.OPEN) return;
  socket.send(encodeSaveStatus(status), (error) => {
    if (error) console.error('Failed to send save status:', error);
  });
};

const persistence = createYjsPersistence({
  onStatusChange: (documentId, status) => {
    const room = docs.get(`document:${documentId}`);
    room?.conns.forEach((_, socket) => sendSaveStatus(socket, status));
  },
});

setContentInitializor(async (ydoc) => {
  const documentId = getDocumentIdFromRoom(ydoc.name);
  if (!documentId) {
    throw new Error('Invalid Yjs room name');
  }
  await persistence.initialize(ydoc, documentId);
});

setPersistence({
  provider: null,
  bindState: () => {},
  writeState: async (roomName, ydoc) => {
    const documentId = getDocumentIdFromRoom(roomName);
    if (documentId) await persistence.compact(documentId, ydoc);
  },
});

const server = http.createServer((request, response) => {
  if (request.method === 'POST' && request.url === '/internal/access-changed') {
    handleAccessChangedRequest(request, response, connectionRegistry);
    return;
  }
  response.writeHead(200, { 'Content-Type': 'text/plain' });
  response.end('Yjs WebSocket server is running');
});

const webSocketServer = new WebSocketServer({ noServer: true });

const rejectUpgrade = (socket, statusCode, statusText) => {
  socket.write(
    `HTTP/1.1 ${statusCode} ${statusText}\r\nConnection: close\r\n\r\n`
  );
  socket.destroy();
};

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

  const documentId = getDocumentIdFromRoom(roomName);
  if (
    !documentId ||
    claims.purpose !== 'yjs-connect' ||
    claims.documentId !== documentId ||
    !claims.workspaceId ||
    !claims.sub
  ) {
    return false;
  }

  const identity = {
    workspaceId: claims.workspaceId,
    userId: claims.sub,
    documentId,
  };
  // Use current membership, never trust a role from an older ticket.
  const access = await checkDocumentAccess(identity);
  return access ? { ...access, identity } : null;
};

server.on('upgrade', (request, socket, head) => {
  let roomName;
  try {
    roomName = decodeURIComponent(
      new URL(request.url, 'http://localhost').pathname.slice(1)
    );
  } catch {
    rejectUpgrade(socket, 400, 'Bad Request');
    return;
  }

  authorizeConnection(request, roomName)
    .then(async (authorized) => {
      if (!authorized) {
        rejectUpgrade(socket, 403, 'Forbidden');
        return;
      }

      const ydoc = getYDoc(roomName);
      try {
        await ydoc.whenInitialized;
      } catch (error) {
        docs.delete(roomName);
        ydoc.destroy();
        console.error(`Failed to initialize Yjs room ${roomName}:`, error);
        rejectUpgrade(socket, 500, 'Internal Server Error');
        return;
      }

      webSocketServer.handleUpgrade(request, socket, head, (webSocket) => {
        const access = setupDocumentConnection(webSocket, request, {
          docName: roomName,
          readOnly: authorized.readOnly,
        });
        const { identity } = authorized;
        connectionRegistry.register(webSocket, identity, access);
        // Quyền có thể đổi trong lúc phòng đang nạp, trước khi kết nối được
        // đăng ký để nhận thông báo: kiểm tra lại một lần.
        connectionRegistry.revalidate(identity).catch((error) => {
          console.error('Failed to recheck new Yjs connection:', error);
        });
        if (persistence.getStatus(identity.documentId) === 'error') {
          sendSaveStatus(webSocket, 'error');
        }
      });
    })
    .catch((error) => {
      console.error('Failed to authorize Yjs WebSocket connection:', error);
      rejectUpgrade(socket, 500, 'Internal Server Error');
    });
});

const start = async () => {
  if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
    throw new Error('YJS_PORT must be a valid TCP port');
  }
  if (!Number.isFinite(ACCESS_RECHECK_MS) || ACCESS_RECHECK_MS < 1000) {
    throw new Error('YJS_ACCESS_RECHECK_MS must be at least 1000');
  }
  if (!process.env.MONGODB_URI) {
    throw new Error('MONGODB_URI is not configured');
  }
  if (!process.env.JWT_SECRET) {
    throw new Error('JWT_SECRET is not configured');
  }

  await mongoose.connect(process.env.MONGODB_URI);
  setInterval(() => {
    connectionRegistry.revalidate().catch((error) => {
      console.error('Failed to recheck Yjs connections:', error);
    });
  }, ACCESS_RECHECK_MS).unref();
  server.listen(PORT, HOST, () => {
    console.log(`Yjs WebSocket server listening at ws://${HOST}:${PORT}`);
  });
};

// Đóng phòng gọn gàng để gộp và lưu nội dung trước khi tắt process.
let shuttingDown = false;
const shutdown = async (signal) => {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`${signal} received, saving open Yjs documents...`);
  server.close();
  // Đóng socket sẽ kích hoạt writeState (gộp + lưu) cho từng phòng.
  const sockets = [...webSocketServer.clients];
  const closed = sockets.map((socket) => once(socket, 'close'));
  sockets.forEach((socket) => socket.terminate());
  await Promise.all(closed);
  await persistence.flush();
  if (persistence.hasUnsaved()) {
    console.error('Some Yjs documents could not be saved before shutdown');
    process.exitCode = 1;
  }
  await mongoose.disconnect();
  process.exit();
};
['SIGINT', 'SIGTERM'].forEach((signal) =>
  process.once(signal, () => shutdown(signal))
);

start().catch((error) => {
  console.error('Failed to start Yjs WebSocket server:', error);
  process.exitCode = 1;
});
