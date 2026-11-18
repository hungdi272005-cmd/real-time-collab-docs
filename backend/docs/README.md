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
- [Comment API và testcase](./comment-api.md)
- [Lưu và khôi phục nội dung realtime](./document-persistence.md)
- [Kết nối lại realtime và testcase](./realtime-reconnection.md)
- [Phân quyền realtime trên kết nối đang mở](./realtime-permissions.md)
- [Kiểm thử tải realtime](./realtime-load.md)
- [Activity API](./activity-api.md)
- [Chat API (REST + Socket.IO)](./chat-api.md)

## Chạy thử Yjs WebSocket

Yjs WebSocket chạy như một tiến trình riêng và dùng cùng MongoDB với Express. Cấu hình `MONGODB_URI`, `JWT_SECRET`, `YJS_HOST` (mặc định `127.0.0.1`) và `YJS_PORT` (mặc định `1234`) trong `backend/.env`; sao chép từ `backend/.env.example`.

Chạy Express và Yjs server ở hai terminal:

```powershell
npm --prefix backend run dev
npm --prefix backend run dev:yjs
```

Frontend mặc định gọi API ở `http://localhost:5000/api` và Yjs ở `ws://127.0.0.1:1234`. Khi dùng địa chỉ khác, đặt `VITE_API_URL` và `VITE_YJS_URL` trong `frontend/.env.local` (mẫu: `frontend/.env.example`). Kết nối Yjs dùng ticket ngắn hạn lấy từ API document; `owner/editor` được sửa, `viewer` chỉ xem nội dung realtime. Server chặn update từ kết nối viewer. Yjs updates và nội dung khởi tạo được lưu trong MongoDB. Không mở WebSocket ra Internet khi chưa cấu hình HTTPS/WSS và kiểm tra bảo mật triển khai.

## Bảo mật API

| Biến môi trường       | Mặc định                                      | Ý nghĩa                                                                  |
| --------------------- | --------------------------------------------- | ------------------------------------------------------------------------ |
| `CORS_ORIGINS`        | `http://localhost:5173,http://127.0.0.1:5173` | Các origin frontend được gọi API từ trình duyệt, phân tách bằng dấu phẩy |
| `LOGIN_RATE_LIMIT`    | `10`                                          | Số lần đăng nhập sai tối đa mỗi IP trong 15 phút                         |
| `REGISTER_RATE_LIMIT` | `20`                                          | Số lần gọi đăng ký tối đa mỗi IP trong 1 giờ                             |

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
