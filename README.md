# Real-Time Collaborative Document Editing System

## 1. Mô tả bài toán

Website cho phép các thành viên cùng tham gia một không gian làm việc, tạo tài liệu và chỉnh sửa tài liệu đó đồng thời theo thời gian thực. Hỗ trợ chat, quản lý thành viên và lưu lịch sử hoạt động.

## 2. Công nghệ sử dụng

- **Frontend:** React + Vite, Tiptap, Yjs, Y-Websocket
- **Backend:** Node.js + Express, Socket.IO, Yjs Provider
- **Database:** MongoDB (Mongoose)
- **Deployment:** Docker Compose

## 3. Cấu trúc dự án (Monorepo)

- `/frontend`: Code giao diện người dùng
- `/backend`: Code API và Real-time server
- `docker-compose.yml`: Cấu hình môi trường chạy

## 4. Kiểm tra code và CI

Sau khi clone, chạy `npm ci` tại thư mục gốc để cài công cụ kiểm tra và kích hoạt
Husky. Dependency ứng dụng vẫn được cài riêng bằng `npm ci --prefix backend` và
`npm ci --prefix frontend`. Dùng Node.js 22 để khớp môi trường CI.

```powershell
npm run lint
npm run format:check
npm run format
npm run check
```

Husky chạy lint-staged trước mỗi commit: ESLint sửa lỗi có thể tự sửa và Prettier
định dạng các file FE/BE đã stage. Nếu còn lỗi lint, commit sẽ bị chặn để sửa.
Chạy `npm run prepare` nếu cần kích hoạt lại hook. Chỉ chạy frontend/backend trong
Docker không tự cài Git hook trên máy host; vẫn cần `npm ci` tại thư mục gốc.

GitHub Actions trong `.github/workflows/ci.yml` chạy khi push vào `main`/`develop`
hoặc mở/cập nhật PR hướng tới hai nhánh này, gồm ba job:

- `Lint and format`: kiểm tra source FE/BE và định dạng.
- `Backend tests`: chạy Jest/Supertest với MongoDB riêng và database `collab_test`.
- `Frontend build`: build ứng dụng bằng Vite.

CI không cần `.env` thật hoặc secret production. Có thể chạy test local với
MongoDB đang hoạt động:

```powershell
$env:TEST_MONGODB_URI="mongodb://localhost:27017/collab_test"
npm test --prefix backend
```

Chỉ dùng database dành riêng cho test vì các suite có thao tác xóa dữ liệu test.
Sau lần chạy CI đầu tiên, quản trị repo có thể chọn ba check trên trong ruleset
để yêu cầu thành công trước khi merge. Chưa cấu hình CD vì chưa chọn đích deploy.

## 5. Cấu hình môi trường

Các file `.env` và `.env.local` không được commit. Mỗi thư mục có một file mẫu:

| File mẫu                | Sao chép thành        | Bắt buộc                                                 |
| ----------------------- | --------------------- | -------------------------------------------------------- |
| `backend/.env.example`  | `backend/.env`        | Có. API, Yjs server và Docker Compose đều đọc file này   |
| `frontend/.env.example` | `frontend/.env.local` | Không. Chỉ cần khi API hoặc Yjs không ở địa chỉ mặc định |

```powershell
Copy-Item backend/.env.example backend/.env
```

Sau khi sao chép, đổi `JWT_SECRET` thành một chuỗi ngẫu nhiên. Frontend đọc
`VITE_API_URL` (mặc định `http://localhost:5000/api`) và `VITE_YJS_URL` (mặc định
`ws://127.0.0.1:1234`); Vite chỉ đọc hai biến này lúc khởi động dev server hoặc
lúc build, nên phải chạy lại sau khi sửa. Chat (Socket.IO) dùng chung origin với
`VITE_API_URL`; đặt `VITE_SOCKET_URL` nếu cần địa chỉ khác.

Trong Docker Compose, MongoDB (`27017`) và mongo-express (`8082`) chỉ mở trên
`127.0.0.1` của máy chạy Docker vì MongoDB dev không bật xác thực. Frontend,
API và Yjs vẫn mở trên mọi địa chỉ của máy.
