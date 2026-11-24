import axios from 'axios';

// Đặt VITE_API_URL trong frontend/.env.local khi API không chạy ở địa chỉ mặc định.
const axiosClient = axios.create({
  baseURL: import.meta.env.VITE_API_URL || 'http://localhost:5000/api',
  headers: {
    'Content-Type': 'application/json',
  },
});

// Tự động đính kèm token vào Header Authorization nếu người dùng đã đăng nhập
axiosClient.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

axiosClient.interceptors.response.use(
  (response) => response,
  (error) => {
    const sentToken = error.config?.headers?.Authorization;
    if (
      error.response?.status === 401 &&
      sentToken &&
      sentToken === `Bearer ${localStorage.getItem('token')}` &&
      ![
        '/auth/login',
        '/auth/register',
        '/auth/google',
        '/auth/forgot-password',
        '/auth/reset-password',
      ].includes(error.config?.url)
    ) {
      window.dispatchEvent(new Event('auth:expired'));
    }
    return Promise.reject(error);
  }
);

export default axiosClient;
