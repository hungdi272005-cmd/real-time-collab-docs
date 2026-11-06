import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const encoding = require('lib0/encoding');

// Loại message riêng (ngoài 0-3 của y-websocket) để báo trạng thái lưu cho client.
// Phải khớp với frontend/src/yjs/ticketedConnection.js.
export const MESSAGE_SAVE_STATUS = 100;
export const SAVE_STATUS_CODES = ['saved', 'error'];

export const encodeSaveStatus = (status) => {
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MESSAGE_SAVE_STATUS);
  const code = SAVE_STATUS_CODES.indexOf(status);
  encoding.writeVarUint(encoder, code === -1 ? 1 : code);
  return encoding.toUint8Array(encoder);
};
