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

## Ảnh trong tài liệu

`POST /api/workspaces/{workspaceId}/documents/{documentId}/images` nhận body nhị phân của ảnh PNG, JPEG, GIF hoặc WebP, `Content-Type` đúng với tệp và JWT. Owner/editor được tải ảnh tối đa 2 MB. Server kiểm tra chữ ký tệp và lưu ảnh riêng trong MongoDB; nội dung Yjs chỉ giữ `src` dạng `syncdoc-image:<workspaceId>:<documentId>:<imageId>`.

`GET /api/workspaces/{workspaceId}/documents/{documentId}/images/{imageId}` trả ảnh cho thành viên còn quyền xem tài liệu. Request cần JWT; ảnh không được cache và không thể đọc nếu workspace/tài liệu đã xóa hoặc thành viên bị thu hồi. Viewer xem được ảnh nhưng không tải ảnh mới.

Editor tải ảnh bằng token, tạo URL tạm trong trình duyệt và thu hồi khi node ảnh biến mất. Nếu ảnh không còn tồn tại hoặc request thất bại, editor hiển thị lỗi ngay tại vị trí ảnh. Đổi chiều rộng, sửa mô tả alt và xóa node ảnh nằm trong nội dung Yjs nên đồng bộ qua realtime. Xóa node không xóa bản nhị phân tức thì vì node có thể còn trong lịch sử hoặc tab khác; ảnh được giữ cùng dữ liệu tài liệu để hỗ trợ khôi phục sau này.

Khi xuất Markdown, ảnh đã lưu được nhúng thành data URL để file có thể mở độc lập; khi xuất PDF, ứng dụng tải ảnh trước khi tạo file. Ảnh từ URL ngoài vẫn phụ thuộc máy chủ gốc và CORS khi xuất PDF.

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
