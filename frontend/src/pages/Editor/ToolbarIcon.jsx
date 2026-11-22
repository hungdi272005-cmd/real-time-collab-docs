const icons = {
  'Hoàn tác': <path d="M9 14 4 9l5-5M4 9h9a7 7 0 0 1 0 14h-2" />,
  'Làm lại': <path d="m15 14 5-5-5-5m5 5h-9a7 7 0 0 0 0 14h2" />,
  'In đậm': <path d="M7 4h6a4 4 0 0 1 0 8H7zm0 8h7a4 4 0 0 1 0 8H7z" />,
  'In nghiêng': <path d="M10 4h10M4 20h10M15 4 9 20" />,
  'Gạch chân': <path d="M7 4v7a5 5 0 0 0 10 0V4M5 20h14" />,
  'Gạch ngang': <path d="M4 12h16M8 7c.7-2 7-2 8 0M8 17c1 2 7 2 8 0" />,
  'Chỉ số dưới': <path d="M5 6h6M5 18l6-12M14 18h5l-2.5-3-2.5 3" />,
  'Chỉ số trên': <path d="M5 18l6-12M5 6h6M15 9h4l-2-3-2 3" />,
  'Giảm thụt lề': <path d="M20 6H8M20 12H8M20 18H8M4 12l4-4v8z" />,
  'Tăng thụt lề': <path d="M4 6h12M4 12h12M4 18h12M20 12l-4-4v8z" />,
  'Ngắt trang': <path d="M5 4h14v5H5zM5 15h14v5H5zM9 12h6M12 9v6" />,
  'Bỏ định dạng': (
    <>
      <path d="m5 19 7-14 7 14M7 15h10" />
      <path d="m4 4 16 16" />
    </>
  ),
  'Danh sách dấu đầu dòng': (
    <>
      <circle cx="4" cy="6" r="1" />
      <circle cx="4" cy="12" r="1" />
      <circle cx="4" cy="18" r="1" />
      <path d="M9 6h11M9 12h11M9 18h11" />
    </>
  ),
  'Danh sách đánh số': (
    <>
      <path d="M3 5h2v3M3 8h2M3 11h2l-2 2h2M4 17l1-1v4M9 6h11M9 12h11M9 18h11" />
    </>
  ),
  'Liên kết': (
    <path d="M10 13a5 5 0 0 0 7.1 0l2-2a5 5 0 0 0-7.1-7.1l-1.1 1.1m3.1 6a5 5 0 0 0-7.1 0l-2 2a5 5 0 0 0 7.1 7.1l1.1-1.1" />
  ),
  'Chèn bảng': <path d="M3 5h18v14H3zM3 10h18M3 15h18M9 5v14M15 5v14" />,
  'Chèn ảnh': (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <circle cx="8.5" cy="9" r="1.5" />
      <path d="m21 15-5-5L5 20" />
    </>
  ),
  'Xóa ảnh': <path d="M5 5l14 14M19 5 5 19" />,
  'Tìm kiếm': (
    <>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m16 16 4 4" />
    </>
  ),
  'Căn trái': <path d="M4 6h16M4 10h10M4 14h16M4 18h10" />,
  'Căn giữa': <path d="M4 6h16M7 10h10M4 14h16M7 18h10" />,
  'Căn phải': <path d="M4 6h16M10 10h10M4 14h16M10 18h10" />,
  'Căn đều': <path d="M4 6h16M4 10h16M4 14h16M4 18h16" />,
};

export default function ToolbarIcon({ label }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {icons[label]}
    </svg>
  );
}
