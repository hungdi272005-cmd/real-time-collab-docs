# Chat API

Chat được chốt **theo workspace**: mỗi workspace có một cuộc trò chuyện chung, không tách theo tài liệu. Mọi thành viên đang hoạt động (`owner`, `editor`, `viewer`) đều đọc và gửi được.

- Lịch sử: REST, `GET /api/workspaces/{workspaceId}/messages`.
- Gửi và nhận realtime: Socket.IO, chạy chung cổng với Express API (mặc định `http://localhost:5000`). Mã nguồn ở `src/socket/chatSocket.js`.

## Lấy lịch sử tin nhắn

`GET /api/workspaces/{workspaceId}/messages`

| Tham số  | Ý nghĩa                                                      |
| -------- | ------------------------------------------------------------ |
| `limit`  | Số tin mỗi trang, mặc định `30`, tối đa `100`                |
| `before` | ID tin nhắn; trả về các tin cũ hơn (cuộn lên xem lịch sử)    |
| `after`  | ID tin nhắn; trả về các tin mới hơn (bù tin lỡ khi mất mạng) |

Không gửi con trỏ thì nhận trang mới nhất. Không dùng `before` và `after` cùng lúc. Tin nhắn luôn xếp từ cũ đến mới; `hasMore` cho biết còn tin theo hướng đang lấy.

### Response thành công: `200`

```json
{
  "message": "Lấy tin nhắn thành công",
  "messages": [
    {
      "id": "<MESSAGE_ID>",
      "workspaceId": "<WORKSPACE_ID>",
      "user": { "id": "<USER_ID>", "name": "Nguyễn Văn A" },
      "content": "Xin chào",
      "clientId": "<CLIENT_ID>",
      "createdAt": "<DATE>"
    }
  ],
  "hasMore": true
}
```

Lỗi: `400` con trỏ hoặc `limit` không hợp lệ, `401` thiếu token, `403` không phải thành viên đang hoạt động.

## Socket.IO

Kết nối bằng JWT đăng nhập; token sai bị từ chối với lỗi `unauthorized`.

```js
const socket = io('http://localhost:5000', { auth: { token } });
```

| Sự kiện        | Chiều           | Dữ liệu                              | Trả lời (ack)           |
| -------------- | --------------- | ------------------------------------ | ----------------------- |
| `chat:join`    | client → server | `{ workspaceId }`                    | `{ ok: true }`          |
| `chat:leave`   | client → server | `{ workspaceId }`                    | `{ ok: true }`          |
| `chat:send`    | client → server | `{ workspaceId, content, clientId }` | `{ ok: true, message }` |
| `chat:message` | server → client | tin nhắn, cùng dạng với REST         |                         |
| `chat:revoked` | server → client | `{ workspaceId }`                    |                         |

Khi thất bại, ack là `{ ok: false, code, message }`:

| `code`         | Ý nghĩa                                                          |
| -------------- | ---------------------------------------------------------------- |
| `forbidden`    | Không phải thành viên đang hoạt động của workspace               |
| `invalid`      | `content` rỗng hoặc dài quá 2000 ký tự, `clientId` sai định dạng |
| `rate-limited` | Quá 20 lần gửi trong 10 giây trên một kết nối                    |
| `unavailable`  | Lỗi server                                                       |

`content` được cắt khoảng trắng hai đầu. `clientId` là chuỗi 8–64 ký tự gồm chữ, số, `_`, `-` (ví dụ UUID) do client sinh cho mỗi tin.

## Kiểm tra membership

Membership luôn được đọc từ database, không dựa vào trạng thái lúc kết nối:

- khi đọc lịch sử (`checkWorkspaceMember`), khi `chat:join` và ở mỗi `chat:send`;
- trước mỗi lần phát `chat:message`, server loại khỏi phòng các kết nối không còn là thành viên, nên người vừa bị xoá không nhận được tin đó;
- mỗi 5 giây server kiểm tra lại các phòng đang mở.

Kết nối bị loại nhận `chat:revoked`. Sau đó gửi, vào lại phòng và đọc lịch sử đều bị từ chối cho tới khi được mời lại.

## Mất mạng và gửi trùng

- **Gửi trùng:** `(workspaceId, userId, clientId)` có unique index. Gửi lại cùng `clientId` trả về đúng tin đã lưu và không phát lại, nên client có thể gửi lại an toàn khi không nhận được ack.
- **Mất mạng (frontend, `src/chat/chatClient.js`):** tin đang gửi được giữ lại và tự gửi lại với cùng `clientId` khi kết nối trở lại. Sau khi vào lại phòng, client tải bù các tin bị lỡ bằng `after`; nếu lỡ quá 5 trang thì lấy lại trang mới nhất. Tin đến qua nhiều đường (ack, `chat:message`, REST) được khử trùng theo `id`.
- Tin không gửi được (hết thời gian chờ, bị từ chối) hiện trạng thái lỗi kèm nút **Gửi lại** và **Xoá**.

## Giới hạn hiện tại

- Server chat chạy một tiến trình. Chạy nhiều instance cần thêm Socket.IO adapter (ví dụ Redis) để phát tin giữa các instance.
- Con trỏ phân trang dựa trên thứ tự `_id`, đúng thứ tự khi chỉ có một tiến trình ghi tin nhắn.
- Giới hạn tần suất tính theo từng kết nối và lưu trong bộ nhớ.
- Chưa có sửa/xoá tin nhắn, trạng thái đã đọc và thông báo tin mới.

## Kiểm tra giao diện

Chuẩn bị một workspace với hai tài khoản thành viên, mở tab **Chat** ở hai trình duyệt.

| Trường hợp    | Thao tác                                                    | Kết quả mong đợi                                                         |
| ------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------ |
| Gửi và nhận   | A gửi tin                                                   | Tin hiện ngay ở cả A và B, đúng một lần                                  |
| Lịch sử       | Tải lại trang; bấm "Tải tin nhắn cũ hơn" khi có trên 30 tin | Tin cũ vẫn còn; vị trí cuộn không nhảy khi tải thêm                      |
| Mất mạng      | Tắt mạng của A, gửi 2 tin, bật mạng lại                     | Tin hiện "Sẽ gửi khi có kết nối", rồi được gửi đúng một lần, đúng thứ tự |
| Bù tin lỡ     | Tắt mạng của A, B gửi tin, bật mạng lại của A               | A thấy các tin B đã gửi                                                  |
| Thu hồi quyền | Owner xoá B khỏi workspace                                  | Trong khoảng 5 giây B thấy "Đã mất quyền truy cập", ô nhập bị khoá       |
| Người ngoài   | Gọi API lịch sử bằng tài khoản không thuộc workspace        | `403`                                                                    |
