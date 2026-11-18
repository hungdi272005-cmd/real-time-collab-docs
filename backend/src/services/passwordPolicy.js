export const passwordError = (password) => {
  if (
    typeof password !== 'string' ||
    Buffer.byteLength(password, 'utf8') > 72 ||
    !/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,}$/.test(
      password
    )
  ) {
    return 'Mật khẩu phải có ít nhất 8 ký tự, tối đa 72 byte, gồm chữ hoa, chữ thường, số và ký tự đặc biệt (@$!%*?&).';
  }
  return null;
};
