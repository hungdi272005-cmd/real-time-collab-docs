# Workspace API

## Cập nhật và xóa mềm

- `PATCH /api/workspaces/{workspaceId}` với `{ "name": "Tên mới" }`: chỉ owner; tên được trim, từ 1–120 ký tự. Response có `workspace` và `role: owner` để FE cập nhật ngay.
- `DELETE /api/workspaces/{workspaceId}`: chỉ owner; đặt `isDeleted: true`, `deletedAt`, giữ lại membership, tài liệu, updates và bình luận. Không có API khôi phục trong thay đổi này.
- Workspace đã xóa không xuất hiện trong danh sách; mọi REST API bên trong bị chặn bằng 403. Yjs kiểm tra workspace trước bản tin và rà soát mỗi 2 giây, đóng kết nối cũ với `workspace-deleted`.
- Danh sách workspace bỏ qua cả membership đã bị xóa mềm. Bản ghi cũ thiếu `isDeleted` vẫn được đọc như bình thường.
- Đổi tên/xóa ghi activity `RENAMED_WORKSPACE`/`DELETED_WORKSPACE`. Lịch sử của workspace đã xóa được giữ trong DB nhưng không cho truy cập qua API workspace.

Test: owner đổi tên rồi quay lại danh sách phải thấy tên mới; editor/viewer không có nút quản lý và gọi API bị 403. Owner xác nhận xóa thì quay về danh sách; mở lại URL tài liệu/bình luận cũ bị chặn. Nội dung vẫn còn trong MongoDB, không bị xóa cứng.

Tất cả API trong tài liệu này yêu cầu JWT token, trừ khi ghi chú khác.

## Tạo workspace

`POST /api/workspaces`

```json
{
  "name": "Nhóm đồ án"
}
```

Người tạo workspace được thêm tự động với role `owner`.

Response `201` trả `{ message, workspace }`, trong đó `workspace` có thêm
`role: "owner"`, cùng cấu trúc với một phần tử của `GET /api/workspaces`.
FE có thể dùng ngay để hiển thị quyền mà không cần reload. Trường role này
được bổ sung vào response, không lưu vào collection `workspaces`.

## Lấy danh sách workspace của tôi

`GET /api/workspaces`

Trả về các workspace mà user hiện tại đang là thành viên hoạt động, kèm role của user.

## Kiểm tra quyền truy cập workspace

`GET /api/workspaces/{workspaceId}/access-check`

API kiểm tra user hiện tại có thuộc workspace hay không. Đây là endpoint kiểm tra quyền, có thể dùng khi debug hoặc kiểm thử middleware.

## Kiểm tra role thao tác

`POST /api/workspaces/{workspaceId}/role-check`

Chỉ `owner` và `editor` được nhận response thành công. Đây là endpoint kiểm thử middleware `requireRole`.

## Mẫu lỗi không có quyền

```json
{
  "message": "Bạn không có quyền thực hiện thao tác này"
}
```
