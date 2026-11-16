import dotenv from 'dotenv';
import mongoose from 'mongoose';
import http from 'node:http';
import app, { allowedOrigins } from './app.js';
import { attachChatSocket } from './socket/chatSocket.js';

dotenv.config();

const PORT = process.env.PORT || 5000;

// Socket.IO (chat) dùng chung cổng với Express API.
const server = http.createServer(app);
attachChatSocket(server, { corsOrigins: allowedOrigins });

mongoose
  .connect(process.env.MONGODB_URI)
  .then(() => {
    console.log('✅ Connected to MongoDB successfully!');
    server.listen(PORT, () => {
      console.log(`🚀 Server is running on port ${PORT}`);
      console.log(
        `📖 Swagger UI available at http://localhost:${PORT}/api-docs`
      );
    });
  })
  .catch((err) => {
    console.error('❌ MongoDB connection error:', err);
  });
