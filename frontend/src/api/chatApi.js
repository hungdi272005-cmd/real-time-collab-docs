import { io } from 'socket.io-client';
import axiosClient from './axiosClient';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
// Socket.IO chạy chung cổng với Express API. Đặt VITE_SOCKET_URL khi khác origin.
const SOCKET_URL =
  import.meta.env.VITE_SOCKET_URL || new URL(API_URL, window.location).origin;

export const chatApi = {
  // params: { before, after, limit }
  getMessages: (workspaceId, params) =>
    axiosClient
      .get(`/workspaces/${workspaceId}/messages`, { params })
      .then(({ data }) => data),
  // Kết nối ngay; token được đọc lại ở mỗi lần kết nối lại.
  connect: () =>
    io(SOCKET_URL, {
      auth: (callback) => callback({ token: localStorage.getItem('token') }),
    }),
};
