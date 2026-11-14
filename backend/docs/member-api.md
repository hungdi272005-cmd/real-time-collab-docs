# Workspace Member API

Các API mời, mời lại, xem danh sách và đổi role dùng cùng cấu trúc member:
`{ id, workspaceId, userId, name, email, role, isActive, removedAt }`.
`userId` là ID user, `id` là ID membership. FE có thể thay member trong state
bằng response đổi role mà vẫn giữ thông tin hiển thị.

## Mời thành viên

`POST /api/workspaces/{workspaceId}/members`

Chỉ `owner` và `editor` được mời thành viên. Role gửi từ client không được chấp nhận; thành viên mới luôn là `viewer`.

```json
{
  "email": "nguyenvana@gmail.com"
}
```

`email` phải là email của một tài khoản đã đăng ký; so khớp không phân biệt hoa thường. Client cũ vẫn có thể gửi `{ "userId": "<USER_ID>" }`; nếu gửi cả hai thì `email` được dùng.

Lỗi: `400` email sai định dạng, `404` không có tài khoản dùng email này, `409` tài khoản đã là thành viên.

Response thành công trả về `201` và member có `role: "viewer"`. Nếu mời lại member đã bị xóa mềm, member được kích hoạt lại và trả về `200`.

## Xem danh sách thành viên

`GET /api/workspaces/{workspaceId}/members`

Mọi thành viên đang hoạt động, bao gồm `viewer`, đều được xem danh sách member.

## Cập nhật role

`PATCH /api/workspaces/{workspaceId}/members/{userId}/role`

Chỉ `owner` được đổi role. Không thể đổi role của owner. Role hợp lệ là `editor` hoặc `viewer`.

```json
{
  "role": "editor"
}
```

## Xóa thành viên

`DELETE /api/workspaces/{workspaceId}/members/{userId}`

Chỉ `owner` được xóa member và không thể xóa chính owner. Đây là xóa mềm: bản ghi vẫn còn trong collection `workspacemembers`, nhưng được cập nhật:

```json
{
  "isActive": false,
  "removedAt": "<DATE>"
}
```

Member đã bị xóa mềm không còn được xem là thành viên trong các API khác.
