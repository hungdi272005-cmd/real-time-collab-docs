import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import authRoutes from './routes/authRoutes.js';
import documentRoutes from './routes/documentRoutes.js';
import workspaceRoutes from './routes/workspaceRoutes.js';
import commentRoutes from './routes/commentRoutes.js';
import documentTabRoutes from './routes/documentTabRoutes.js';
import aiRoutes from './routes/aiRoutes.js';
import { setupSwagger } from './config/swagger.js';
import { handleAppError } from './utils/controllerError.js';

// Load biến môi trường từ file .env
dotenv.config();

const DEFAULT_CORS_ORIGINS = 'http://localhost:5173,http://127.0.0.1:5173';

// Chỉ các origin trong CORS_ORIGINS (phân tách bằng dấu phẩy) được gọi API từ
// trình duyệt. Request không có header Origin (curl, test, server khác) không
// thuộc phạm vi CORS nên vẫn đi qua.
export const allowedOrigins = (process.env.CORS_ORIGINS || DEFAULT_CORS_ORIGINS)
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

const app = express();
app.disable('x-powered-by');
if (process.env.TRUST_PROXY) {
  const hops = Number(process.env.TRUST_PROXY);
  if (!Number.isSafeInteger(hops) || hops < 0)
    throw new Error('TRUST_PROXY must be a non-negative hop count');
  app.set('trust proxy', hops);
}

// Middleware
app.use(cors({ origin: allowedOrigins, credentials: true }));
app.use(express.json()); // Giúp đọc được JSON gửi lên từ Client

// Thiết lập Swagger UI
setupSwagger(app);

// Đăng ký API Routes
app.use('/api/auth', authRoutes);
app.use('/api/workspaces', workspaceRoutes);
app.use(
  '/api/workspaces/:workspaceId/documents/:documentId/comments',
  commentRoutes
);
app.use(
  '/api/workspaces/:workspaceId/documents/:documentId/tabs',
  documentTabRoutes
);
app.use('/api/workspaces/:workspaceId/documents/:documentId/ai', aiRoutes);
app.use('/api/workspaces/:workspaceId/documents', documentRoutes);

// Route mặc định kiểm tra server
app.get('/', (req, res) => {
  res.send('API Server is running... Truy cập /api-docs để xem tài liệu API.');
});

app.use(handleAppError);

export default app;
