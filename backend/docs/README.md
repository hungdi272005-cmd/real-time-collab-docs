# Backend API Documentation

Tài liệu mô tả các API của backend cho frontend và các thành viên trong nhóm.

## Thông tin chung

- Base URL khi chạy local: `http://localhost:5000`
- Swagger UI: `http://localhost:5000/api-docs/`
- Định dạng request/response: `application/json`
- Các API yêu cầu đăng nhập dùng header:

```http
Authorization: Bearer <JWT_TOKEN>
```

## Danh sách tài liệu

- [Auth API](./auth-api.md)
- [Workspace API](./workspace-api.md)
- [Member API](./member-api.md)
- [Document API](./document-api.md)
- [Tab trong tài liệu (API, realtime, migration, xuất file)](./document-tabs.md)
- [Comment API và testcase](./comment-api.md)
- [Lưu và khôi phục nội dung realtime](./document-persistence.md)
- [Kết nối lại realtime và testcase](./realtime-reconnection.md)
- [Phân quyền realtime trên kết nối đang mở](./realtime-permissions.md)
- [Kiểm thử tải realtime](./realtime-load.md)
- [Activity API](./activity-api.md)
- [Chat API (REST + Socket.IO)](./chat-api.md)
- [Trợ lý AI cho đoạn văn được chọn](./ai-assistant.md)

## Chạy server chung

API, chat Socket.IO và Yjs mặc định chạy chung tiến trình/cổng bằng `npm run dev --prefix backend` hoặc `npm start --prefix backend`. Frontend dùng API ở `http://localhost:5000/api`, chat ở cùng origin và Yjs ở `ws://localhost:5000/yjs`.

Xem [kiến trúc, cấu hình local/Docker/Render và kiểm thử](./unified-server.md). `npm run dev:yjs --prefix backend` chỉ dành cho chế độ standalone tách biệt; không chạy đồng thời với server chung trên cùng dữ liệu.

## Bảo mật API

| Biến môi trường       | Mặc định                                      | Ý nghĩa                                                                  |
| --------------------- | --------------------------------------------- | ------------------------------------------------------------------------ |
| `CORS_ORIGINS`        | `http://localhost:5173,http://127.0.0.1:5173` | Các origin frontend được gọi API từ trình duyệt, phân tách bằng dấu phẩy |
| `LOGIN_RATE_LIMIT`    | `10`                                          | Số lần đăng nhập sai tối đa mỗi IP trong 15 phút                         |
| `REGISTER_RATE_LIMIT` | `20`                                          | Số lần gọi đăng ký tối đa mỗi IP trong 1 giờ                             |

Đăng nhập/liên kết Google dùng giới hạn 10 yêu cầu mỗi IP trong 15 phút. Cần
cấu hình `GOOGLE_CLIENT_ID` ở backend và `VITE_GOOGLE_CLIENT_ID` ở frontend;
xem hướng dẫn chi tiết trong [Auth API](./auth-api.md).

Khi triển khai frontend ở domain khác, phải đặt `CORS_ORIGINS` trong `backend/.env`. Giới hạn tần suất được lưu trong bộ nhớ của tiến trình và tính theo IP; nếu chạy sau reverse proxy cần cấu hình `trust proxy` của Express để lấy đúng IP client.

Response `500` chỉ trả `{ "message": "Lỗi server" }`; chi tiết lỗi được ghi vào log server.

## Quy ước quyền

| Role     | Quyền chính                                          |
| -------- | ---------------------------------------------------- |
| `owner`  | Quản lý workspace, member, document                  |
| `editor` | Xem, tạo, đổi tên và xóa document; có thể mời member |
| `viewer` | Xem workspace, member, document và activity          |

Chat của workspace mở cho cả ba role.

`isEditable` là trường được tính trong response của API mở tài liệu. Trường này là `true` với `owner`/`editor` và `false` với `viewer`; không lưu thành một field riêng trong database.

## Mã lỗi thường gặp

| Mã    | Ý nghĩa                                    |
| ----- | ------------------------------------------ |
| `400` | Dữ liệu gửi lên không hợp lệ               |
| `401` | Thiếu hoặc sai JWT token                   |
| `403` | Không có quyền truy cập hoặc không đủ role |
| `404` | Không tìm thấy tài nguyên                  |
| `409` | Tài nguyên đã tồn tại                      |
| `429` | Gọi đăng nhập/đăng ký quá nhiều lần        |
| `500` | Lỗi server                                 |

- [Quản lý mật khẩu, SMTP và thu hồi phiên](password-management.md)
