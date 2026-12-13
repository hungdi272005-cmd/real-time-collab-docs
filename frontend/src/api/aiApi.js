import axiosClient from './axiosClient';

const path = (workspaceId, documentId) =>
  `/workspaces/${workspaceId}/documents/${documentId}/ai`;

export const aiApi = {
  config: (workspaceId, documentId, tabId, signal) =>
    axiosClient.get(path(workspaceId, documentId), {
      params: { tabId },
      signal,
    }),
  // timeout phía client dài hơn timeout của server một chút để ưu tiên nhận
  // thông báo lỗi 504 rõ ràng từ server.
  assist: (workspaceId, documentId, body, { signal, timeout } = {}) =>
    axiosClient.post(`${path(workspaceId, documentId)}/assist`, body, {
      signal,
      timeout,
    }),
};
