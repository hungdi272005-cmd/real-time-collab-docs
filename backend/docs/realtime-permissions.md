# Quyền trên kết nối realtime đang mở

Ticket chỉ xác thực danh tính lúc mở WebSocket. Role trong ticket không quyết định quyền hiện tại; Yjs kiểm tra membership đang hoạt động và tài liệu chưa xóa trong MongoDB.

## Cơ chế

- Kiểm tra khi handshake, kiểm tra lại sau khi khôi phục phòng và trước khi gửi dữ liệu cho kết nối mới.
- Trước mỗi bản tin đi vào phòng, đọc lại membership và tài liệu. Bản tin chỉ được xử lý nếu quyền vẫn hợp lệ; các bản tin cùng socket được xử lý theo thứ tự.
- Các lần đọc quyền diễn ra cùng lúc được gộp thành một lô: một truy vấn `documents` và một truy vấn `workspacemembers` cho mỗi workspace, thay cho hai truy vấn mỗi bản tin. Lô mới chỉ bắt đầu sau khi lô đang chạy kết thúc, nên mỗi bản tin luôn được xác nhận bằng một lần đọc database bắt đầu **sau** khi bản tin đến. Đây không phải cache: không có kết quả nào được dùng lại cho bản tin đến sau.
- Kiểm tra định kỳ mỗi 2 giây để phát hiện thay đổi ngay cả khi người dùng không gõ. Độ trễ thông thường khoảng 2 giây cộng thời gian truy vấn; không phải thông báo tức thì bằng push từ Express.
- Khi MongoDB lỗi hoặc kiểm tra quá 3 giây: đóng kết nối, không áp dụng bản tin chưa xác minh. Giới hạn hàng đợi 64 bản tin/socket; vượt giới hạn thì yêu cầu kết nối lại.
- Khi server dừng bình thường: ngừng nhận bản tin mới, xử lý xong những bản tin đang chờ kiểm tra, rồi lưu tài liệu.

Express và Yjs mặc định dùng chung tiến trình, nhưng quyền vẫn được đọc từ database; cơ chế này không cần Redis hoặc MongoDB change streams, nên chạy được với MongoDB standalone hiện tại. Nhờ gộp lô, số truy vấn không còn tăng theo số bản tin mà bị giới hạn bởi số lượt đọc nối tiếp nhau; khi tải cao, một bản tin có thể phải chờ lô đang chạy xong rồi mới được kiểm tra. Vẫn cần đo tải trước khi chốt số người đồng thời.

## Khi quyền thay đổi

| Thay đổi                                        | Server                                                                   | Frontend                                                    |
| ----------------------------------------------- | ------------------------------------------------------------------------ | ----------------------------------------------------------- |
| Editor → viewer                                 | Đóng socket cũ, không áp dụng bản tin mới sau khi kiểm tra thấy role đổi | Xin ticket/quyền mới, giữ tài liệu đang mở ở chế độ chỉ xem |
| Viewer → editor                                 | Đóng socket cũ để kiểm tra lại quyền                                     | Tự nối lại, chỉ mở khóa soạn thảo sau đồng bộ               |
| Thành viên bị xóa mềm hoặc membership không còn | Đóng mọi socket của thành viên bị ảnh hưởng                              | Hiện mất quyền và ngừng tự thử lại                          |
| Tài liệu bị xóa mềm                             | Đóng các socket của tài liệu                                             | Hiện tài liệu đã xóa và ngừng tự thử lại                    |
| Database không kiểm tra được quyền              | Đóng với lỗi tạm thời                                                    | Kết nối lại có backoff và kiểm tra quyền lại                |

Close code `4003` với reason `role-changed` yêu cầu xác nhận quyền lại. `4003/access-revoked` và `4004/document-deleted` dừng retry. `1013` là lỗi tạm thời hoặc hàng đợi quá tải. Reason do server gửi, không lấy từ client.

Viewer tiếp tục nhận nội dung realtime, nhưng SyncStep2/Update từ viewer không được phép sửa trạng thái server. Thay đổi hợp lệ đã được xử lý trước lần kiểm tra phát hiện thu hồi quyền vẫn được lưu. Việc thu hồi không thể xóa nội dung người dùng đã đọc hoặc sao chép; nội dung đang mở còn trong RAM có thể vẫn hiển thị. Thay đổi chưa được server chấp nhận không được coi là đã lưu.

## Kiểm thử thủ công

1. Mở cùng tài liệu bằng owner và editor ở hai hồ sơ trình duyệt.
2. Owner đổi editor thành viewer trong danh sách thành viên. Tab người kia tự nối lại, mất thanh công cụ chỉnh sửa và vẫn nhận nội dung của owner.
3. Đổi viewer trở lại editor. Sau khi tự nối lại và đồng bộ, sửa được tài liệu.
4. Mở hai tab của thành viên, sau đó owner xóa thành viên khỏi workspace. Cả hai tab phải hiện mất quyền; không có vòng lặp xin ticket liên tục.
5. Owner xóa tài liệu khi người khác vẫn đang mở. Các tab tài liệu nhận thông báo đã xóa, không thể tiếp tục sửa.
6. Kiểm tra các thành viên và tài liệu khác không bị ngắt khi thay đổi không liên quan đến họ.

Test tự động gồm kiểm tra hàng đợi, timeout/lỗi database, giới hạn bản tin, đóng socket yên, xử lý khi shutdown, cập nhật UI state, và WebSocket server thật với MongoDB test riêng.
