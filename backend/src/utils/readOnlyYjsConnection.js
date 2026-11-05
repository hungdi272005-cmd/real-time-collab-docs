import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const decoding = require('lib0/decoding');
const { messageYjsSyncStep1 } = require('y-protocols/sync');
const { setupWSConnection } = require('y-websocket/bin/utils');

// y-websocket v2 has no read-only option. Keep its room lifecycle, heartbeat
// and outgoing broadcasts, but guard its incoming message handler for viewers.
export const setupDocumentConnection = (
  socket,
  request,
  { docName, readOnly }
) => {
  const existingListeners = new Set(socket.listeners('message'));
  setupWSConnection(socket, request, { docName });
  if (!readOnly) return;

  const handlers = socket
    .listeners('message')
    .filter((handler) => !existingListeners.has(handler));
  handlers.forEach((handler) => socket.off('message', handler));
  socket.on('message', (message) => {
    try {
      const decoder = decoding.createDecoder(new Uint8Array(message));
      const messageType = decoding.readVarUint(decoder);
      // SyncStep1 requests server state; SyncStep2 and Update can mutate it.
      // Ignore both write types, including the normal client's initial reply.
      if (
        messageType === 0 &&
        decoding.readVarUint(decoder) !== messageYjsSyncStep1
      )
        return;
      if (messageType !== 0 && messageType !== 1) return;
      handlers.forEach((handler) => handler(message));
    } catch {
      socket.close(1008, 'Invalid Yjs message');
    }
  });
};
