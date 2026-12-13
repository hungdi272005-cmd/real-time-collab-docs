import express from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { checkWorkspaceMember } from '../middleware/workspaceAuthorization.js';
import { aiLimiters } from '../middleware/rateLimit.js';
import { resolveActiveTab } from '../services/documentTabService.js';
import {
  getAiConfig,
  parseAiRequest,
  runAiAssist,
} from '../services/aiAssistService.js';
import { sendControllerError } from '../utils/controllerError.js';

const router = express.Router({ mergeParams: true });

// Mọi thành viên workspace (owner, editor, viewer) được dùng AI để xem và sao
// chép kết quả. Quyền sửa tài liệu vẫn do kết nối Yjs kiểm soát: viewer không
// ghi được dù gọi API này.
router.use(authenticate, checkWorkspaceMember);

const ensureDocument = async (req, res, next) => {
  try {
    const tabId = req.body?.tabId ?? req.query.tabId;
    await resolveActiveTab(
      req.params.workspaceId,
      req.params.documentId,
      tabId || undefined
    );
    return next();
  } catch (error) {
    return sendControllerError(res, error);
  }
};

/**
 * @swagger
 * /api/workspaces/{workspaceId}/documents/{documentId}/ai:
 *   get:
 *     summary: Cấu hình trợ lý AI (bật/tắt, nhà cung cấp, giới hạn)
 *     tags: [AI]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - { in: path, name: workspaceId, required: true, schema: { type: string } }
 *       - { in: path, name: documentId, required: true, schema: { type: string } }
 *     responses:
 *       200: { description: Cấu hình hiện tại }
 *       403: { description: Không phải thành viên workspace }
 *       404: { description: Tài liệu không tồn tại }
 */
router.get('/', ensureDocument, (_req, res) => res.json(getAiConfig()));

/**
 * @swagger
 * /api/workspaces/{workspaceId}/documents/{documentId}/ai/assist:
 *   post:
 *     summary: Tóm tắt, viết lại hoặc sửa chính tả đoạn văn được chọn
 *     description: >
 *       Chỉ trả kết quả để xem trước, không sửa tài liệu. Đoạn văn được gửi
 *       tới nhà cung cấp AI đã cấu hình. Giới hạn theo người dùng mỗi phút và
 *       mỗi ngày, tối đa một yêu cầu đang chạy.
 *     tags: [AI]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - { in: path, name: workspaceId, required: true, schema: { type: string } }
 *       - { in: path, name: documentId, required: true, schema: { type: string } }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [task, text]
 *             properties:
 *               task: { type: string, enum: [summarize, rewrite, proofread] }
 *               text: { type: string, description: Đoạn văn được chọn }
 *               tabId: { type: string }
 *     responses:
 *       200: { description: Kết quả AI }
 *       400: { description: Tác vụ hoặc đoạn văn không hợp lệ }
 *       403: { description: Không phải thành viên workspace }
 *       404: { description: Tài liệu hoặc tab không tồn tại }
 *       413: { description: Đoạn văn vượt giới hạn ký tự }
 *       422: { description: AI từ chối hoặc kết quả quá dài }
 *       429: { description: Vượt giới hạn số yêu cầu }
 *       502: { description: Nhà cung cấp AI lỗi }
 *       503: { description: AI chưa bật hoặc đang bận }
 *       504: { description: AI phản hồi quá thời gian chờ }
 */
// Kiểm tra dữ liệu trước rate limit: yêu cầu sai không tốn lượt của người dùng.
const validateBody = (req, res, next) => {
  try {
    req.aiRequest = parseAiRequest(req.body);
    return next();
  } catch (error) {
    return sendControllerError(res, error);
  }
};

router.post(
  '/assist',
  validateBody,
  ensureDocument,
  ...aiLimiters,
  async (req, res) => {
    const controller = new AbortController();
    // Client đóng kết nối (bấm Hủy, rời trang): hủy luôn lời gọi tới nhà cung
    // cấp để không tốn chi phí cho kết quả không ai nhận.
    res.on('close', () => {
      if (!res.writableEnded) controller.abort();
    });
    try {
      const { task, text } = req.aiRequest;
      const result = await runAiAssist({
        userId: req.user.id,
        task,
        text,
        signal: controller.signal,
      });
      return res.json({ result });
    } catch (error) {
      if (controller.signal.aborted && !res.headersSent) return res.end();
      return sendControllerError(res, error);
    }
  }
);

export default router;
