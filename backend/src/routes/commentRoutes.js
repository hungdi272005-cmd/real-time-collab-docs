import express from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { checkWorkspaceMember } from '../middleware/workspaceAuthorization.js';
import {
  createComment,
  listComments,
  changeComment,
} from '../services/commentService.js';
import { sendControllerError } from '../utils/controllerError.js';

const router = express.Router({ mergeParams: true });
router.use(authenticate, checkWorkspaceMember);
const handle = (callback) => async (req, res) => {
  try {
    await callback(req, res);
  } catch (error) {
    sendControllerError(res, error);
  }
};
router.get(
  '/',
  handle(async (req, res) =>
    res.json(
      await listComments(
        req.params.workspaceId,
        req.params.documentId,
        req.query.before,
        req.query.tabId
      )
    )
  )
);
router.post(
  '/',
  handle(async (req, res) =>
    res.status(201).json({
      comment: await createComment(
        req.params.workspaceId,
        req.params.documentId,
        req.user.id,
        req.body
      ),
    })
  )
);
const mutate = (action) =>
  handle(async (req, res) =>
    res.json({
      comment: await changeComment(
        req.params.workspaceId,
        req.params.documentId,
        req.params.commentId,
        req.user.id,
        req.membership.role,
        action,
        req.body,
        req.params.replyId
      ),
    })
  );
router.patch('/:commentId', mutate('update'));
router.delete('/:commentId', mutate('delete'));
router.post('/:commentId/replies', mutate('reply'));
router.delete('/:commentId/replies/:replyId', mutate('deleteReply'));
export default router;
