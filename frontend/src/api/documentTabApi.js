import axiosClient from './axiosClient';

const path = (workspaceId, documentId) =>
  `/workspaces/${workspaceId}/documents/${documentId}/tabs`;

export const documentTabApi = {
  list: (workspaceId, documentId, config) =>
    axiosClient.get(path(workspaceId, documentId), config),
  content: (workspaceId, documentId, config) =>
    axiosClient.get(`${path(workspaceId, documentId)}/content`, config),
  create: (workspaceId, documentId, data = {}) =>
    axiosClient.post(path(workspaceId, documentId), data),
  rename: (workspaceId, documentId, tabId, title) =>
    axiosClient.patch(`${path(workspaceId, documentId)}/${tabId}`, { title }),
  move: (workspaceId, documentId, tabId, afterTabId) =>
    axiosClient.post(`${path(workspaceId, documentId)}/${tabId}/move`, {
      afterTabId,
    }),
  remove: (workspaceId, documentId, tabId) =>
    axiosClient.delete(`${path(workspaceId, documentId)}/${tabId}`),
};
