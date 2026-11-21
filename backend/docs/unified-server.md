# Server chung: API, chat và Yjs

## Kiến trúc

`npm start` / `npm run dev` trong backend khởi chạy **một tiến trình Node, một HTTP server và một cổng**:

| Đường dẫn                               | Chức năng                                                                      |
| --------------------------------------- | ------------------------------------------------------------------------------ |
| `/api/...`                              | REST API, xác thực bằng JWT                                                    |
| `/api-docs`                             | Swagger                                                                        |
| `/socket.io/`                           | Socket.IO cho chat, gồm polling và WebSocket upgrade                           |
| `/yjs/document:<documentId>?ticket=...` | Yjs cho nội dung/con trỏ, vé ngắn hạn                                          |
| `/health`                               | 200 khi MongoDB đã kết nối và server sẵn sàng, 503 khi chưa sẵn sàng/đang dừng |

- `src/server.js`: entrypoint dùng chung; MongoDB kết nối trước khi mở cổng.
- `src/unifiedServer.js`: HTTP, health check và phân tuyến upgrade.
- `src/socket/yjsGateway.js`: xác thực vé, phòng Yjs, phân quyền, persistence; không tự mở cổng hay kết nối MongoDB.
- `src/serverRuntime.js`: kiểm tra cấu hình, nhận SIGTERM/SIGINT và điều phối đóng tài nguyên.
- Socket.IO được đặt `destroyUpgrade: false`: nó chỉ xử lý `/socket.io/`, không tự hủy handshake Yjs đang chờ MongoDB. Gateway chỉ chấp nhận `/yjs/`; đường dẫn khác bị từ chối.

Logic lưu MongoDB, chỉ-xem, làm mới ticket, sessionVersion và thu hồi quyền trên kết nối đang mở được giữ lại. Chỉ chạy một backend/replica: không chạy server Yjs standalone và server chung đồng thời trên cùng dữ liệu; hiện chưa có điều phối nhiều tiến trình cùng ghi một tài liệu.

## Localhost

```powershell
npm run dev --prefix backend
npm run dev --prefix frontend
```

Mặc định: API/chat `http://localhost:5000`, Yjs `ws://localhost:5000/yjs`. Backend bind `HOST=0.0.0.0`, lấy cổng từ `PORT` (mặc định 5000).

Frontend lấy origin của `VITE_API_URL` rồi đổi http→ws hoặc https→wss và thêm `/yjs`. Không cần đặt `VITE_YJS_URL` trừ khi cố ý dùng địa chỉ khác. Nếu `.env.local` cũ chứa `VITE_YJS_URL=ws://127.0.0.1:1234`, xóa dòng đó hoặc đổi sang `ws://localhost:5000/yjs`, rồi restart frontend vì Vite chỉ đọc env lúc khởi động/build.

`src/yjsServer.js` / `npm run dev:yjs` vẫn là runner standalone dành cho thử nghiệm tách biệt, cổng 1234 và đường dẫn gốc `/document:...`. Không dùng runner này trong triển khai server chung. Bộ test persistence và bài đo tải mặc định đã chuyển sang entrypoint chung.

## Docker

Compose mặc định chỉ có frontend, backend, MongoDB và mongo-express; không cần container Yjs riêng. Backend có `stop_grace_period: 30s`.

Khi nâng cấp từ cấu hình cũ, dừng container Yjs cũ **trước** khi khởi động backend mới. Kiểm tra container bằng:

```powershell
docker ps --filter label=com.docker.compose.service=yjs
```

Sau khi dừng đúng container cũ, chạy:

```powershell
docker compose up -d --build backend frontend
```

Nếu đang dùng SMTP sandbox, thêm `-f docker-compose.yml -f docker-compose.mail.yml` như hướng dẫn quản lý mật khẩu. Không xóa volume MongoDB.

## Render: một Web Service

File `render.yaml` ở gốc khai báo một Web Service Node, không có worker/Yjs thứ hai:

- Root Directory: `backend`.
- Build: `npm ci --omit=dev`.
- Start: `npm start`.
- Health Check Path: `/health`.
- Node 22, một instance, `HOST=0.0.0.0`; dùng `PORT` Render cung cấp, không cố định 5000 trên Render.
- Điền secret `MONGODB_URI` (Atlas), `JWT_SECRET` (Blueprint có thể sinh), `CORS_ORIGINS` và `PASSWORD_RESET_ORIGIN` (URL frontend HTTPS thật).
- `TRUST_PROXY=1` dành cho topology một reverse proxy trước ứng dụng; nếu thêm proxy khác, xác minh lại số hop. Không đặt trust proxy=true tùy tiện vì có thể làm sai giới hạn theo IP.

Ví dụ cấu hình frontend sau khi có URL backend:

```env
VITE_API_URL=https://syncdoc-backend.onrender.com/api
# Không bắt buộc vì tự suy ra từ API:
# VITE_YJS_URL=wss://syncdoc-backend.onrender.com/yjs
```

Chat tự dùng cùng origin với API nếu không có `VITE_SOCKET_URL`. Frontend không cần thấy các cổng nội bộ. Khởi động lại hoặc build lại frontend sau khi sửa env. Không đưa JWT_SECRET/MONGODB_URI/mật khẩu email vào biến VITE_*.

Tài liệu nền tảng: [HTTP/cổng Render](https://render.com/docs/web-services), [WebSocket/WSS](https://render.com/docs/websocket), [Blueprint](https://render.com/docs/blueprint-spec).

**Giới hạn phạm vi:** nhánh này chuẩn bị server chung và cấu hình deploy, chưa tạo dịch vụ Render/Atlas/Cloudflare thật. Render Free vẫn có cold start và hạn mức tài nguyên; benchmark localhost không chứng minh tải trên gói Free. SMTP Gmail cổng 465/587 vẫn bị chặn trên Render Free, nên phần email qua HTTPS phải được bổ sung ở nhánh riêng trước khi chốt quên mật khẩu hoạt động trên Render Free. Không dùng Mailpit để gửi email thật trên production.

## Dừng và deploy lại

SIGTERM/SIGINT chặn kết nối mới, chờ các handler chat đã nhận, chờ khởi tạo/phân quyền Yjs và xử lý update đã xếp hàng. Sau đó đóng socket, flush snapshot cuối về MongoDB, rồi mới ngắt MongoDB. Shutdown được gọi nhiều lần vẫn dùng cùng promise.

Sau 25 giây chưa đóng được, tiến trình thoát lỗi thay vì báo lưu thành công giả. Chỉ những sửa đổi đã được server xác nhận lưu mới được đảm bảo sau kill đột ngột. Không xóa/giảm kiểm tra quyền để ghép server.

## Kiểm thử

```powershell
$env:TEST_MONGODB_URI='mongodb://localhost:27017/collab_test'
npm test --prefix backend
npm test --prefix frontend
npm run check
```

`unifiedServer.test.js` kiểm tra HTTP/login/ticket trên cùng cổng; Socket.IO WebSocket và polling upgrade cùng tồn tại với Yjs/presence; handshake chậm hơn 1 giây không bị Engine.IO hủy; từ chối sai đường dẫn/ticket; viewer chỉ xem; thu hồi phiên ở cả chat/Yjs/API; lưu chat và snapshot trước khi đóng. Các bài restart, mất mạng, quyền và persistence hiện có chạy bằng `server.js` trên đường dẫn `/yjs/`.

Bài đo tải vẫn dùng database local riêng `collab_load_test`, server dùng cổng trống và không đụng backend ứng dụng. Các kết quả benchmark cũ là của lần đo cũ, không được coi là kết quả của kiến trúc mới nếu chưa chạy lại.
