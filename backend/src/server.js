import dotenv from 'dotenv';
import { createUnifiedServer } from './unifiedServer.js';
import { runServer } from './serverRuntime.js';

dotenv.config();
runServer({
  createServer: createUnifiedServer,
  port: Number(process.env.PORT || 5000),
  host: process.env.HOST || '0.0.0.0',
  label: 'Unified API/chat/Yjs server',
}).catch((error) => {
  console.error('Failed to start unified server:', error);
  process.exitCode = 1;
});
