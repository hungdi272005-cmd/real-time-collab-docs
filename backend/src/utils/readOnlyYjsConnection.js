import { createRequire } from 'node:module';
import { guardRealtimeMessages } from '../services/realtimeAuthorization.js';

const require = createRequire(import.meta.url);
const decoding = require('lib0/decoding');
const { messageYjsSyncStep1 } = require('y-protocols/sync');
const { setupWSConnection } = require('y-websocket/bin/utils');

// y-websocket v2 has no read-only option. Keep its room lifecycle, heartbeat
// and outgoing broadcasts, but guard its incoming message handler for viewers.
export const setupDocumentConnection = (
  socket,
  request,
  { docName, readOnly, authorize, role }
) => {
  const existingListeners = new Set(socket.listeners('message'));
  setupWSConnection(socket, request, { docName });
  if (!readOnly && !authorize) return;

  const handlers = socket
    .listeners('message')
    .filter((handler) => !existingListeners.has(handler));
  handlers.forEach((handler) => socket.off('message', handler));
  const handleMessage = (message) => {
    try {
      const decoder = decoding.createDecoder(new Uint8Array(message));
      const messageType = decoding.readVarUint(decoder);
      // SyncStep1 requests server state; SyncStep2 and Update can mutate it.
      // Ignore both write types, including the normal client's initial reply.
      if (
        readOnly &&
        messageType === 0 &&
        decoding.readVarUint(decoder) !== messageYjsSyncStep1
      )
        return;
      if (messageType !== 0 && messageType !== 1 && messageType !== 3) return;
      handlers.forEach((handler) => handler(message));
    } catch {
      socket.close(1008, 'Invalid Yjs message');
    }
  };
  if (authorize)
    guardRealtimeMessages(socket, handleMessage, { authorize, role });
  else socket.on('message', handleMessage);
};
