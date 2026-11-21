import http from 'node:http';
import mongoose from 'mongoose';
import app, { allowedOrigins } from './app.js';
import { attachChatSocket } from './socket/chatSocket.js';
import { createYjsGateway, rejectUpgrade } from './socket/yjsGateway.js';

export const createUnifiedServer = ({ yjsOptions, chatOptions } = {}) => {
  let stopping = false;
  let closePromise;
  const yjs = createYjsGateway(yjsOptions);
  const server = http.createServer((request, response) => {
    if (request.url?.split('?')[0] === '/health') {
      const ready = !stopping && mongoose.connection.readyState === 1;
      response.writeHead(ready ? 200 : 503, {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
      });
      response.end(JSON.stringify({ status: ready ? 'ok' : 'unavailable' }));
      return;
    }
    if (stopping) {
      response.writeHead(503, { Connection: 'close' });
      response.end('Server is shutting down');
      return;
    }
    app(request, response);
  });
  // Engine.IO must leave non-chat upgrades to the Yjs gateway, even if Mongo is slow.
  const chat = attachChatSocket(server, {
    ...chatOptions,
    corsOrigins: allowedOrigins,
    destroyUpgrade: false,
  });
  server.on('upgrade', (request, socket, head) => {
    // Engine.IO already owns this path. Never pass its socket to another handler.
    if (request.url?.startsWith('/socket.io/')) return;
    if (stopping) {
      rejectUpgrade(socket, 503, 'Service Unavailable');
      return;
    }
    yjs.handleUpgrade(request, socket, head);
  });
  return {
    server,
    close() {
      if (!closePromise) {
        stopping = true;
        closePromise = (async () => {
          // Stop chat and new HTTP connections while Yjs drains accepted updates.
          const closingChat = chat.close();
          await yjs.close();
          server.closeIdleConnections?.();
          await closingChat;
        })();
      }
      return closePromise;
    },
  };
};
