# Thiết kế hệ thống (Tuần 1)

Tài liệu này mô tả thiết kế **theo đúng trạng thái hiện tại của mã nguồn**. Những chỗ còn khác với báo cáo tổng quan được ghi ở mục cuối, để cả nhóm thống nhất trước khi sửa.

## 1. Vai trò và phân quyền

| Vai trò                 | Quyền                                                                                       |
| ----------------------- | ------------------------------------------------------------------------------------------- |
| `owner` (chủ workspace) | Toàn quyền: thêm, xoá, đổi quyền thành viên; tạo, đổi tên, xoá tài liệu; chỉnh sửa tài liệu |
| `editor`                | Tạo, đổi tên, xoá và chỉnh sửa tài liệu                                                     |
| `viewer`                | Xem danh sách tài liệu và hoạt động                                                         |
| Người ngoài workspace   | Bị chặn ở mọi API của workspace (`checkWorkspaceMember`) và ở Yjs WebSocket                 |

Quyền luôn được kiểm tra ở backend (middleware `checkWorkspaceMember`, `requireRole`, và khi xác thực ticket của Yjs server), không chỉ ẩn nút trên giao diện.

## 2. Use case

```mermaid
flowchart LR
  guest([Khách])
  member([Thành viên])
  owner([Chủ workspace])

  guest --> UC1[Đăng ký / Đăng nhập]
  member --> UC2[Xem workspace của mình]
  member --> UC3[Tạo workspace]
  member --> UC4[Xem danh sách tài liệu]
  member --> UC5[Tạo / đổi tên / xoá tài liệu]
  member --> UC6[Cùng chỉnh sửa tài liệu]
  member --> UC7[Xem lịch sử hoạt động]
  member --> UC8[Chat trong workspace]
  owner --> UC9[Thêm / xoá thành viên]
  owner --> UC10[Đổi quyền thành viên]
  owner -.kế thừa.-> member
```

| Use case                      | Trạng thái                                        |
| ----------------------------- | ------------------------------------------------- |
| UC1 Đăng ký, đăng nhập        | Đã làm                                            |
| UC2–UC5 Workspace và tài liệu | Đã làm                                            |
| UC6 Cùng chỉnh sửa (Yjs)      | Đã có PoC; còn thiếu hiển thị người đang tham gia |
| UC7 Lịch sử hoạt động         | Có API, giao diện chưa nối                        |
| UC8 Chat                      | Đã làm: chat theo workspace, tab Chat             |
| UC9–UC10 Quản lý thành viên   | Có API, giao diện chưa nối                        |

## 3. Kiến trúc

```mermaid
flowchart LR
  subgraph Browser
    UI[React + Tiptap]
    YC[Yjs Doc + y-websocket]
  end
  UI -- REST / JWT --> API[Server chung :5000]
  YC -- WebSocket + ticket --> API
  API --> YJS[Yjs gateway /yjs, cùng server]
  UI -- Socket.IO (chat) / JWT --> API
  API --> DB[(MongoDB)]
  YJS --> DB
```

- **Express API** (`backend/src/server.js`): auth, workspace, thành viên, tài liệu, hoạt động. Cấu trúc gồm `routes`, `controllers`, `services`, `middleware` và `models`.
- **Yjs gateway** (`backend/src/socket/yjsGateway.js`): chạy chung HTTP server với API/chat; runner standalone `yjsServer.js` chỉ dùng cho thử nghiệm tách biệt. Khi client kết nối, server kiểm tra ticket JWT ngắn hạn (`POST .../documents/:id/yjs-ticket`) và quyền thành viên. Server nạp `documentstates` cùng `documentupdates`, gom update thành lô và xác nhận lưu qua bản tin WebSocket riêng sau khi MongoDB ghi thành công. Snapshot được tạo định kỳ và khi đóng phòng; chỉ dọn log sau khi snapshot và `documents.content` đều ghi thành công. Lỗi ghi được tự thử lại. Xem [chi tiết lưu và khôi phục](../backend/docs/document-persistence.md).
- **Socket.IO** (`backend/src/socket/chatSocket.js`): chat theo workspace, chạy chung tiến trình và cổng với Express API, tách khỏi phần đồng bộ tài liệu. Tin nhắn được gửi qua socket và lưu vào `messages`; lịch sử đọc qua REST. Membership được kiểm tra lại từ database khi đọc, khi gửi và trước mỗi lần phát tin. Xem [Chat API](../backend/docs/chat-api.md).

### Luồng mở và chỉnh sửa tài liệu

```mermaid
sequenceDiagram
  participant B as Trình duyệt
  participant A as Express API
  participant Y as Yjs server
  participant M as MongoDB
  B->>A: GET /documents/:id (JWT)
  B->>A: POST /documents/:id/yjs-ticket
  A-->>B: ticket (60s)
  B->>Y: WebSocket document:<id>?ticket=...
  Y->>M: kiểm tra document + membership
  Y->>M: đọc documentstates + documentupdates
  Y-->>B: trạng thái Yjs hiện tại
  B->>Y: update khi gõ
  Y-->>B: phát cho các client khác
  Y->>M: lưu update
  Y-->>B: xác nhận checkpoint đã lưu
  Note over Y,M: định kỳ hoặc người cuối rời phòng
  Y->>M: ghi snapshot và documents.content, rồi xoá update đã gộp
```

## 4. Database

```mermaid
erDiagram
  USER ||--o{ WORKSPACE : "sở hữu (ownerId)"
  USER ||--o{ WORKSPACE_MEMBER : "tham gia"
  WORKSPACE ||--o{ WORKSPACE_MEMBER : "có"
  WORKSPACE ||--o{ DOCUMENT : "chứa"
  DOCUMENT ||--o| DOCUMENT_STATE : "snapshot Yjs"
  DOCUMENT ||--o{ DOCUMENT_UPDATE : "update Yjs chưa gộp"
  WORKSPACE ||--o{ MESSAGE : "chat"
  WORKSPACE ||--o{ ACTIVITY : "ghi lại"
  USER ||--o{ MESSAGE : "gửi"
  USER ||--o{ ACTIVITY : "thực hiện"

  USER { ObjectId _id string name string email string passwordHash date createdAt }
  WORKSPACE { ObjectId _id string name ObjectId ownerId date createdAt }
  WORKSPACE_MEMBER { ObjectId workspaceId ObjectId userId string role bool isActive date removedAt date createdAt }
  DOCUMENT { ObjectId _id ObjectId workspaceId string title ObjectId createdBy mixed content bool isDeleted date deletedAt date updatedAt }
  DOCUMENT_STATE { ObjectId _id ObjectId documentId binary snapshot date updatedAt }
  DOCUMENT_UPDATE { ObjectId _id ObjectId documentId binary updateData date createdAt }
  MESSAGE { ObjectId _id ObjectId workspaceId ObjectId userId string content string clientId date createdAt }
  ACTIVITY { ObjectId _id ObjectId workspaceId ObjectId userId string action ObjectId targetId date createdAt }
```

- `workspacemembers` có unique index `(workspaceId, userId)` và được xoá mềm (`isActive`, `removedAt`). Thời điểm tham gia chính là `createdAt`.
- `documents` được xoá mềm (`isDeleted`). `content` là JSON Tiptap: khởi tạo nội dung cho tài liệu mới, và được cập nhật mỗi lần gộp, dùng để xem trước hoặc xuất file.
- `documentstates` có unique index `documentId`; mỗi tài liệu có tối đa một snapshot.
- `documentupdates` có index `(documentId, createdAt)`. Update đã được xác nhận lưu có thể khôi phục sau khi server dừng đột ngột. Trong lúc gộp có thể còn update trùng snapshot; Yjs áp dụng lại an toàn. Thay đổi chưa được xác nhận vẫn có nguy cơ mất khi tiến trình bị kill.

## 5. API hiện có

| Phương thức        | Đường dẫn                                                       | Quyền                           |
| ------------------ | --------------------------------------------------------------- | ------------------------------- |
| POST               | `/api/auth/register`, `/api/auth/login`                         | Công khai                       |
| GET, POST          | `/api/workspaces`                                               | Đã đăng nhập                    |
| GET, POST          | `/api/workspaces/:workspaceId/members`                          | Thành viên / owner              |
| PATCH              | `/api/workspaces/:workspaceId/members/:userId/role`             | owner                           |
| DELETE             | `/api/workspaces/:workspaceId/members/:userId`                  | owner                           |
| GET                | `/api/workspaces/:workspaceId/activities`                       | Thành viên                      |
| GET                | `/api/workspaces/:workspaceId/messages`                         | Thành viên                      |
| Socket.IO          | `http://<host>:5000`, sự kiện `chat:join`, `chat:send`          | JWT + thành viên                |
| GET, POST          | `/api/workspaces/:workspaceId/documents`                        | Thành viên / owner, editor      |
| GET, PATCH, DELETE | `/api/workspaces/:workspaceId/documents/:documentId`            | Thành viên / owner, editor      |
| POST               | `/api/workspaces/:workspaceId/documents/:documentId/yjs-ticket` | owner, editor, viewer (chỉ xem) |
| WebSocket          | `ws://<host>:5000/yjs/document:<documentId>?ticket=...`         | Ticket hợp lệ                   |

Chi tiết request và response: `backend/docs/` và Swagger tại `http://localhost:5000/api-docs`.

## 6. Giao diện

| Màn hình                                                 | Route                                                   | Trạng thái                                          |
| -------------------------------------------------------- | ------------------------------------------------------- | --------------------------------------------------- |
| Landing                                                  | `/`                                                     | Đã làm                                              |
| Đăng nhập / Đăng ký                                      | `/login`, `/register`                                   | Đã làm                                              |
| Dashboard: tổng quan, danh sách workspace, tạo workspace | `/dashboard`                                            | Đã làm                                              |
| Workspace: tổng quan, tài liệu, hoạt động                | `/workspaces/:workspaceId`                              | Tab tài liệu đã nối API; tab hoạt động còn để trống |
| Editor cộng tác                                          | `/workspaces/:workspaceId/documents/:documentId/editor` | PoC: toolbar cơ bản, trạng thái kết nối             |

Khung màn hình Editor dự kiến:

```
+--------------------------------------------------------------+
| ← Workspace / Tên tài liệu              [A][B][C] đang online |
+--------------------------------------------------------------+
| [B] [I] [H1] [H2] [• List]                    ● Đã kết nối   |
+-----------------------------------------------+--------------+
|                                               |  Chat        |
|   Nội dung tài liệu (Tiptap + Yjs)            |  ...         |
|   (con trỏ của người khác hiển thị màu)       |  [ nhập... ] |
+-----------------------------------------------+--------------+
```

## 7. Môi trường chạy (Tuần 2)

```bash
docker compose up --build
```

| Service         | Cổng  | Vai trò                  |
| --------------- | ----- | ------------------------ |
| `frontend`      | 5173  | React (Vite dev server)  |
| `backend`       | 5000  | Express API + chat + Yjs |
| `mongodb`       | 27017 | Database                 |
| `mongo-express` | 8082  | Xem database             |

`mongodb` và `mongo-express` chỉ mở trên `127.0.0.1` của máy chạy Docker. Biến môi trường: xem mục 5 trong `README.md`.

Chạy không dùng Docker: `npm run dev` trong `backend/`, rồi `npm run dev` trong `frontend/`.

## 8. Điều chỉnh so với báo cáo tổng quan (đã chốt)

1. **Vai trò:** giữ 3 vai trò `owner` / `editor` / `viewer`. "Thành viên" trong báo cáo tương ứng với `editor`; `viewer` là vai trò chỉ xem được bổ sung thêm. Thành viên mới mặc định là `viewer`, và owner nâng lên `editor` khi cần.
2. **`documentStates`:** đã thêm, như mô tả ở mục 3 và 4.
3. **Đường dẫn API tài liệu:** giữ dạng lồng `/api/workspaces/:workspaceId/documents/:documentId` thay cho `/api/documents/:id`, để quyền workspace được kiểm tra ngay từ đường dẫn.
4. **Cấu trúc backend:** giữ cách chia theo lớp (`routes`, `controllers`, `services`, `middleware`, `models`) thay cho `modules/`. Phần Socket.IO đặt ở `src/socket/`.
5. **Phạm vi chat:** chat theo workspace (một cuộc trò chuyện chung cho mỗi workspace), không tách theo từng tài liệu; khớp với `messages.workspaceId` và UC8.

Chi tiết server chung, shutdown và cấu hình Render: [unified-server.md](../backend/docs/unified-server.md).
