import axiosClient from './axiosClient';

export const documentApi = {
  renameDocument: (workspaceId, documentId, title) =>
    axiosClient.patch(`/workspaces/${workspaceId}/documents/${documentId}`, {
      title,
    }),
  deleteDocument: (workspaceId, documentId) =>
    axiosClient.delete(`/workspaces/${workspaceId}/documents/${documentId}`),
  getDocuments: (workspaceId, config) =>
    axiosClient.get(`/workspaces/${workspaceId}/documents`, config),
  getDocument: (workspaceId, documentId, config) =>
    axiosClient.get(
      `/workspaces/${workspaceId}/documents/${documentId}`,
      config
    ),
  createDocument: (workspaceId, data) =>
    axiosClient.post(`/workspaces/${workspaceId}/documents`, data),
  getYjsTicket: (workspaceId, documentId, config) =>
    axiosClient.post(
      `/workspaces/${workspaceId}/documents/${documentId}/yjs-ticket`,
      undefined,
      config
    ),
};
