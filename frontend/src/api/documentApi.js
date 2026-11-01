import axiosClient from './axiosClient';

export const documentApi = {
  getDocuments: (workspaceId) =>
    axiosClient.get(`/workspaces/${workspaceId}/documents`),
  getDocument: (workspaceId, documentId) =>
    axiosClient.get(`/workspaces/${workspaceId}/documents/${documentId}`),
  createDocument: (workspaceId, data) =>
    axiosClient.post(`/workspaces/${workspaceId}/documents`, data),
};
