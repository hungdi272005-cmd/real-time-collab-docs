import axiosClient from './axiosClient';
const path = (workspaceId, documentId) =>
  `/workspaces/${workspaceId}/documents/${documentId}/comments`;
export const commentApi = {
  list: (ws, doc, before, signal) =>
    axiosClient.get(path(ws, doc), { params: { before }, signal }),
  create: (ws, doc, body) => axiosClient.post(path(ws, doc), body),
  update: (ws, doc, id, body) =>
    axiosClient.patch(`${path(ws, doc)}/${id}`, body),
  remove: (ws, doc, id) => axiosClient.delete(`${path(ws, doc)}/${id}`),
  reply: (ws, doc, id, body) =>
    axiosClient.post(`${path(ws, doc)}/${id}/replies`, { body }),
  removeReply: (ws, doc, id, reply) =>
    axiosClient.delete(`${path(ws, doc)}/${id}/replies/${reply}`),
};
