// Khóa sắp xếp dạng phân số (base62). Các khóa so sánh theo byte nên trùng với
// thứ tự chuỗi mặc định của MongoDB. Khóa không bao giờ kết thúc bằng '0', nhờ
// vậy luôn tìm được một khóa nằm giữa hai khóa bất kỳ.
export const DIGITS =
  '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

const KEY_PATTERN = /^[0-9A-Za-z]*[1-9A-Za-z]$/;
export const isValidOrderKey = (key) =>
  typeof key === 'string' && key.length <= 128 && KEY_PATTERN.test(key);

const midpoint = (a, b) => {
  if (b !== null) {
    let n = 0;
    while ((a[n] || '0') === b[n]) n += 1;
    if (n > 0) return b.slice(0, n) + midpoint(a.slice(n), b.slice(n));
  }
  const digitA = a ? DIGITS.indexOf(a[0]) : 0;
  const digitB = b !== null ? DIGITS.indexOf(b[0]) : DIGITS.length;
  if (digitB - digitA > 1) return DIGITS[Math.round((digitA + digitB) / 2)];
  if (b !== null && b.length > 1) return b.slice(0, 1);
  return DIGITS[digitA] + midpoint(a.slice(1), null);
};

// Trả về khóa k với before < k < after. null nghĩa là không có cận.
export const keyBetween = (before = null, after = null) => {
  if (before !== null && !isValidOrderKey(before))
    throw new Error(`Invalid order key: ${before}`);
  if (after !== null && !isValidOrderKey(after))
    throw new Error(`Invalid order key: ${after}`);
  if (before !== null && after !== null && before >= after)
    throw new Error('Order keys must be increasing');
  return midpoint(before ?? '', after);
};
