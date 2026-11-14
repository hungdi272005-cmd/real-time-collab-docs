import express from 'express';
import {
  createWorkspace,
  updateWorkspace,
  deleteWorkspace,
  getUserWorkspaces,
  getWorkspaceActivities,
  inviteWorkspaceMember,
  getWorkspaceMembers,
  updateWorkspaceMemberRole,
  removeWorkspaceMember,
  checkWorkspaceAccess,
  checkWorkspaceRole,
} from '../controllers/workspaceController.js';
import { getWorkspaceMessages } from '../controllers/chatController.js';
import { authenticate } from '../middleware/authenticate.js';
import {
  checkWorkspaceMember,
  requireRole,
} from '../middleware/workspaceAuthorization.js';

const router = express.Router();

/**
 * @swagger
 * tags:
 *   name: Workspaces
 *   description: API Quản lý nhóm làm việc
 */

/**
 * @swagger
 * /api/workspaces:
 *   post:
 *     summary: Tạo nhóm làm việc mới
 *     tags: [Workspaces]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - name
 *             properties:
 *               name:
 *                 type: string
 *                 example: Nhóm Đồ Án KTPM
 *     responses:
 *       201:
 *         description: Tạo nhóm làm việc thành công
 *       400:
 *         description: Thiếu thông tin
 *       401:
 *         description: Bị chặn (Chưa gửi Token hoặc Token sai)
 */
router.post('/', authenticate, createWorkspace);

/**
 * @swagger
 * /api/workspaces:
 *   get:
 *     summary: Lấy danh sách nhóm làm việc của tôi
 *     tags: [Workspaces]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Trả về danh sách workspace
 *       401:
 *         description: Bị chặn (Chưa gửi Token hoặc Token sai)
 */
router.get('/', authenticate, getUserWorkspaces);

/**
 * @swagger
 * /api/workspaces/{workspaceId}:
 *   parameters:
 *     - in: path
 *       name: workspaceId
 *       required: true
 *       schema: { type: string }
 *   patch:
 *     summary: Owner đổi tên Workspace
 *     tags: [Workspaces]
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [name]
 *             properties:
 *               name: { type: string, minLength: 1, maxLength: 120 }
 *     responses:
 *       200: { description: Đổi tên thành công }
 *       400: { description: Tên không hợp lệ }
 *       403: { description: Không đủ quyền }
 *   delete:
 *     summary: Owner xóa mềm Workspace và chặn truy cập tài nguyên bên trong
 *     tags: [Workspaces]
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: Xóa mềm thành công }
 *       403: { description: Không đủ quyền }
 */
router.patch(
  '/:workspaceId',
  authenticate,
  checkWorkspaceMember,
  requireRole(['owner']),
  updateWorkspace
);
router.delete(
  '/:workspaceId',
  authenticate,
  checkWorkspaceMember,
  requireRole(['owner']),
  deleteWorkspace
);

/**
 * @swagger
 * /api/workspaces/{workspaceId}/activities:
 *   get:
 *     summary: Lấy lịch sử hoạt động của Workspace
 *     description: Trả về tối đa 50 hoạt động gần nhất của Workspace.
 *     tags: [Workspaces]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: workspaceId
 *         required: true
 *         schema:
 *           type: string
 *         description: ID của Workspace
 *     responses:
 *       200:
 *         description: Lấy lịch sử hoạt động thành công
 *       401:
 *         description: Token không hợp lệ hoặc chưa đăng nhập
 *       403:
 *         description: User không thuộc Workspace
 */
router.get(
  '/:workspaceId/activities',
  authenticate,
  checkWorkspaceMember,
  getWorkspaceActivities
);

/**
 * @swagger
 * /api/workspaces/{workspaceId}/messages:
 *   get:
 *     summary: Lấy lịch sử chat của Workspace
 *     description: Phân trang theo con trỏ. Không gửi con trỏ để lấy trang mới nhất; `before` lấy các tin cũ hơn, `after` lấy các tin mới hơn. Tin nhắn luôn xếp từ cũ đến mới. Gửi tin nhắn qua Socket.IO (sự kiện `chat:send`).
 *     tags: [Workspaces]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: workspaceId
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: before
 *         schema:
 *           type: string
 *         description: ID tin nhắn; trả về các tin cũ hơn tin này
 *       - in: query
 *         name: after
 *         schema:
 *           type: string
 *         description: ID tin nhắn; trả về các tin mới hơn tin này
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 30
 *           maximum: 100
 *     responses:
 *       200:
 *         description: Danh sách tin nhắn và cờ hasMore
 *       400:
 *         description: Con trỏ hoặc limit không hợp lệ
 *       401:
 *         description: Token không hợp lệ hoặc chưa đăng nhập
 *       403:
 *         description: User không thuộc Workspace
 */
router.get(
  '/:workspaceId/messages',
  authenticate,
  checkWorkspaceMember,
  getWorkspaceMessages
);

/**
 * @swagger
 * /api/workspaces/{workspaceId}/members:
 *   post:
 *     summary: Mời thành viên vào Workspace
 *     description: Người được mời luôn được tạo với role viewer. Người gọi phải có role owner hoặc editor.
 *     tags: [Workspaces]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: workspaceId
 *         required: true
 *         schema:
 *           type: string
 *         description: ID của Workspace
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - email
 *             properties:
 *               email:
 *                 type: string
 *                 description: Email của tài khoản đã đăng ký cần mời (không phân biệt hoa thường)
 *                 example: nguyenvana@gmail.com
 *               userId:
 *                 type: string
 *                 description: ID của user cần mời; chỉ dùng khi không gửi email
 *                 example: 6ac909992e019286024b16cd5
 *     responses:
 *       201:
 *         description: Mời thành viên mới thành công
 *       200:
 *         description: Kích hoạt lại thành viên đã bị xóa mềm
 *       400:
 *         description: Email, workspaceId hoặc userId không hợp lệ
 *       401:
 *         description: Token không hợp lệ hoặc chưa đăng nhập
 *       403:
 *         description: Không phải thành viên hoặc không đủ quyền
 *       404:
 *         description: Không có tài khoản nào dùng email hoặc userId này
 *       409:
 *         description: User đã là thành viên
 */
router.post(
  '/:workspaceId/members',
  authenticate,
  checkWorkspaceMember,
  requireRole(['owner', 'editor']),
  inviteWorkspaceMember
);

/**
 * @swagger
 * /api/workspaces/{workspaceId}/members:
 *   get:
 *     summary: Xem danh sách thành viên Workspace
 *     tags: [Workspaces]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: workspaceId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Danh sách thành viên
 *       403:
 *         description: Không có quyền truy cập Workspace
 */
router.get(
  '/:workspaceId/members',
  authenticate,
  checkWorkspaceMember,
  getWorkspaceMembers
);

/**
 * @swagger
 * /api/workspaces/{workspaceId}/members/{userId}/role:
 *   patch:
 *     summary: Cập nhật role thành viên
 *     description: Chỉ owner được đổi role. Không thể đổi role owner.
 *     tags: [Workspaces]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: workspaceId
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: userId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [role]
 *             properties:
 *               role:
 *                 type: string
 *                 enum: [editor, viewer]
 *     responses:
 *       200:
 *         description: Cập nhật role thành công
 *       403:
 *         description: Không đủ quyền hoặc target là owner
 */
router.patch(
  '/:workspaceId/members/:userId/role',
  authenticate,
  checkWorkspaceMember,
  requireRole(['owner']),
  updateWorkspaceMemberRole
);

/**
 * @swagger
 * /api/workspaces/{workspaceId}/members/{userId}:
 *   delete:
 *     summary: Xóa mềm thành viên khỏi Workspace
 *     description: Chỉ owner được xóa thành viên và không thể xóa owner. Bản ghi vẫn được giữ lại để có thể mời lại.
 *     tags: [Workspaces]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: workspaceId
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: userId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Xóa thành viên thành công
 *       403:
 *         description: Không đủ quyền hoặc target là owner
 */
router.delete(
  '/:workspaceId/members/:userId',
  authenticate,
  checkWorkspaceMember,
  requireRole(['owner']),
  removeWorkspaceMember
);

// Các endpoint kiểm thử quyền Workspace.
// Có thể xoá sau khi đã gắn middleware vào các API tài liệu/thành viên thật.
/**
 * @swagger
 * /api/workspaces/{workspaceId}/access-check:
 *   get:
 *     summary: Kiểm tra user có thuộc Workspace hay không
 *     tags: [Workspaces]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: workspaceId
 *         required: true
 *         schema:
 *           type: string
 *         description: ID của Workspace
 *     responses:
 *       200:
 *         description: User là thành viên của Workspace
 *       401:
 *         description: Token không hợp lệ hoặc chưa đăng nhập
 *       403:
 *         description: User không có quyền truy cập Workspace
 */
router.get(
  '/:workspaceId/access-check',
  authenticate,
  checkWorkspaceMember,
  checkWorkspaceAccess
);

/**
 * @swagger
 * /api/workspaces/{workspaceId}/role-check:
 *   post:
 *     summary: Kiểm tra role owner/editor có được phép thao tác hay không
 *     tags: [Workspaces]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: workspaceId
 *         required: true
 *         schema:
 *           type: string
 *         description: ID của Workspace
 *     responses:
 *       200:
 *         description: Role được phép thao tác
 *       401:
 *         description: Token không hợp lệ hoặc chưa đăng nhập
 *       403:
 *         description: Không phải thành viên hoặc role không đủ quyền
 */
router.post(
  '/:workspaceId/role-check',
  authenticate,
  checkWorkspaceMember,
  requireRole(['owner', 'editor']),
  checkWorkspaceRole
);

export default router;
