# Kết quả kiểm thử tải local

Đo ngày 07/11/2026 trên Windows x64, Node 22.23.1, AMD Ryzen 7 8845H (16 CPU logic), RAM máy 27,8 GiB; MongoDB 9.0.4. Client giả lập và tiến trình Yjs chạy chung máy. Các số dưới đây là một lượt mỗi cấu hình, không phải giới hạn công suất production.

Điều kiện chung: một tài liệu có sẵn 20.000 ký tự, 70% editor và 30% viewer; mỗi editor thêm một marker mỗi 500 ms; tạo kết nối cách nhau 100 ms. Ngưỡng tạm dùng: p95 đồng bộ ≤ 2.000 ms, p95 lưu ≤ 3.000 ms.

| Kết nối | Editor | Thời gian sinh tải | Thao tác | Đồng bộ p95 (ms) | Lưu p95 (ms) | Yjs RSS đỉnh (MiB) | Kết quả     |
| ------- | ------ | ------------------ | -------- | ---------------- | ------------ | ------------------ | ----------- |
| 10      | 7      | 10 giây            | 140      | 21,02            | 127,39       | 100                | PASS        |
| 50      | 35     | 10 giây            | 700      | 135,62           | 230,48       | 114                | PASS        |
| 50      | 35     | 30 giây            | 2.100    | 112,45           | 152,33       | 129                | PASS        |
| 100     | 70     | 10 giây            | 1.400    | 1.560,94         | 2.016,93     | 157                | PASS        |
| 100     | 70     | 30 giây            | 3.920    | 4.020,88         | 4.709,92     | 221                | FAIL độ trễ |

Các lượt đều nhận đủ marker, không nhân đôi nội dung và khôi phục đúng sau khi kill rồi khởi động lại Yjs. Lượt 100 kết nối trong 30 giây vượt cả hai ngưỡng độ trễ dù không mất dữ liệu, nên trả exit code 1. Tốc độ sinh tải thực tế của lượt này khoảng 130,6 thao tác/giây so với mục tiêu 140; load generator cũng chạy chung máy và có thể bị trễ lịch sinh tải. Không thể kết luận nguyên nhân hoàn toàn do Yjs hoặc MongoDB từ phép đo này.

Mức 50 kết nối trong 30 giây đạt các ngưỡng đã đặt; mức 100 kết nối trong 30 giây chưa đạt. Cần profile riêng client giả lập, server, database và chạy từ máy sinh tải khác trước khi tối ưu hoặc cam kết sức chứa. Chênh lệch giữa hai lượt 50 kết nối cũng cho thấy cần lặp lại phép đo thay vì coi một số đo là hằng số.

Báo cáo gốc (artifact local, không commit):

- `1794034791165-10-clients.json`
- `1794034812905-50-clients.json`
- `1794035053139-50-clients.json` (30 giây)
- `1794034855896-100-clients.json`
- `1794034928062-100-clients.json` (30 giây, FAIL độ trễ)

Các artifact nằm trong `backend/test-results/realtime-load/`. Xem [hướng dẫn và giới hạn phép đo](./realtime-load.md) để chạy lại hoặc thay cấu hình.
