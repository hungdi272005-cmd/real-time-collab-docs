import express from 'express';
import { authenticate } from '../middleware/authenticate.js';
import {
  checkWorkspaceMember,
  requireRole,
} from '../middleware/workspaceAuthorization.js';
import {
  createTab,
  deleteTab,
  getTabs,
  getTabsContent,
  moveTab,
  renameTab,
} from '../services/documentTabService.js';
import { sendControllerError } from '../utils/controllerError.js';

// Tab không có quyền riêng: mọi route kế thừa vai trò trong workspace.
const router = express.Router({ mergeParams: true });
router.use(authenticate, checkWorkspaceMember);
const canEdit = requireRole(['owner', 'editor']);
const handle = (callback) => async (req, res) => {
  try {
    await callback(req, res);
  } catch (error) {
    sendControllerError(res, error);
  }
};

/**
 * @swagger
 * tags:
 *   name: Document tabs
 *   description: Tab bên trong tài liệu. Mỗi tab có nội dung và phòng Yjs riêng, quyền kế thừa từ workspace.
 * components:
 *   parameters:
 *     TabWorkspaceId:
 *       in: path
 *       name: workspaceId
 *       required: true
 *       schema: { type: string }
 *     TabDocumentId:
 *       in: path
 *       name: documentId
 *       required: true
 *       schema: { type: string }
 *     TabId:
 *       in: path
 *       name: tabId
 *       required: true
 *       schema: { type: string }
 */

/**
 * @swagger
 * /api/workspaces/{workspaceId}/documents/{documentId}/tabs:
 *   get:
 *     summary: Danh sách tab chưa xóa, theo thứ tự hiển thị
 *     tags: [Document tabs]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/TabWorkspaceId'
 *       - $ref: '#/components/parameters/TabDocumentId'
 *     responses:
 *       200: { description: Danh sách tab }
 *       404: { description: Không tìm thấy tài liệu }
 */
router.get(
  '/',
  handle(async (req, res) =>
    res.json({
      tabs: await getTabs(req.params.workspaceId, req.params.documentId),
    })
  )
);

/**
 * @swagger
 * /api/workspaces/{workspaceId}/documents/{documentId}/tabs/content:
 *   get:
 *     summary: Nội dung mọi tab (dùng để xuất toàn bộ tài liệu)
 *     description: Nội dung được dựng từ trạng thái Yjs đã lưu, không phải bản JSON gộp định kỳ.
 *     tags: [Document tabs]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/TabWorkspaceId'
 *       - $ref: '#/components/parameters/TabDocumentId'
 *     responses:
 *       200: { description: Tiêu đề tài liệu và nội dung ProseMirror của từng tab }
 */
router.get(
  '/content',
  handle(async (req, res) =>
    res.json(
      await getTabsContent(req.params.workspaceId, req.params.documentId)
    )
  )
);

/**
 * @swagger
 * /api/workspaces/{workspaceId}/documents/{documentId}/tabs:
 *   post:
 *     summary: Tạo tab mới ở cuối danh sách
 *     tags: [Document tabs]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/TabWorkspaceId'
 *       - $ref: '#/components/parameters/TabDocumentId'
 *     requestBody:
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               title: { type: string, maxLength: 100 }
 *     responses:
 *       201: { description: Tạo tab thành công }
 *       403: { description: Cần quyền owner hoặc editor }
 *       409: { description: Đã đạt số tab tối đa }
 */
router.post(
  '/',
  canEdit,
  handle(async (req, res) =>
    res.status(201).json({
      tab: await createTab(
        req.params.workspaceId,
        req.params.documentId,
        req.user.id,
        req.body || {}
      ),
    })
  )
);

/**
 * @swagger
 * /api/workspaces/{workspaceId}/documents/{documentId}/tabs/{tabId}:
 *   patch:
 *     summary: Đổi tên tab
 *     tags: [Document tabs]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/TabWorkspaceId'
 *       - $ref: '#/components/parameters/TabDocumentId'
 *       - $ref: '#/components/parameters/TabId'
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [title]
 *             properties:
 *               title: { type: string, maxLength: 100 }
 *     responses:
 *       200: { description: Đổi tên thành công }
 */
router.patch(
  '/:tabId',
  canEdit,
  handle(async (req, res) =>
    res.json({
      tab: await renameTab(
        req.params.workspaceId,
        req.params.documentId,
        req.params.tabId,
        req.user.id,
        req.body?.title
      ),
    })
  )
);

/**
 * @swagger
 * /api/workspaces/{workspaceId}/documents/{documentId}/tabs/{tabId}/move:
 *   post:
 *     summary: Chuyển tab tới ngay sau một tab khác
 *     tags: [Document tabs]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/TabWorkspaceId'
 *       - $ref: '#/components/parameters/TabDocumentId'
 *       - $ref: '#/components/parameters/TabId'
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [afterTabId]
 *             properties:
 *               afterTabId:
 *                 type: string
 *                 nullable: true
 *                 description: null để đưa tab lên đầu
 *     responses:
 *       200: { description: Đã đổi vị trí tab }
 */
router.post(
  '/:tabId/move',
  canEdit,
  handle(async (req, res) =>
    res.json({
      tab: await moveTab(
        req.params.workspaceId,
        req.params.documentId,
        req.params.tabId,
        req.body?.afterTabId
      ),
    })
  )
);

/**
 * @swagger
 * /api/workspaces/{workspaceId}/documents/{documentId}/tabs/{tabId}:
 *   delete:
 *     summary: Xóa mềm tab (dữ liệu Yjs và bình luận được giữ lại)
 *     tags: [Document tabs]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - $ref: '#/components/parameters/TabWorkspaceId'
 *       - $ref: '#/components/parameters/TabDocumentId'
 *       - $ref: '#/components/parameters/TabId'
 *     responses:
 *       200: { description: Đã xóa tab }
 *       409: { description: Tài liệu phải còn ít nhất một tab }
 */
router.delete(
  '/:tabId',
  canEdit,
  handle(async (req, res) =>
    res.json({
      tab: await deleteTab(
        req.params.workspaceId,
        req.params.documentId,
        req.params.tabId,
        req.user.id
      ),
    })
  )
);

export default router;
