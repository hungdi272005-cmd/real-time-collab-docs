import dotenv from 'dotenv';
import http from 'node:http';
import { createRequire } from 'node:module';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { WebSocketServer } from 'ws';
import {
  getRealtimeAccess,
  drainRealtimeMessages,
} from './services/realtimeAuthorization.js';
import { setupDocumentConnection } from './utils/readOnlyYjsConnection.js';
import { createDocumentPersistence } from './services/documentPersistence.js';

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
const persistence = createDocumentPersistence();
const initializations = new Set();
let shuttingDown = false;

const getDocumentIdFromRoom = (roomName) => {
  const match = /^document:([a-f\d]{24})$/i.exec(roomName);
  return match?.[1] || null;
};

setContentInitializor((ydoc) => {
  const documentId = getDocumentIdFromRoom(ydoc.name);
  if (!documentId) throw new Error('Invalid Yjs room name');
  const initialization = persistence.bind(documentId, ydoc);
  initializations.add(initialization);
  return initialization.finally(() => initializations.delete(initialization));
});

setPersistence({
  provider: null,
  bindState: () => {},
  // Keep this promise pending on storage failures. y-websocket must not destroy
  // the last in-memory copy until the final snapshot has actually been saved.
  writeState: (roomName) => persistence.close(getDocumentIdFromRoom(roomName)),
});

const server = http.createServer((request, response) => {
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
    documentId,
    workspaceId: claims.workspaceId,
    userId: claims.sub,
    sessionVersion: claims.sessionVersion ?? 0,
  };
  const access = await getRealtimeAccess(identity);
  return access.role ? { identity, role: access.role } : null;
};

server.on('upgrade', (request, socket, head) => {
  if (shuttingDown) {
    rejectUpgrade(socket, 503, 'Service Unavailable');
    return;
  }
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
      if (shuttingDown) {
        rejectUpgrade(socket, 503, 'Service Unavailable');
        return;
      }
      if (!authorized) {
        rejectUpgrade(socket, 403, 'Forbidden');
        return;
      }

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

      if (socket.destroyed) return;
      if (shuttingDown) {
        rejectUpgrade(socket, 503, 'Service Unavailable');
        return;
      }
      // Initialization may involve slow storage I/O; recheck before sending data.
      const currentAccess = await getRealtimeAccess(authorized.identity);
      if (shuttingDown) {
        rejectUpgrade(socket, 503, 'Service Unavailable');
        return;
      }
      if (!currentAccess.role || socket.destroyed) {
        if (!socket.destroyed) rejectUpgrade(socket, 403, 'Forbidden');
        return;
      }
      webSocketServer.handleUpgrade(request, socket, head, (webSocket) => {
        setupDocumentConnection(webSocket, request, {
          docName: roomName,
          readOnly: currentAccess.role === 'viewer',
          role: currentAccess.role,
          authorize: () => getRealtimeAccess(authorized.identity),
        });
        persistence.sendStatus(getDocumentIdFromRoom(roomName), webSocket);
      });
    })
    .catch((error) => {
      console.error('Failed to authorize Yjs WebSocket connection:', error);
      rejectUpgrade(socket, 500, 'Internal Server Error');
    });
});

const shutdown = async () => {
  if (shuttingDown) return;
  shuttingDown = true;
  server.close();
  const deadline = setTimeout(() => {
    console.error(
      'Yjs shutdown timed out: some unconfirmed edits could not be saved'
    );
    process.exit(1);
  }, 25000);
  try {
    await Promise.allSettled([...initializations]);
    await Promise.all([...webSocketServer.clients].map(drainRealtimeMessages));
    webSocketServer.clients.forEach((socket) => socket.terminate());
    await persistence.closeAll();
    docs.forEach((doc) => doc.destroy());
    docs.clear();
    await mongoose.disconnect();
  } catch (error) {
    console.error('Failed to flush documents on shutdown:', error);
    process.exitCode = 1;
  } finally {
    clearTimeout(deadline);
  }
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

const start = async () => {
  if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
    throw new Error('YJS_PORT must be a valid TCP port');
  }
  if (!process.env.MONGODB_URI) {
    throw new Error('MONGODB_URI is not configured');
  }
  if (!process.env.JWT_SECRET) {
    throw new Error('JWT_SECRET is not configured');
  }

  await mongoose.connect(process.env.MONGODB_URI);
  server.listen(PORT, HOST, () => {
    console.log(`Yjs WebSocket server listening at ws://${HOST}:${PORT}`);
  });
};

start().catch((error) => {
  console.error('Failed to start Yjs WebSocket server:', error);
  process.exitCode = 1;
});
