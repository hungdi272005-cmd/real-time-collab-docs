import axiosClient from './axiosClient';

export const workspaceApi = {
  renameWorkspace: (id, name) =>
    axiosClient.patch(`/workspaces/${id}`, { name }),
  deleteWorkspace: (id) => axiosClient.delete(`/workspaces/${id}`),
  getMembers: (workspaceId, config) =>
    axiosClient.get(`/workspaces/${workspaceId}/members`, config),
  inviteMember: (workspaceId, userId) =>
    axiosClient.post(`/workspaces/${workspaceId}/members`, { userId }),
  updateMemberRole: (workspaceId, userId, role) =>
    axiosClient.patch(`/workspaces/${workspaceId}/members/${userId}/role`, {
      role,
    }),
  removeMember: (workspaceId, userId) =>
    axiosClient.delete(`/workspaces/${workspaceId}/members/${userId}`),
  getActivities: (workspaceId, config) =>
    axiosClient.get(`/workspaces/${workspaceId}/activities`, config),
  // Lấy danh sách workspace mà người dùng tham gia
  getWorkspaces: (config) => {
    return axiosClient.get('/workspaces', config);
  },

  // Tạo workspace mới
  createWorkspace: (data) => {
    return axiosClient.post('/workspaces', data);
  },
};
