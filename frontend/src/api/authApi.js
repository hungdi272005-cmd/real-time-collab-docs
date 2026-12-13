import axiosClient from './axiosClient';

export const authApi = {
  changePassword: (data) => axiosClient.post('/auth/change-password', data),
  forgotPassword: (data) => axiosClient.post('/auth/forgot-password', data),
  resetPassword: (data) => axiosClient.post('/auth/reset-password', data),
  register: (data) => {
    return axiosClient.post('/auth/register', data);
  },
  login: (data) => {
    return axiosClient.post('/auth/login', data);
  },
  googleLogin: (credential) => axiosClient.post('/auth/google', { credential }),
  refresh: () => axiosClient.post('/auth/refresh'),
  logout: () => axiosClient.post('/auth/logout'),
  linkGoogle: (credential) =>
    axiosClient.post('/auth/google/link', { credential }),
};
