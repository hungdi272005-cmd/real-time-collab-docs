# Bình luận gắn với đoạn nội dung

Mọi API dùng JWT, yêu cầu membership hoạt động, workspace và tài liệu chưa xóa. Mọi thành viên, kể cả viewer, được bình luận; quyền này không cấp quyền sửa nội dung tài liệu.

Base: `/api/workspaces/{workspaceId}/documents/{documentId}/comments`.

| Method | Hậu tố                           | Chức năng                                                                                       |
| ------ | -------------------------------- | ----------------------------------------------------------------------------------------------- |
| GET    | `/`                              | 50 thread mới nhất, trả `comments` và `nextCursor`; dùng `?before=nextCursor` để xem trang tiếp |
| POST   | `/`                              | Tạo thread, body `{ body, quote, anchor: { from, to } }`                                        |
| PATCH  | `/{commentId}`                   | Tác giả sửa `{ body }`; tác giả hoặc owner/editor cập nhật `{ isResolved: true/false }`         |
| DELETE | `/{commentId}`                   | Tác giả hoặc owner xóa mềm thread                                                               |
| POST   | `/{commentId}/replies`           | Trả lời với `{ body }`, chỉ khi thread chưa giải quyết                                          |
| DELETE | `/{commentId}/replies/{replyId}` | Tác giả trả lời hoặc owner xóa mềm trả lời                                                      |

`body` và `quote` từ 1 đến 2000 ký tự; mỗi thread tối đa 100 trả lời, gồm các trả lời đã xóa mềm. Author lấy từ JWT, không nhận từ client. API không trả passwordHash. Nội dung hiển thị như văn bản thuần, không render HTML từ bình luận.

Collection `comments` chứa thread và các trả lời nhúng. `anchor.from/to` là JSON của Yjs RelativePosition, được frontend tạo từ vùng chọn ProseMirror, lưu riêng với nội dung. Không thêm mark vào JSON Tiptap, vì vậy viewer có thể đặt bình luận mà không sửa tài liệu.

Mốc dịch theo thay đổi Yjs. Khi cả đoạn bị xóa hoặc mốc chưa đồng bộ, bình luận vẫn giữ `quote`, báo đoạn gốc không còn và không highlight sai chỗ. Trích đoạn là ảnh chụp văn bản tại lúc bình luận, không tự thay nội dung theo các lần sửa sau.

Trong editor, chọn đoạn văn bản → **Bình luận đoạn đã chọn** → nhập nội dung. Khu vực bình luận nằm ở cột bên phải, có vùng cuộn riêng và bám theo khi cuộn tài liệu; trên màn hình nhỏ chuyển xuống dưới. Có trả lời, sửa/xóa, giải quyết/mở lại và nút đến đoạn gốc. Bình luận trang hiện tại tự tải lại mỗi 5 giây khi tab đang hiển thị và realtime đã kết nối; đây là REST polling, chưa phải push tức thì. Hai người có thể thấy bình luận mới sau tối đa khoảng 5 giây cộng thời gian mạng.

## Testcase thủ công

1. Owner tạo bình luận trên một đoạn; tài khoản viewer thấy quote và nhập trả lời, nhưng không gõ sửa nội dung được.
2. Editor chèn chữ trước đoạn đó; bấm quote phải vẫn chọn đúng đoạn. Reload rồi kiểm tra lại.
3. Xóa toàn bộ đoạn gốc: bình luận vẫn còn, hiển thị đoạn đã xóa và không chọn nhầm đoạn kế bên.
4. Viewer không được sửa/xóa bình luận của editor. Owner xóa được bình luận của người khác.
5. Giải quyết thread: ngừng trả lời; mở lại thì trả lời được.
6. Xóa mềm tài liệu hoặc workspace: toàn bộ API bình luận tương ứng bị chặn, kết nối editor đóng.
7. Tạo hơn 50 thread và dùng phân trang. Kiểm tra tài khoản ngoài workspace không đọc được bình luận bằng ID đoán được.
