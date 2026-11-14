export const createAppError = (message, statusCode) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

// Chi tiết lỗi nội bộ (tên collection, truy vấn, đường dẫn...) chỉ ghi vào log
// server, không trả cho client.
export const sendServerError = (res, error) => {
  console.error('Unhandled API error:', error);
  return res.status(500).json({ message: 'Lỗi server' });
};

export const sendControllerError = (res, error) => {
  const statusCode = error.statusCode || (error.code === 11000 ? 409 : 500);

  if (statusCode === 500) return sendServerError(res, error);

  return res.status(statusCode).json({ message: error.message });
};

// Phải đăng ký sau mọi route. Thay trang lỗi mặc định của Express, vốn trả
// stack trace khi NODE_ENV khác production.
export const handleAppError = (error, _req, res, _next) => {
  if (error.type === 'entity.parse.failed') {
    return res.status(400).json({ message: 'Dữ liệu JSON không hợp lệ' });
  }
  if (error.type === 'entity.too.large') {
    return res.status(413).json({ message: 'Dữ liệu gửi lên quá lớn' });
  }
  return sendServerError(res, error);
};
