import axios from 'axios';

// Đặt VITE_API_URL trong frontend/.env.local khi API không chạy ở địa chỉ mặc định.
const axiosClient = axios.create({
  baseURL: import.meta.env.VITE_API_URL || 'http://localhost:5000/api',
  withCredentials: true,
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

let refreshRequest = null;

axiosClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const request = error.config;
    const sentToken = error.config?.headers?.Authorization;
    if (
      error.response?.status === 401 &&
      !request?._retriedAfterRefresh &&
      ![
        '/auth/login',
        '/auth/register',
        '/auth/google',
        '/auth/refresh',
        '/auth/logout',
        '/auth/forgot-password',
        '/auth/reset-password',
      ].includes(request?.url) &&
      sentToken &&
      sentToken === `Bearer ${localStorage.getItem('token')}`
    ) {
      request._retriedAfterRefresh = true;
      try {
        if (!refreshRequest) {
          refreshRequest = axiosClient.post('/auth/refresh').finally(() => {
            refreshRequest = null;
          });
        }
        const response = await refreshRequest;
        const newToken = response.data.token;
        localStorage.setItem('token', newToken);
        window.dispatchEvent(new Event('auth:token-refreshed'));
        request.headers.Authorization = `Bearer ${newToken}`;
        return axiosClient(request);
      } catch (refreshError) {
        window.dispatchEvent(new Event('auth:expired'));
      }
    }
    return Promise.reject(error);
  }
);

export default axiosClient;
