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

`document.content` là bản JSON được cập nhật định kỳ khi tạo snapshot; editor phải khôi phục qua Yjs snapshot và update log để nhận nội dung mới nhất. Xem [cơ chế lưu và xác nhận “Đã lưu”](./document-persistence.md).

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

`role` và `isEditable` phản ánh quyền tại thời điểm cấp vé; Yjs server vẫn tự kiểm tra lại quyền trong database.

Endpoint cấp ticket cho `owner`, `editor` và `viewer`. Viewer nhận nội dung và các thay đổi realtime ở chế độ chỉ xem; không có thanh công cụ chỉnh sửa. Server kiểm tra quyền trước khi xử lý bản tin và định kỳ trên các socket đang mở. Khi role đổi, server đóng socket cũ và frontend tự kết nối lại để xác nhận quyền. Khi membership bị thu hồi hoặc tài liệu bị xóa, kết nối bị đóng và ngừng retry. SyncStep2/Update từ viewer không thể sửa nội dung server. Xem [phân quyền realtime](./realtime-permissions.md).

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
