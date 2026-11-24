# Quản lý mật khẩu

## API

- `POST /api/auth/change-password` (Bearer): `{ currentPassword, newPassword }`.
- `POST /api/auth/forgot-password`: `{ email }`. Với email hợp lệ, trả 200 cùng thông báo dù không có tài khoản, tài khoản không có mật khẩu, đang cooldown hay dịch vụ gửi email thất bại.
- `POST /api/auth/reset-password`: `{ token, newPassword }`. Không tự đăng nhập.
- Xem schema và mã lỗi tại `/api-docs`.

Mật khẩu giữ chính sách đăng ký: 8 ký tự trở lên, chữ hoa/thường, số, ký tự `@$!%*?&`; tối đa 72 byte để không bị bcrypt cắt ngầm. Backend là nơi thực thi quy tắc.

## Token và email

Token sinh bằng 32 byte ngẫu nhiên; chỉ hash SHA-256 được lưu trên User. Hiệu lực 30 phút, một lần dùng. Mỗi tài khoản nhận tối đa một yêu cầu/phút; từng endpoint còn có giới hạn 5 yêu cầu/IP/15 phút (memory store, riêng từng tiến trình). Sau cooldown, yêu cầu mới thay thế token cũ. Đổi mật khẩu cũng xóa token đang chờ. Đặt lại dùng một thao tác cập nhật nguyên tử để hai yêu cầu đồng thời không thể cùng thành công.

Liên kết `/reset-password#token=...` chứa token trong fragment, không đưa vào HTTP access log hoặc Referer. FE đọc vào bộ nhớ và xóa fragment khỏi thanh địa chỉ; tải lại trang sau đó cần mở lại email. URL chỉ dựng từ `PASSWORD_RESET_ORIGIN`, không dùng request Host. Không trả token qua API, không ghi token/mật khẩu/nội dung email vào log. Lỗi gửi email chỉ log thông báo cấu hình cố định và hủy token tương ứng. Các trường reset mặc định không được chọn khi đọc model.

Cấu hình trong `backend/.env`:

- `PASSWORD_RESET_ORIGIN`: origin frontend tin cậy (bắt buộc HTTPS trong production).
- **HTTPS API (Render Free / Production):** Cấu hình `RESEND_API_KEY` hoặc `BREVO_API_KEY` và `EMAIL_FROM` là địa chỉ người gửi đã được nhà cung cấp xác minh. Resend cần domain gửi đã xác minh để gửi cho người dùng; địa chỉ `onboarding@resend.dev` chỉ dùng thử. Brevo cần người gửi đã xác minh. Nếu cả hai API key được đặt, Resend được ưu tiên. Render Free chặn các cổng SMTP 25, 465, 587; API HTTPS dùng cổng 443. Với Blueprint đã tạo trước đó, thêm API key và `EMAIL_FROM` thủ công ở mục Environment của Render rồi deploy lại. Không ghi khóa vào `render.yaml` hay frontend. Gửi thử một email đặt lại tới tài khoản kiểm thử trước khi mở chức năng cho người dùng.
- **SMTP (Localhost / Sandbox / Server hỗ trợ SMTP):** `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_FROM`, `SMTP_USER`, `SMTP_PASS`. Production dùng SMTP yêu cầu SMTP TLS. Hướng dẫn SMTP: https://nodemailer.com/smtp . Không dùng URL hoặc mật khẩu SMTP/API trong frontend.

## Thử email trên máy

```powershell
docker compose -f docker-compose.yml -f docker-compose.mail.yml up -d --build backend mailpit
```

- Mở FE, chọn Quên mật khẩu và nhập email đã đăng ký.
- Xem hộp thư thử tại http://localhost:8025, mở liên kết rồi đặt mật khẩu mới.
- Mailpit giữ email cục bộ, không chuyển đến hộp thư thật. Không dùng file override này trong production.
- Với Node chạy trực tiếp, dùng SMTP sandbox của bạn và cấu hình `.env`; backend không giả vờ gửi email bằng cách trả token cho client.

## Thu hồi phiên

JWT đăng nhập và vé Yjs mang `sessionVersion`. Đổi/đặt lại mật khẩu tăng version trong cùng cập nhật với passwordHash. JWT cũ không có version chỉ được xem là 0, nên vẫn bị thu hồi khi tài khoản tăng lên 1. Không cần migration các tài khoản cũ.

API kiểm tra version/tài khoản mỗi request. Yjs kiểm tra khi handshake, trước xử lý thông điệp và theo chu kỳ khoảng 2 giây, đóng 4003 `session-revoked`; giữ cơ chế lưu bản nháp hiện tại. Chat kiểm tra khi kết nối, trước handler, trước phát tin và khoảng 5 giây khi idle; phát `auth:revoked` rồi ngắt kết nối. Thu hồi idle có độ trễ theo chu kỳ, không phải đồng thời tuyệt đối tại thời điểm cập nhật database. Request đã được xử lý trước lúc thay đổi version không thể hoàn tác.

FE xóa phiên hiện tại sau đổi thành công; các tab cùng origin đồng bộ qua storage event. Các API bị 401 và sự kiện chat auth:revoked yêu cầu đăng nhập lại. Editor báo phiên bị thu hồi, không tự reconnect với vé cũ.

## Kiểm thử thủ công

1. Đăng nhập cùng tài khoản ở hai trình duyệt; mở tài liệu và chat.
2. Đổi mật khẩu ở trình duyệt thứ nhất; xác nhận phải đăng nhập lại, trình duyệt thứ hai bị chặn API/chat/Yjs.
3. Thử mật khẩu cũ sai, mật khẩu yếu, xác nhận không khớp và mật khẩu mới giống cũ.
4. Quên mật khẩu cho email có/không có tài khoản: cùng response, không có token trong response.
5. Mở link, đặt lại; thử dùng lại link: bị từ chối. Thử token hết hạn, token sai và hai request đồng thời.
6. Tắt SMTP: response không lộ tài khoản, token không còn dùng được; xem log cố định, sửa cấu hình và thử lại sau cooldown.

Phiên chỉ Google chưa được triển khai trong nhánh này. Model cho phép thiếu passwordHash; login mật khẩu/đổi bằng mật khẩu cũ từ chối tài khoản đó, quên mật khẩu không gửi email. Luồng đặt mật khẩu lần đầu cần xác minh riêng khi bổ sung Google.
