import { listMessages } from '../services/chatService.js';
import { sendControllerError } from '../utils/controllerError.js';

// [GET] /api/workspaces/:workspaceId/messages - Lịch sử chat, phân trang theo con trỏ
export const getWorkspaceMessages = async (req, res) => {
  try {
    const result = await listMessages(req.params.workspaceId, req.query);

    return res.status(200).json({
      message: 'Lấy tin nhắn thành công',
      ...result,
    });
  } catch (error) {
    return sendControllerError(res, error);
  }
};
