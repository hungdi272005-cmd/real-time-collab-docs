# Kiểm tra giao diện quản lý workspace

Chuẩn bị một workspace và các tài khoản owner, editor, viewer; một tài khoản đã đăng ký nhưng chưa tham gia workspace. Mở workspace từ dashboard. Form mời dùng `userId` của tài khoản, không dùng email.

## Thành viên

| Trường hợp         | Thao tác                                          | Kết quả mong đợi                                                               |
| ------------------ | ------------------------------------------------- | ------------------------------------------------------------------------------ |
| Danh sách          | Mở tab Thành viên bằng mỗi role                   | Hiện tên, email, ID, vai trò và số thành viên; không hiện thành viên đã bị xóa |
| Mời thành công     | Owner hoặc editor nhập ID tài khoản chưa tham gia | Thành viên xuất hiện ngay với role viewer; có thông báo thành công             |
| ID không hợp lệ    | Nhập `abc`                                        | Hiện lỗi trong form, không gửi API                                             |
| User không tồn tại | Nhập ID 24 ký tự hợp lệ nhưng không có trong DB   | Hiện thông báo lỗi từ BE, giữ form để sửa                                      |
| Mời trùng          | Nhập ID thành viên hiện tại                       | Hiện lỗi từ BE; danh sách không bị nhân đôi                                    |
| Viewer             | Đăng nhập viewer, mở Thành viên                   | Chỉ xem; không có nút mời, đổi vai trò hoặc xóa                                |
| Editor             | Đăng nhập editor, mở Thành viên                   | Có nút mời; không có nút đổi vai trò hoặc xóa                                  |
| Đổi role           | Owner đổi viewer sang editor và ngược lại         | Xác nhận trong hộp thoại; danh sách cập nhật sau khi API thành công            |
| Bảo vệ owner       | Owner xem dòng của owner                          | Không có nút đổi vai trò hoặc xóa                                              |
| Hủy thao tác       | Mở hộp thoại xóa rồi bấm Hủy hoặc Escape          | Không gửi yêu cầu xóa, thành viên vẫn còn                                      |
| Xóa thành viên     | Owner xác nhận xóa editor/viewer                  | Thành viên biến mất khỏi danh sách và số lượng giảm                            |
| Mời lại            | Mời ID thành viên vừa bị xóa                      | Thành viên trở lại với role viewer                                             |

Phân quyền mời khớp BE hiện tại: `owner/editor`. Chỉ `owner` được đổi role và xóa thành viên. Mời thành công thêm người vào workspace ngay, không có bước chấp nhận qua email.

## Tài liệu

Chạy các trường hợp ở cả tab Tài liệu trong workspace và menu Tài liệu trên dashboard.

| Trường hợp                     | Kết quả mong đợi                                                                       |
| ------------------------------ | -------------------------------------------------------------------------------------- |
| Owner/editor đổi tên           | Hiện tên hiện tại trong form; tên mới cập nhật ngay sau khi lưu và vẫn đúng sau reload |
| Tên rỗng hoặc chỉ khoảng trắng | Nút lưu bị vô hiệu hóa                                                                 |
| Hủy xóa                        | Tài liệu còn nguyên, không gửi DELETE                                                  |
| Xác nhận xóa                   | Tài liệu biến mất; reload không hiện lại; DB vẫn giữ bản ghi xóa mềm                   |
| Viewer                         | Không thấy nút đổi tên/xóa                                                             |
| BE trả lỗi                     | Hiện lỗi trong hộp thoại, không giả báo thành công hoặc xóa khỏi danh sách             |

## Hoạt động và khả năng sử dụng

- Tab Hoạt động trong workspace và menu Hoạt động trên dashboard gọi API; menu dashboard có bộ chọn workspace.
- Sau khi mời, đổi role, xóa thành viên, đổi tên/xóa tài liệu: mở Hoạt động hoặc bấm Làm mới để thấy bản ghi mới.
- Hiện tối đa 50 hoạt động gần nhất, người thực hiện, hành động, ID đối tượng (nếu có) và thời gian. API hiện chưa trả tên đối tượng hay chi tiết role cũ/mới.
- Khi mất kết nối: danh sách hiển thị lỗi riêng; thành viên có nút Thử lại, hoạt động có nút Làm mới.
- Hộp thoại giữ focus bên trong, đóng bằng Escape khi không đang gửi; các nút gửi/Hủy bị khóa trong lúc chờ phản hồi.
- Kiểm tra màn hình hẹp: hàng thành viên và nút thao tác xuống dòng, các tab có thể cuộn ngang.

## Viewer xem tài liệu realtime

- Đăng nhập owner/editor ở trình duyệt thường, viewer ở trình duyệt khác hoặc cửa sổ ẩn danh; hai tài khoản phải là thành viên cùng workspace.
- Mở cùng tài liệu từ workspace và từ menu Tài liệu trên dashboard: đều dẫn đến `/workspaces/:workspaceId/documents/:documentId/editor`.
- Viewer thấy nội dung và thông báo chỉ xem; không thấy toolbar chỉnh sửa. Thử gõ, paste hoặc xóa: nội dung không thay đổi.
- Owner/editor gõ hoặc định dạng: viewer nhận thay đổi mà không cần reload.
- Viewer không có quyền tạo, đổi tên hoặc xóa tài liệu; gọi API trực tiếp cũng bị từ chối.
- Khi đổi role trong lúc đang mở editor, đóng/mở lại tài liệu để kết nối áp dụng quyền mới. Tự thu hồi quyền của kết nối đã mở chưa được triển khai.
- Bản nháp localStorage của editor cũ được giữ nguyên, không tự ghi đè nội dung realtime.

## Editor SyncDoc và thanh công cụ

- Mở tài liệu từ dashboard hoặc workspace: đều có sidebar nền tối, tên tài liệu/workspace, nút quay lại và vùng giấy trắng.
- Owner/editor: thử Hoàn tác/Làm lại, tiêu đề 1–3, trích dẫn, đậm/nghiêng/gạch chân, bỏ định dạng, hai kiểu danh sách, liên kết và căn trái/giữa/phải/đều. Nút định dạng đang áp dụng có trạng thái được chọn.
- Chọn chữ rồi chèn liên kết. Đường dẫn không có giao thức được thêm `https://`; từ chối `javascript:`/`data:`. Khi chỉnh sửa, Ctrl + nhấp để mở; viewer nhấp trực tiếp.
- Hai tài khoản mở cùng tài liệu: định dạng và nội dung phải giống nhau. Đóng cả hai trang, mở lại: không mất gạch chân, liên kết hoặc căn lề.
- Viewer không có toolbar và không được gõ/paste/xóa. Vẫn đọc, bôi chọn, sao chép và mở liên kết được.
- Khi chưa đồng bộ xong hoặc mất kết nối, khóa chỉnh sửa. Chỉ báo “Đã kết nối trực tiếp” mô tả kết nối đồng bộ, không xác nhận dữ liệu đã ghi vào MongoDB.
- Nút Tất cả tài liệu quay về đúng menu Tài liệu và workspace đã mở. Sidebar điều hướng đúng các mục.
- Kiểm tra màn hình nhỏ: sidebar ẩn theo bố cục cũ; toolbar xuống dòng và trang không tràn ngang.
- Mở hộp chèn liên kết cho một đoạn chữ; ở cửa sổ khác chèn chữ phía trước đoạn đó, rồi lưu liên kết. Liên kết vẫn phải gắn vào đoạn đã chọn ban đầu, không gắn nhầm vào phần mới chèn.
- Sau khi Hoàn tác, nút Làm lại phải bật ngay. Khi mất kết nối trong lúc hộp liên kết mở, không cho lưu hoặc bỏ liên kết đến khi được phép chỉnh sửa trở lại.

## Kiểm tra tự động frontend

```powershell
npm --prefix frontend test
npm run check
npm --prefix frontend run build
```

Test FE không cần cài thư viện test thêm. Các test kiểm tra đường dẫn an toàn, đếm từ và việc di chuyển con trỏ không quét lại toàn bộ nội dung. CI chạy test FE trước bước build.
