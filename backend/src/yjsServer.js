import dotenv from 'dotenv';
import http from 'node:http';
import { createRequire } from 'node:module';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { WebSocketServer } from 'ws';
import Document from './models/Document.js';
import DocumentState from './models/DocumentState.js';
import DocumentUpdate from './models/DocumentUpdate.js';
import WorkspaceMember from './models/WorkspaceMember.js';
import { setupDocumentConnection } from './utils/readOnlyYjsConnection.js';
import { editorSchema } from './utils/editorSchema.js';

dotenv.config();

const require = createRequire(import.meta.url);
const Y = require('yjs');
const {
  prosemirrorJSONToYDoc,
  yDocToProsemirrorJSON,
} = require('y-prosemirror');
const {
  docs,
  getYDoc,
  setContentInitializor,
  setPersistence,
} = require('y-websocket/bin/utils');

const HOST = process.env.YJS_HOST || '127.0.0.1';
const PORT = Number(process.env.YJS_PORT || 1234);
const RESTORE_ORIGIN = Symbol('mongo-restore');
const persistenceFailures = new Set();
const persistenceQueues = new Map();
const compactions = new Map();
const EMPTY_TIPTAP_DOCUMENT = {
  type: 'doc',
  content: [{ type: 'paragraph' }],
};

const publishPersistenceState = (ydoc, status, stateVector) => {
  const localState = ydoc.awareness.getLocalState() || {};
  // y-websocket starts server awareness with a null local state. In that case
  // setLocalStateField is a no-op, so initialize the object before publishing.
  ydoc.awareness.setLocalState({
    ...localState,
    persistence: {
      status,
      stateVector: Buffer.from(stateVector).toString('base64'),
      updatedAt: Date.now(),
    },
  });
};

const getDocumentIdFromRoom = (roomName) => {
  const match = /^document:([a-f\d]{24})$/i.exec(roomName);
  return match?.[1] || null;
};

setContentInitializor(async (ydoc) => {
  const documentId = getDocumentIdFromRoom(ydoc.name);
  if (!documentId) {
    throw new Error('Invalid Yjs room name');
  }

  // Phòng vừa đóng có thể đang gộp update; đọc lúc đó sẽ thiếu dữ liệu.
  await compactions.get(documentId);
  persistenceFailures.delete(documentId);

  const document = await Document.findOne({
    _id: documentId,
    isDeleted: { $ne: true },
  }).select('content');

  if (!document) {
    throw new Error('Document does not exist or has been deleted');
  }

  const [state, updates] = await Promise.all([
    DocumentState.findOne({ documentId }).select('snapshot'),
    DocumentUpdate.find({ documentId })
      .sort({ createdAt: 1, _id: 1 })
      .select('updateData'),
  ]);

  if (state || updates.length > 0) {
    if (state) {
      Y.applyUpdate(ydoc, state.snapshot, RESTORE_ORIGIN);
    }
    for (const { updateData } of updates) {
      Y.applyUpdate(ydoc, updateData, RESTORE_ORIGIN);
    }
  } else {
    const initialYDoc = prosemirrorJSONToYDoc(
      editorSchema,
      document.content || EMPTY_TIPTAP_DOCUMENT,
      'prosemirror'
    );
    try {
      const initialUpdate = Y.encodeStateAsUpdate(initialYDoc);
      Y.applyUpdate(ydoc, initialUpdate, RESTORE_ORIGIN);
      await DocumentUpdate.create({
        documentId,
        updateData: Buffer.from(initialUpdate),
      });
    } finally {
      initialYDoc.destroy();
    }
  }

  persistenceQueues.set(documentId, Promise.resolve());

  ydoc.on('update', (update, origin) => {
    if (origin === RESTORE_ORIGIN) {
      return;
    }

    const previousWrite =
      persistenceQueues.get(documentId) || Promise.resolve();
    const stateVector = Y.encodeStateVector(ydoc);
    const nextWrite = previousWrite
      .then(async () => {
        if (persistenceFailures.has(documentId)) {
          const snapshot = Y.encodeStateAsUpdate(ydoc);
          const snapshotVector = Y.encodeStateVector(ydoc);
          await DocumentState.updateOne(
            { documentId },
            { snapshot: Buffer.from(snapshot) },
            { upsert: true }
          );
          await DocumentUpdate.deleteMany({ documentId });
          await Document.updateOne(
            { _id: documentId },
            { content: yDocToProsemirrorJSON(ydoc, 'prosemirror') }
          );
          persistenceFailures.delete(documentId);
          publishPersistenceState(ydoc, 'saved', snapshotVector);
          return;
        }
        await DocumentUpdate.create({
          documentId,
          updateData: Buffer.from(update),
        });
        publishPersistenceState(ydoc, 'saved', stateVector);
      })
      .catch((error) => {
        persistenceFailures.add(documentId);
        publishPersistenceState(ydoc, 'error', stateVector);
        console.error(
          `Failed to persist Yjs update for document ${documentId}:`,
          error
        );
      });

    persistenceQueues.set(documentId, nextWrite);
  });

  publishPersistenceState(ydoc, 'saved', Y.encodeStateVector(ydoc));
});

// Gộp snapshot cũ và các update đã lưu thành một snapshot mới, rồi xoá các update đó.
const compactDocument = async (documentId, ydoc) => {
  await persistenceQueues.get(documentId);
  persistenceQueues.delete(documentId);

  const lastUpdate = await DocumentUpdate.findOne({ documentId })
    .sort({ _id: -1 })
    .select('_id');
  if (!lastUpdate) {
    return;
  }

  await DocumentState.updateOne(
    { documentId },
    { snapshot: Buffer.from(Y.encodeStateAsUpdate(ydoc)) },
    { upsert: true }
  );
  await DocumentUpdate.deleteMany({
    documentId,
    _id: { $lte: lastUpdate._id },
  });
  await Document.updateOne(
    { _id: documentId },
    { content: yDocToProsemirrorJSON(ydoc, 'prosemirror') }
  );
};

setPersistence({
  provider: null,
  bindState: () => {},
  writeState: async (roomName, ydoc) => {
    const documentId = getDocumentIdFromRoom(roomName);
    if (!documentId) {
      return;
    }

    const compaction = compactDocument(documentId, ydoc)
      .catch((error) => {
        console.error(`Failed to compact Yjs document ${documentId}:`, error);
      })
      .finally(() => {
        if (compactions.get(documentId) === compaction) {
          compactions.delete(documentId);
        }
      });

    compactions.set(documentId, compaction);
    await compaction;
  },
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

  const [document, membership] = await Promise.all([
    Document.findOne({
      _id: documentId,
      workspaceId: claims.workspaceId,
      isDeleted: { $ne: true },
    }).select('_id'),
    WorkspaceMember.findOne({
      workspaceId: claims.workspaceId,
      userId: claims.sub,
      role: { $in: ['owner', 'editor', 'viewer'] },
      isActive: { $ne: false },
    }).select('role'),
  ]);

  // Use current membership, never trust a role from an older ticket.
  return document && membership
    ? { readOnly: membership.role === 'viewer' }
    : null;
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
        setupDocumentConnection(webSocket, request, {
          docName: roomName,
          readOnly: authorized.readOnly,
        });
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
