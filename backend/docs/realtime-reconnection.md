# Kết nối lại editor realtime

Frontend giữ nguyên `Y.Doc`, provider, nội dung và lịch sử undo/redo khi mất kết nối. Nút **Kết nối lại** không tạo lại tài liệu trống hoặc tải JSON cũ đè lên dữ liệu đang mở.

## Luồng xử lý

1. Mất WebSocket: tạm khóa chỉnh sửa, giữ nội dung hiện có, bỏ xác nhận “Đã lưu” của kết nối trước.
2. Xin lại chi tiết tài liệu và ticket từ REST API trước **mỗi lần** mở WebSocket. Ticket 60 giây dùng cho handshake; không cần thay ticket khi kết nối vẫn hoạt động.
3. Với lỗi mạng hoặc máy chủ: tự thử lại với backoff khoảng 1, 2, 4, 8, 16 rồi tối đa 30 giây, có jitter để các trình duyệt không nối lại cùng lúc. Mỗi lần thử có timeout 15 giây, bao gồm chờ API và đồng bộ WebSocket.
4. Nếu trình duyệt báo offline: tạm dừng thử; sự kiện online kích hoạt lại. Nút **Kết nối lại** cho phép thử ngay, không phải chờ hết backoff.
5. Yjs đồng bộ các update thiếu trên cùng tài liệu. Chỉ cho sửa sau khi đồng bộ xong và REST API xác nhận `isEditable`.
6. “Đã lưu” phải chờ checkpoint mới từ server, không tái sử dụng xác nhận của kết nối cũ.

API trả `401`: dừng thử và yêu cầu đăng nhập lại. `403`: dừng vì không còn quyền. `404`: tài liệu không còn tồn tại. `400`: yêu cầu không hợp lệ. Khi rời trang, hủy request, timer và event listener; response cũ không được mở lại socket.

Không có refresh token tự động. Chức năng này không cung cấp lưu offline bền vững qua reload/đóng trình duyệt. Các thay đổi đang chờ chỉ được giữ trong RAM của trang đang mở. Server cũng [kiểm tra quyền trên socket còn sống](./realtime-permissions.md): role đổi thì nối lại; membership bị thu hồi hoặc tài liệu bị xóa thì dừng retry ngay khi nhận close code tương ứng.

## Kiểm thử thủ công

Mở cùng tài liệu bằng hai tài khoản trong hai hồ sơ trình duyệt:

| Tình huống            | Thao tác                                                             | Kết quả mong đợi                                                          |
| --------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Ticket cũ hết hạn     | Để editor mở hơn 60 giây, rồi restart Yjs                            | Tự lấy ticket mới, kết nối và đồng bộ lại mà không reload                 |
| Server dừng           | `docker compose stop backend`, sau đó `docker compose start backend` | Có thông báo thử lại, khóa sửa tạm thời; tự khôi phục khi server sẵn sàng |
| Mất mạng              | Cho trình duyệt offline rồi online                                   | Nội dung vẫn hiển thị; tự nối lại và nhận thay đổi của tài khoản còn lại  |
| Thử lại thủ công      | Bấm Kết nối lại trong lúc đang chờ                                   | Thử ngay trên Y.Doc hiện tại; không nhân đôi nội dung                     |
| Quyền thay đổi        | Mất kết nối, đổi editor thành viewer, sau đó khôi phục kết nối       | Lấy lại quyền, mở ở chế độ chỉ xem                                        |
| Bị xóa khỏi workspace | Mất kết nối, xóa membership, nối lại                                 | API 403, ngừng retry và không cho sửa                                     |
| Tài liệu bị xóa       | Mất kết nối, xóa mềm tài liệu, nối lại                               | API 404, hiển thị thông báo và ngừng retry                                |
| JWT hết hạn           | Khi mất kết nối, dùng JWT đăng nhập đã hết hạn                       | API 401, yêu cầu đăng nhập lại                                            |
| Rời trang khi chờ     | Chuyển sang tài liệu khác khi đang retry                             | Không có request/socket của tài liệu cũ tự mở lại                         |

## Test tự động

```powershell
npm test --prefix frontend
$env:TEST_MONGODB_URI="mongodb://localhost:27017/collab_test"
npm test --prefix backend
```

Frontend kiểm tra retry/ticket mới, timeout, offline/online, lỗi quyền, cleanup và xác nhận lưu mới. Test tích hợp dùng WebSocket server thật để từ chối ticket hết hạn, cấp ticket mới và đồng bộ thay đổi còn trong RAM cùng thay đổi của người khác sau khi server bị kill rồi khởi động lại.
