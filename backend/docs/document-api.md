# Document API

Document được lưu trong collection `documents`. Các API đọc chỉ trả về document chưa bị xóa mềm (`isDeleted != true`).

Trong response danh sách, chi tiết, tạo và đổi tên, `createdBy` được populate
thành object `{ _id, name, email }` (hoặc `null` nếu user không còn tồn tại).
Không trả `passwordHash`. Đổi tên không thay đổi người tạo tài liệu.

## Lấy danh sách tài liệu

`GET /api/workspaces/{workspaceId}/documents`

Mọi member đang hoạt động đều được gọi API này.

## Mở chi tiết tài liệu

`GET /api/workspaces/{workspaceId}/documents/{documentId}`

Response có thêm role và quyền chỉnh sửa của user hiện tại:

```json
{
  "message": "Lấy tài liệu thành công",
  "document": {},
  "role": "editor",
  "isEditable": true
}
```

`isEditable` là `true` với `owner`/`editor`, và `false` với `viewer`.

## Lấy vé kết nối Yjs WebSocket

`POST /api/workspaces/{workspaceId}/documents/{documentId}/yjs-ticket`

Yêu cầu JWT và membership đang hoạt động. Response trả ticket có hiệu lực 60 giây để frontend dùng khi mở kết nối WebSocket; không dùng JWT đăng nhập lâu hạn trực tiếp trên URL WebSocket.

```json
{
  "ticket": "<jwt>",
  "expiresIn": 60,
  "role": "editor",
  "isEditable": true
}
```

Vé hết hạn sau 60 giây nên mỗi lần mất kết nối, frontend (`frontend/src/yjs/ticketedConnection.js`) xin vé mới rồi mới kết nối lại, giữ nguyên `Y.Doc` để không mất thay đổi chưa gửi, và cập nhật quyền sửa theo `isEditable`. Nếu endpoint trả 401/403/404, client ngừng kết nối lại và báo mất quyền / tài liệu đã bị xóa.

Endpoint cấp ticket cho `owner`, `editor` và `viewer`. Viewer nhận nội dung và các thay đổi realtime ở chế độ chỉ xem; không có thanh công cụ chỉnh sửa. Server kiểm tra membership hiện tại khi kết nối và bỏ qua các bản tin SyncStep2/Update từ viewer, kể cả khi client cố tự gửi thay đổi.

Thu hồi quyền trên kết nối đang mở (`backend/src/utils/yjsAccessControl.js`): sau khi đổi role, xóa thành viên hoặc xóa tài liệu, API gọi `POST /internal/access-changed` trên Yjs server (cấu hình `YJS_INTERNAL_URL`, mặc định `http://127.0.0.1:1234`; xác thực bằng JWT ký từ `JWT_SECRET`, audience `yjs-internal`). Yjs server kiểm tra lại các kết nối liên quan:

- Mất quyền (bị xóa khỏi workspace, tài liệu bị xóa): chặn mọi message ngay rồi đóng socket với mã `4403`. Client xin vé mới, nhận 403/404 và báo mất quyền.
- Bị hạ xuống viewer: chặn ghi ngay rồi đóng với mã `4409`. Client tải lại tài liệu từ server ở chế độ chỉ xem.
- Được nâng lên editor: đóng với mã `4409`; client kết nối lại với quyền sửa.

Nếu không gọi được Yjs server, nó vẫn tự kiểm tra lại mọi kết nối mỗi 30 giây (`YJS_ACCESS_RECHECK_MS`).

## Tạo tài liệu

`POST /api/workspaces/{workspaceId}/documents`

Chỉ `owner` hoặc `editor` được tạo tài liệu.

```json
{
  "title": "Tài liệu mới"
}
```

Nếu bỏ qua `title`, backend dùng tên mặc định `Untitled Document`.

## Đổi tên tài liệu

`PATCH /api/workspaces/{workspaceId}/documents/{documentId}`

Chỉ `owner` hoặc `editor` được đổi tên.

```json
{
  "title": "Tên tài liệu mới"
}
```

## Xóa tài liệu

`DELETE /api/workspaces/{workspaceId}/documents/{documentId}`

Chỉ `owner` hoặc `editor` được xóa. Đây là xóa mềm, không xóa document khỏi MongoDB:

```json
{
  "isDeleted": true,
  "deletedAt": "<DATE>"
}
```

## Các action được ghi vào Activity

- `CREATED_DOCUMENT`
- `RENAMED_DOCUMENT`
- `DELETED_DOCUMENT`
