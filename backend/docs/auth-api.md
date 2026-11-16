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

### Lỗi

- `400`: Sai email hoặc mật khẩu.
- `429`: Quá 10 lần đăng nhập sai từ một IP trong 15 phút.
