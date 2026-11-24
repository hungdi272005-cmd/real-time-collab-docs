import axiosClient from './axiosClient';
import { parseImageReference } from '../pages/Editor/documentImageSource';

const pathFor = ({ workspaceId, documentId, imageId }) =>
  `/workspaces/${workspaceId}/documents/${documentId}/images${imageId ? `/${imageId}` : ''}`;

export const uploadDocumentImage = async (workspaceId, documentId, file) => {
  const { data } = await axiosClient.post(
    pathFor({ workspaceId, documentId }),
    file,
    { headers: { 'Content-Type': file.type } }
  );
  return data.src;
};

export const fetchDocumentImage = async (source, signal) => {
  const reference = parseImageReference(source);
  if (!reference) throw new Error('Tham chiếu ảnh không hợp lệ');
  const { data } = await axiosClient.get(pathFor(reference), {
    responseType: 'blob',
    signal,
  });
  return data;
};

export const imageDataUrl = async (source) => {
  const blob = await fetchDocumentImage(source);
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Không đọc được ảnh đã lưu.'));
    reader.readAsDataURL(blob);
  });
};
