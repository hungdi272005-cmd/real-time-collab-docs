const base = '/api/workspaces/{workspaceId}/documents/{documentId}/comments';
const param = (name) => ({
  in: 'path',
  name,
  required: true,
  schema: { type: 'string' },
});
const ids = [param('workspaceId'), param('documentId')];
const body = (schema) => ({
  required: true,
  content: { 'application/json': { schema } },
});
const responses = {
  200: { description: 'Thành công' },
  400: { description: 'Dữ liệu không hợp lệ' },
  401: { description: 'Chưa đăng nhập' },
  403: { description: 'Không đủ quyền hoặc workspace đã xóa' },
  404: { description: 'Tài liệu/bình luận không tồn tại' },
  409: { description: 'Bình luận đã giải quyết hoặc vượt giới hạn trả lời' },
};
const operation = (summary, extra = {}) => ({
  summary,
  tags: ['Comments'],
  security: [{ bearerAuth: [] }],
  responses,
  ...extra,
});
export const commentPaths = {
  [base]: {
    parameters: ids,
    get: operation('Danh sách bình luận (50 thread/trang)', {
      parameters: [
        { in: 'query', name: 'before', schema: { type: 'string' } },
        {
          in: 'query',
          name: 'tabId',
          description: 'Tab chứa bình luận; bỏ trống = tab mặc định',
          schema: { type: 'string' },
        },
      ],
    }),
    post: operation('Bình luận đoạn đã chọn; mọi thành viên được bình luận', {
      responses: { ...responses, 201: { description: 'Đã tạo bình luận' } },
      requestBody: body({
        type: 'object',
        required: ['body', 'quote', 'anchor'],
        properties: {
          body: { type: 'string', maxLength: 2000 },
          tabId: {
            type: 'string',
            description:
              'Tab chứa đoạn được bình luận; bỏ trống = tab mặc định. Mốc chỉ có nghĩa trong đúng tab này.',
          },
          quote: { type: 'string', maxLength: 2000 },
          anchor: {
            type: 'object',
            description:
              'from/to là JSON Y.RelativePosition được tạo ở frontend, không phải offset ký tự',
            required: ['from', 'to'],
            properties: { from: { type: 'object' }, to: { type: 'object' } },
          },
        },
      }),
    }),
  },
  [`${base}/{commentId}`]: {
    parameters: [...ids, param('commentId')],
    patch: operation(
      'Tác giả sửa nội dung; tác giả hoặc owner/editor giải quyết/mở lại',
      {
        requestBody: body({
          type: 'object',
          properties: {
            body: { type: 'string', maxLength: 2000 },
            isResolved: { type: 'boolean' },
          },
        }),
      }
    ),
    delete: operation('Tác giả hoặc owner xóa mềm bình luận'),
  },
  [`${base}/{commentId}/replies`]: {
    parameters: [...ids, param('commentId')],
    post: operation(
      'Trả lời bình luận chưa giải quyết (tối đa 100 trả lời/thread)',
      {
        requestBody: body({
          type: 'object',
          required: ['body'],
          properties: { body: { type: 'string', maxLength: 2000 } },
        }),
      }
    ),
  },
  [`${base}/{commentId}/replies/{replyId}`]: {
    parameters: [...ids, param('commentId'), param('replyId')],
    delete: operation('Tác giả trả lời hoặc owner xóa mềm trả lời'),
  },
};
