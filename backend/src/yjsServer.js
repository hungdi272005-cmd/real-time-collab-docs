// Optional legacy runner for isolated Yjs tests; npm start uses the unified server.
import dotenv from 'dotenv';
import http from 'node:http';
import { createYjsGateway } from './socket/yjsGateway.js';
import { runServer } from './serverRuntime.js';

dotenv.config();
runServer({
  createServer: () => {
    const yjs = createYjsGateway({ path: '/' });
    const server = http.createServer((_request, response) =>
      response.end('Yjs WebSocket server is running')
    );
    server.on('upgrade', yjs.handleUpgrade);
    let closePromise;
    return {
      server,
      close() {
        if (!closePromise)
          closePromise = (async () => {
            const closing = new Promise((resolve) => server.close(resolve));
            await yjs.close();
            await closing;
          })();
        return closePromise;
      },
    };
  },
  port: Number(process.env.YJS_PORT || 1234),
  host: process.env.YJS_HOST || '127.0.0.1',
  label: 'Yjs WebSocket server',
}).catch((error) => {
  console.error('Failed to start Yjs WebSocket server:', error);
  process.exitCode = 1;
});
