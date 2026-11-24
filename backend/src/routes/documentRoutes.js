import express from 'express';
import {
  createYjsTicket,
  createWorkspaceDocument,
  deleteWorkspaceDocument,
  getWorkspaceDocument,
  getWorkspaceDocuments,
  renameWorkspaceDocument,
} from '../controllers/documentController.js';
import { authenticate } from '../middleware/authenticate.js';
import {
  checkWorkspaceMember,
  requireRole,
} from '../middleware/workspaceAuthorization.js';
import {
  getDocumentImage,
  MAX_IMAGE_BYTES,
  uploadDocumentImage,
} from '../controllers/documentImageController.js';

const router = express.Router({ mergeParams: true });

/**
 * @swagger
 * /api/workspaces/{workspaceId}/documents/{documentId}/images:
 *   post:
 *     summary: Tải ảnh vào tài liệu (owner/editor)
 *     tags: [Documents]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: workspaceId
 *         required: true
 *         schema: { type: string }
 *       - in: path
 *         name: documentId
 *         required: true
 *         schema: { type: string }
 *     requestBody:
 *       required: true
 *       content:
 *         image/png:
 *           schema: { type: string, format: binary }
 *         image/jpeg:
 *           schema: { type: string, format: binary }
 *         image/gif:
 *           schema: { type: string, format: binary }
 *         image/webp:
 *           schema: { type: string, format: binary }
 *     responses:
 *       201: { description: Đã lưu ảnh và trả mã tham chiếu }
 *       403: { description: Không có quyền tải ảnh }
 *       413: { description: Ảnh vượt 2 MB }
 *       415: { description: Loại tệp và nội dung không khớp }
 */
router.post(
  '/:documentId/images',
  authenticate,
  checkWorkspaceMember,
  requireRole(['owner', 'editor']),
  express.raw({
    type: ['image/png', 'image/jpeg', 'image/gif', 'image/webp'],
    limit: MAX_IMAGE_BYTES,
  }),
  uploadDocumentImage
);

/**
 * @swagger
 * /api/workspaces/{workspaceId}/documents/{documentId}/images/{imageId}:
 *   get:
 *     summary: Xem ảnh trong tài liệu theo quyền workspace
 *     tags: [Documents]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: workspaceId
 *         required: true
 *         schema: { type: string }
 *       - in: path
 *         name: documentId
 *         required: true
 *         schema: { type: string }
 *       - in: path
 *         name: imageId
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200: { description: Nội dung ảnh }
 *       403: { description: Không còn quyền xem }
 *       404: { description: Tài liệu hoặc ảnh không tồn tại }
 */
router.get(
  '/:documentId/images/:imageId',
  authenticate,
  checkWorkspaceMember,
  getDocumentImage
);

/**
 * @swagger
 * tags:
 *   name: Documents
 *   description: API quản lý tài liệu trong Workspace
 */

/**
 * @swagger
 * /api/workspaces/{workspaceId}/documents:
 *   get:
 *     summary: Lấy danh sách tài liệu
 *     tags: [Documents]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: workspaceId
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200: { description: Danh sách tài liệu }
 *       403: { description: Không có quyền truy cập Workspace }
 */
router.get('/', authenticate, checkWorkspaceMember, getWorkspaceDocuments);

/**
 * @swagger
 * /api/workspaces/{workspaceId}/documents:
 *   post:
 *     summary: Tạo tài liệu
 *     tags: [Documents]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: workspaceId
 *         required: true
 *         schema: { type: string }
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               title:
 *                 type: string
 *                 example: Tài liệu đầu tiên
 *     responses:
 *       201: { description: Tạo tài liệu thành công }
 *       403: { description: Không đủ quyền, cần owner hoặc editor }
 */
router.post(
  '/',
  authenticate,
  checkWorkspaceMember,
  requireRole(['owner', 'editor']),
  createWorkspaceDocument
);

/**
 * @swagger
 * /api/workspaces/{workspaceId}/documents/{documentId}:
 *   get:
 *     summary: Mở một tài liệu
 *     tags: [Documents]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: workspaceId
 *         required: true
 *         schema: { type: string }
 *       - in: path
 *         name: documentId
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Lấy tài liệu thành công và trả về quyền chỉnh sửa của user
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 document: { type: object }
 *                 role: { type: string, enum: [owner, editor, viewer] }
 *                 isEditable: { type: boolean, example: true }
 *       403: { description: Không có quyền truy cập Workspace }
 *       404: { description: Không tìm thấy tài liệu }
 */
router.get(
  '/:documentId',
  authenticate,
  checkWorkspaceMember,
  getWorkspaceDocument
);

/**
 * @swagger
 * /api/workspaces/{workspaceId}/documents/{documentId}/yjs-ticket:
 *   post:
 *     summary: Lấy vé kết nối editor realtime (viewer chỉ xem)
 *     tags: [Documents]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: workspaceId
 *         required: true
 *         schema: { type: string }
 *       - in: path
 *         name: documentId
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Vé hiệu lực 60 giây cho owner, editor hoặc viewer
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 ticket: { type: string }
 *                 expiresIn: { type: integer, example: 60 }
 *                 role: { type: string, enum: [owner, editor, viewer] }
 *                 isEditable: { type: boolean }
 *       401: { description: Chưa đăng nhập }
 *       403: { description: Không có quyền truy cập Workspace }
 *       404: { description: Tài liệu không tồn tại hoặc đã bị xóa }
 */
router.post(
  '/:documentId/yjs-ticket',
  authenticate,
  checkWorkspaceMember,
  createYjsTicket
);

/**
 * @swagger
 * /api/workspaces/{workspaceId}/documents/{documentId}:
 *   patch:
 *     summary: Đổi tên tài liệu
 *     tags: [Documents]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: workspaceId
 *         required: true
 *         schema: { type: string }
 *       - in: path
 *         name: documentId
 *         required: true
 *         schema: { type: string }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [title]
 *             properties:
 *               title:
 *                 type: string
 *                 example: Tài liệu đã đổi tên
 *     responses:
 *       200: { description: Đổi tên tài liệu thành công }
 *       403: { description: Không đủ quyền, cần owner hoặc editor }
 */
router.patch(
  '/:documentId',
  authenticate,
  checkWorkspaceMember,
  requireRole(['owner', 'editor']),
  renameWorkspaceDocument
);

/**
 * @swagger
 * /api/workspaces/{workspaceId}/documents/{documentId}:
 *   delete:
 *     summary: Xóa tài liệu
 *     tags: [Documents]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: workspaceId
 *         required: true
 *         schema: { type: string }
 *       - in: path
 *         name: documentId
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200: { description: Xóa tài liệu thành công }
 *       403: { description: Không đủ quyền, cần owner hoặc editor }
 */
router.delete(
  '/:documentId',
  authenticate,
  checkWorkspaceMember,
  requireRole(['owner', 'editor']),
  deleteWorkspaceDocument
);

export default router;
