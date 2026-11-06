import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const decoding = require('lib0/decoding');
const { messageYjsSyncStep1 } = require('y-protocols/sync');
const { setupWSConnection } = require('y-websocket/bin/utils');

// SyncStep1 requests server state and Awareness only carries presence;
// SyncStep2 and Update can mutate the document. Throws on malformed frames.
const isReadOnlySafe = (message) => {
  const decoder = decoding.createDecoder(new Uint8Array(message));
  const messageType = decoding.readVarUint(decoder);
  if (messageType === 0)
    return decoding.readVarUint(decoder) === messageYjsSyncStep1;
  return messageType === 1;
};

// y-websocket v2 has no read-only option. Keep its room lifecycle, heartbeat
// and outgoing broadcasts, but guard its incoming message handler.
// The returned access object can be changed while the socket is open:
// readOnly = true drops writes immediately, revoked = true drops everything.
export const setupDocumentConnection = (
  socket,
  request,
  { docName, readOnly }
) => {
  const access = { readOnly: Boolean(readOnly), revoked: false };
  const existingListeners = new Set(socket.listeners('message'));
  setupWSConnection(socket, request, { docName });

  const handlers = socket
    .listeners('message')
    .filter((handler) => !existingListeners.has(handler));
  handlers.forEach((handler) => socket.off('message', handler));
  socket.on('message', (message) => {
    if (access.revoked) return;
    if (access.readOnly) {
      try {
        // Ignore write types, including the normal client's initial reply.
        if (!isReadOnlySafe(message)) return;
      } catch {
        socket.close(1008, 'Invalid Yjs message');
        return;
      }
    }
    handlers.forEach((handler) => handler(message));
  });
  return access;
};
