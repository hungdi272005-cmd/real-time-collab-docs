# Auth API

## Đăng ký

`POST /api/auth/register`

### Body

```json
{
  "name": "Nguyễn Văn A",
  "email": "nguyenvana@gmail.com",
  "password": "Password@123"
}
```

Mật khẩu phải có ít nhất 8 ký tự, gồm chữ hoa, chữ thường, số và ký tự đặc biệt.

### Response thành công: `201`

```json
{
  "message": "Đăng ký tài khoản thành công!"
}
```

### Lỗi

- `400`: Thiếu field, field không phải chuỗi, email sai định dạng, mật khẩu yếu hoặc email đã tồn tại.
- `429`: Quá 20 lần gọi đăng ký từ một IP trong 1 giờ.

## Đăng nhập

`POST /api/auth/login`

### Body

```json
{
  "email": "nguyenvana@gmail.com",
  "password": "Password@123"
}
```

### Response thành công: `200`

```json
{
  "message": "Đăng nhập thành công",
  "token": "<JWT_TOKEN>",
  "user": {
    "id": "<USER_ID>",
    "name": "Nguyễn Văn A",
    "email": "nguyenvana@gmail.com"
  }
}
```

Backend đồng thời đặt refresh token ngẫu nhiên vào cookie `HttpOnly`, `Secure`
trên production, `SameSite=None`, chỉ gửi tới `/api/auth`. Access token có hạn
15 phút; refresh cookie có hạn 30 ngày và được xoay sau mỗi lần làm mới. Trình
duyệt cần gửi cookie cùng request (`withCredentials`).

### Lỗi

- `400`: Sai email hoặc mật khẩu.
- `429`: Quá 10 lần đăng nhập sai từ một IP trong 15 phút.

## Đăng nhập hoặc đăng ký bằng Google

`POST /api/auth/google`

Frontend dùng Google Identity Services để nhận ID token. Backend xác minh chữ ký,
audience, thời hạn và trạng thái email đã xác minh bằng `GOOGLE_CLIENT_ID`; không
nhận email hay Google `sub` do client tự khai báo.

### Body

```json
{
  "credential": "<GOOGLE_ID_TOKEN>"
}
```

Tài khoản mới được tạo với `googleSub` và không có `passwordHash`. Tài khoản đã
liên kết được tìm theo `googleSub`; cả hai trường hợp đều nhận JWT SyncDoc và
thông tin người dùng giống đăng nhập mật khẩu.

Nếu email Google trùng tài khoản SyncDoc chưa liên kết, API trả `409` với mã
`GOOGLE_LINK_REQUIRED`. Hệ thống không tự gộp hai tài khoản. Người dùng đăng
nhập tài khoản SyncDoc hiện có bằng mật khẩu, rồi xác minh Google lần nữa để
liên kết.

## Làm mới phiên đăng nhập

`POST /api/auth/refresh` — không cần Bearer token; trình duyệt gửi refresh cookie
tự động. Cookie cũ bị thu hồi và cookie mới được cấp sau mỗi lần làm mới.

Response `200` chứa access token mới và thông tin người dùng. Nếu refresh token
hết hạn, đã dùng, hoặc phiên bị thu hồi, API trả `401` và xóa cookie.

## Đăng xuất

`POST /api/auth/logout` thu hồi refresh token của trình duyệt hiện tại và xóa
cookie. Đăng xuất không làm mất các phiên ở thiết bị khác. Đổi hoặc đặt lại mật
khẩu vẫn thu hồi tất cả phiên qua `sessionVersion`.

## Liên kết Google với tài khoản đang đăng nhập

`POST /api/auth/google/link` — yêu cầu `Authorization: Bearer <JWT_TOKEN>`.

```json
{
  "credential": "<GOOGLE_ID_TOKEN>"
}
```

Backend xác minh ID token rồi yêu cầu email Google đã xác minh khớp email tài
khoản SyncDoc đang đăng nhập. Mỗi `googleSub` chỉ thuộc một tài khoản; liên kết
với tài khoản khác trả `409`. Không cần và không được gửi Google client secret
hoặc client ID từ frontend trong body; client ID được cấu hình ở hai môi trường.

### Mã lỗi Google

- `400`: Thiếu credential.
- `401`: ID token sai/hết hạn hoặc chưa đăng nhập khi liên kết.
- `403`: Email Google không khớp email tài khoản SyncDoc.
- `409`: Email đã có tài khoản cần liên kết thủ công, hoặc Google đã thuộc tài khoản khác.
- `429`: Vượt giới hạn xác thực Google (10 yêu cầu mỗi IP trong 15 phút).
- `503`: Backend chưa cấu hình `GOOGLE_CLIENT_ID`.

### Cấu hình Google Cloud

Tạo OAuth Client ID loại **Web application** trong Google Cloud Console. Thêm
origin frontend vào **Authorized JavaScript origins**, ví dụ
`http://localhost:5173` và domain frontend khi deploy. Đặt cùng client ID vào
`GOOGLE_CLIENT_ID` ở backend và `VITE_GOOGLE_CLIENT_ID` ở frontend. Client ID
là định danh công khai; không đưa client secret vào frontend hoặc repository.

Các trang đăng nhập/đăng ký giữ URL nội bộ cần quay lại, ví dụ trang editor hoặc
đường dẫn lời mời. URL quay lại bên ngoài SyncDoc bị từ chối.
