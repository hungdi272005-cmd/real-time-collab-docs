# Kiểm thử tải realtime

## Chạy tại máy phát triển

MongoDB phải đang chạy. Từ thư mục gốc repository:

```powershell
npm run test:load --prefix backend -- --clients 10
npm run test:load --prefix backend -- --clients 50
npm run test:load --prefix backend -- --clients 100 --duration 30
```

Lệnh tự tạo dữ liệu trong **`collab_load_test`** trên localhost, mở tiến trình API/chat/Yjs chung riêng cho test bằng cổng trống, và xóa các bản ghi do lượt chạy tạo sau khi hoàn tất. Không dùng backend đang phục vụ ứng dụng. Không xóa database hoặc dữ liệu của các lượt khác.

Có thể đặt `LOAD_MONGODB_URI`, ví dụ `mongodb://localhost:27017/collab_load_test`. Script từ chối URI trỏ vào database ứng dụng, `collab_test`, hoặc máy từ xa. Không chạy bài đo tải cùng lúc với bài đo khác vì sẽ làm sai kết quả.

## Tham số

| Tham số           | Mặc định                                           | Ý nghĩa                                                                      |
| ----------------- | -------------------------------------------------- | ---------------------------------------------------------------------------- |
| `--clients`       | 10                                                 | Tổng số kết nối, gồm editor và viewer                                        |
| `--writers`       | 70% clients, làm tròn lên                          | Số editor sinh thay đổi                                                      |
| `--documents`     | 1                                                  | Số tài liệu; phân phối client theo vòng, mỗi tài liệu cần ít nhất một writer |
| `--duration`      | 10                                                 | Số giây sinh thay đổi sau khi tất cả client đồng bộ ban đầu                  |
| `--interval`      | 500                                                | Khoảng cách giữa các lần sửa của mỗi editor, tính bằng ms                    |
| `--initial-chars` | 20000                                              | Số ký tự nền trong mỗi tài liệu                                              |
| `--ramp-ms`       | 100                                                | Khoảng cách giữa các lần tạo client; `0` mô phỏng cùng vào một lúc           |
| `--timeout`       | 30000                                              | Hạn chờ đồng bộ/lưu và các bước kiểm chứng, ms                               |
| `--max-sync-ms`   | 2000                                               | Ngưỡng p95 đồng bộ đến tất cả client cùng phòng                              |
| `--max-save-ms`   | 3000                                               | Ngưỡng p95 xác nhận lưu từ MongoDB                                           |
| `--output`        | tự tạo trong `backend/test-results/realtime-load/` | Đường dẫn báo cáo JSON                                                       |

Ví dụ phân tải sang nhiều tài liệu:

```powershell
npm run test:load --prefix backend -- --clients 50 --writers 35 --documents 5 --duration 60
```

## Đo và kiểm chứng gì?

- Thời gian đồng bộ ban đầu p50/p95/max.
- Với mỗi lần sửa, đo thời gian đến khi **tất cả** người trong cùng tài liệu nhận marker. Các editor cùng sinh một đợt thay đổi mỗi interval để tạo tải dạng burst.
- Thời gian từ lúc sửa đến checkpoint server xác nhận chứa thay đổi đó; không dùng trạng thái connected làm bằng chứng lưu.
- Kiểm tra nội dung mọi client bằng nhau; marker của từng thao tác có đúng một lần, đủ thứ tự của từng editor.
- Sau khi tất cả thao tác được xác nhận lưu, kill tiến trình Yjs, khởi động lại và đọc từ Y.Doc mới. So sánh với nội dung trước khi kill.
- Mẫu CPU, RSS/heap và event-loop delay của tiến trình Yjs mỗi 500 ms. CPU `100%` tương đương một lõi, không phải toàn bộ máy. Giá trị `eventLoopP95Ms` trong báo cáo là thống kê của các mẫu p95 theo từng cửa sổ 500 ms.

Exit code `0` khi toàn bộ kiểm chứng qua, không có lỗi kết nối/lưu và hai ngưỡng p95 đạt. Exit code `1` khi có lỗi hoặc vượt ngưỡng; báo cáo vẫn giữ số thao tác đã hoàn tất để phân tích. Artifact JSON đã được gitignore. Lượt chạy nhẹ kiểm tra cấu hình/phân vị nằm trong `npm test`; bài tải thật chỉ chạy khi gọi `test:load` hoặc workflow thủ công.

Workflow `.github/workflows/realtime-load.yml` dùng `workflow_dispatch`, cho chọn 10/50/100 kết nối và 10/30/60 giây, lưu JSON dưới dạng artifact kể cả khi FAIL. Workflow đã được bổ sung vào mã nguồn; các số đo bên dưới được chạy local, chưa phải kết quả GitHub Actions.

## Cách đọc kết quả

Đây là bài đo **giao thức Yjs/WebSocket + phân quyền MongoDB + persistence**, không phải bài đo render Tiptap trong 100 tab trình duyệt. Ticket được ký trực tiếp trong harness bằng secret ngẫu nhiên; chưa đo tải REST login/cấp ticket. Các writer sửa các đoạn riêng trong cùng tài liệu; không mô phỏng gõ/xóa/định dạng đồng thời trên cùng một từ.

Client giả lập và server Yjs cùng chạy trên máy đo, cùng chia CPU; MongoDB có thể chạy qua Docker. Một lượt 10 giây chỉ là smoke load, chưa chứng minh hoạt động bền nhiều giờ. Để xác định năng lực triển khai cần chạy dài, lặp lại, thử tài liệu lớn và mạng thực, đo MongoDB và render trình duyệt trên cấu hình triển khai thật.

Xem [kết quả local đã đo](./realtime-load-results.md). Không lấy một lượt PASS làm cam kết số người dùng tối đa.
