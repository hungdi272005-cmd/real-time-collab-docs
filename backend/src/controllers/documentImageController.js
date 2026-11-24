import mongoose from 'mongoose';
import Document from '../models/Document.js';
import DocumentImage from '../models/DocumentImage.js';
import { sendControllerError } from '../utils/controllerError.js';

export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

const imageType = (data) => {
  if (data.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')))
    return 'image/png';
  if (data.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex')))
    return 'image/jpeg';
  const gif = data.subarray(0, 6).toString('ascii');
  if (gif === 'GIF87a' || gif === 'GIF89a') return 'image/gif';
  if (
    data.subarray(0, 4).toString('ascii') === 'RIFF' &&
    data.subarray(8, 12).toString('ascii') === 'WEBP'
  )
    return 'image/webp';
  return null;
};

const activeDocument = (workspaceId, documentId) =>
  mongoose.isValidObjectId(documentId)
    ? Document.exists({
        _id: documentId,
        workspaceId,
        isDeleted: { $ne: true },
      })
    : null;

export const uploadDocumentImage = async (req, res) => {
  try {
    if (!(await activeDocument(req.params.workspaceId, req.params.documentId)))
      return res.status(404).json({ message: 'Không tìm thấy tài liệu' });
    const declaredType = req.headers['content-type']?.split(';')[0]?.trim();
    const data = req.body;
    if (!Buffer.isBuffer(data) || !data.length)
      return res.status(400).json({ message: 'Chọn tệp ảnh để tải lên' });
    if (data.length > MAX_IMAGE_BYTES)
      return res.status(413).json({ message: 'Ảnh tải lên tối đa 2 MB' });
    const detectedType = imageType(data);
    if (!detectedType || detectedType !== declaredType)
      return res
        .status(415)
        .json({ message: 'Chỉ hỗ trợ ảnh PNG, JPEG, GIF hoặc WebP hợp lệ' });
    const image = await DocumentImage.create({
      workspaceId: req.params.workspaceId,
      documentId: req.params.documentId,
      createdBy: req.user.id,
      contentType: detectedType,
      data,
    });
    return res.status(201).json({
      id: image.id,
      src: `syncdoc-image:${req.params.workspaceId}:${req.params.documentId}:${image.id}`,
      contentType: detectedType,
      size: data.length,
    });
  } catch (error) {
    return sendControllerError(res, error);
  }
};

export const getDocumentImage = async (req, res) => {
  try {
    const { workspaceId, documentId, imageId } = req.params;
    if (!(await activeDocument(workspaceId, documentId)))
      return res.status(404).json({ message: 'Không tìm thấy tài liệu' });
    if (!mongoose.isValidObjectId(imageId))
      return res.status(404).json({ message: 'Không tìm thấy ảnh' });
    const image = await DocumentImage.findOne({
      _id: imageId,
      workspaceId,
      documentId,
    });
    if (!image) return res.status(404).json({ message: 'Không tìm thấy ảnh' });
    res.set({
      'Content-Type': image.contentType,
      'Content-Length': image.data.length,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    return res.send(image.data);
  } catch (error) {
    return sendControllerError(res, error);
  }
};
