import mongoose from 'mongoose';
import { migrateDocumentTabs } from './migrations/documentTabs.js';

// Shared lifecycle for the unified server and the optional standalone Yjs runner.
export const runServer = async ({
  createServer,
  port,
  host = '0.0.0.0',
  label,
}) => {
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error('Server port must be a valid TCP port');
  if (!process.env.MONGODB_URI)
    throw new Error('MONGODB_URI is not configured');
  if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET is not configured');
  await mongoose.connect(process.env.MONGODB_URI);
  // Phải xong trước khi nhận kết nối: index unique cũ chặn tab thứ hai.
  try {
    await migrateDocumentTabs();
  } catch (error) {
    await mongoose.disconnect();
    throw error;
  }
  let instance;
  try {
    instance = createServer();
    await new Promise((resolve, reject) => {
      instance.server.once('error', reject);
      instance.server.listen(port, host, () => {
        instance.server.off('error', reject);
        resolve();
      });
    });
  } catch (error) {
    if (instance) await instance.close();
    await mongoose.disconnect();
    throw error;
  }
  console.log(
    `${label} listening at http://${host}:${instance.server.address().port}`
  );
  let shutdownPromise;
  const shutdown = () => {
    if (shutdownPromise) return shutdownPromise;
    const deadline = setTimeout(() => {
      console.error(
        'Server shutdown timed out: some unconfirmed edits could not be saved'
      );
      process.exit(1);
    }, 25000);
    shutdownPromise = (async () => {
      try {
        await instance.close();
        await mongoose.disconnect();
      } catch (error) {
        console.error('Failed to flush documents on shutdown:', error);
        process.exitCode = 1;
      } finally {
        clearTimeout(deadline);
      }
    })();
    return shutdownPromise;
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
  return instance;
};
