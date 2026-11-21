# Lưu và khôi phục nội dung realtime

## Nguồn dữ liệu

- `documentupdates`: update Yjs nhị phân, gom các thay đổi trong khoảng 100 ms thành một lần ghi.
- `documentstates`: snapshot Yjs dùng để khôi phục cùng các update còn lại.
- `documents.content`: JSON Tiptap được cập nhật khi tạo snapshot. Đây là bản chiếu có thể trễ, không dùng để ghi đè trạng thái realtime đang mở.

Server tạo snapshot mỗi 30 giây khi có thay đổi, khi đạt 100 update trong bộ đếm, hoặc khi người cuối rời phòng. Snapshot và JSON phải ghi thành công trước khi xóa các update đã gộp. Update đến trong lúc ghi được giữ cho lô tiếp theo.

## Ý nghĩa “Đã lưu”

Server gửi bản tin WebSocket riêng loại `4`, gồm `version: 1`, `status`, `checkpoint` và `updatedAt`. Checkpoint là Yjs snapshot được mã hóa base64, chứa cả state vector và deletion set; vì vậy thao tác chỉ xóa chữ cũng phải chờ xác nhận mới.

Frontend chỉ hiển thị “Đã lưu” khi đã đồng bộ, còn kết nối và trạng thái hiện tại khớp checkpoint được MongoDB xác nhận. Metadata Awareness từ người cộng tác không được dùng để xác nhận lưu. Kết nối thành công và đồng bộ sang máy khác chưa có nghĩa là đã ghi database.

## Khi có lỗi hoặc server dừng

- Ghi MongoDB lỗi: giữ dữ liệu trong RAM, báo lỗi và tự thử lại sau 1, 2, 4, 8 rồi tối đa 10 giây, không cần người dùng gõ thêm.
- Người cuối rời phòng: giữ Y.Doc cho đến khi lưu cuối thành công. Mở lại cùng tài liệu phải chờ lần đóng trước hoàn tất.
- `SIGTERM`/`SIGINT`: chặn kết nối mới, chờ khởi tạo đang chạy, lưu các phòng và đóng MongoDB. Docker cho 30 giây; server có hạn chờ 25 giây và thoát lỗi nếu không lưu kịp.
- Khởi động lại: đọc snapshot rồi áp dụng update log còn lại. Phát lại update trùng là an toàn nhờ Yjs.

Các sửa đổi **chưa được xác nhận lưu** vẫn có thể mất nếu tiến trình bị kill, máy tắt đột ngột hoặc database lỗi quá hạn dừng. Chưa có hàng đợi offline bền vững ở trình duyệt. Thiết kế hiện tại yêu cầu **một tiến trình Yjs ghi mỗi tài liệu**; không chạy nhiều replica chung MongoDB trước khi bổ sung điều phối.

## Kiểm thử

Chạy tại thư mục gốc với database test riêng:

```powershell
$env:TEST_MONGODB_URI="mongodb://localhost:27017/collab_test"
npm test --prefix backend
npm test --prefix frontend
```

Test tự động kiểm tra gom lô, lỗi database và retry, snapshot định kỳ, lỗi cập nhật JSON, sửa trong lúc snapshot, xóa/định dạng, xác nhận giả qua Awareness và undo/redo. Test tích hợp khởi chạy tiến trình WebSocket thật: kill sau xác nhận rồi mở lại, và dừng mềm khi còn lần sửa cuối.

Kiểm tra thủ công bằng hai tài khoản cùng mở một tài liệu:

1. Gõ rồi xóa chữ; trạng thái chuyển sang chờ lưu trước khi trở lại “Đã lưu”.
2. Sau “Đã lưu”, chạy `docker compose restart backend`, mở lại tài liệu và đối chiếu nội dung/định dạng.
3. Trong môi trường phát triển, tạm dừng MongoDB, sửa nội dung, rồi bật lại MongoDB. Giữ trang và server mở; xác nhận dữ liệu tự lưu lại dù không gõ thêm. Trong lúc lỗi không được hiện “Đã lưu”.

Xem thêm [kết nối lại và làm mới ticket](./realtime-reconnection.md), [kiểm tra và thu hồi quyền trên socket đang mở](./realtime-permissions.md).

Server mặc định hiện là [server chung](./unified-server.md); các quy tắc lưu/khôi phục ở đây áp dụng cả khi API/chat/Yjs dùng cùng tiến trình.
