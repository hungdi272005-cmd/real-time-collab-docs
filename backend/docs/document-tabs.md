# Tab trong tài liệu

Một tài liệu có một hoặc nhiều tab. Mỗi tab có nội dung riêng, phòng Yjs riêng và bình luận riêng. Tab không có quyền riêng: mọi thao tác kế thừa vai trò của người dùng trong workspace.

## Mô hình dữ liệu

| Collection        | Thay đổi                                                                                                           |
| ----------------- | ------------------------------------------------------------------------------------------------------------------ |
| `documenttabs`    | Mới. `documentId`, `workspaceId`, `title` (≤ 100 ký tự), `order`, `content`, `isDeleted`, `deletedAt`, `deletedBy` |
| `documents`       | Thêm `tabCount`: số tab chưa xóa. `null` nghĩa là tài liệu cũ chưa khởi tạo tab                                    |
| `documentstates`  | Thêm `tabId` (unique). `documentId` không còn unique vì mỗi tab có một trạng thái Yjs                              |
| `documentupdates` | Thêm `tabId`                                                                                                       |
| `comments`        | Thêm `tabId`. Bình luận cũ chưa có `tabId` thuộc tab mặc định                                                      |
| `activities`      | Thêm `documentId` và `targetTitle` cho các hành động `CREATED_TAB`, `RENAMED_TAB`, `DELETED_TAB`                   |

**Tab mặc định dùng chính `_id` của tài liệu.** Nhờ vậy, khi chuyển tài liệu cũ sang tab, dữ liệu Yjs (`DocumentState`, `DocumentUpdate`) chỉ cần gắn `tabId = documentId`, không phải chép hay dựng lại. Mốc bình luận (`Y.RelativePosition`) vẫn trỏ đúng, vì nội dung không bị dựng lại từ `Document.content`.

`order` là khóa phân số (base62, so sánh theo byte). Khi chuyển một tab, server chỉ ghi lại khóa của tab đó, nên hai người sắp xếp cùng lúc không ghi đè thứ tự của nhau.

`content` của tab là bản JSON được ghi khi gộp snapshot, giống `Document.content` trước đây. Riêng tab mặc định thì vẫn ghi thêm vào `Document.content` để các chỗ đọc kiểu cũ còn dùng được. Nguồn dữ liệu gốc luôn là trạng thái Yjs.

## Migration

`migrateDocumentTabs()` (trong `src/migrations/documentTabs.js`) chạy tự động khi `runServer` khởi động, sau khi kết nối MongoDB và trước khi nhận kết nối. Có thể chạy lại nhiều lần mà không gây hại. Các bước:

1. Gắn `tabId = documentId` cho `DocumentState`, `DocumentUpdate` và `Comment` chưa có `tabId`.
2. `DocumentState.syncIndexes()`: bỏ index unique cũ trên `documentId` và tạo index unique theo `tabId`. Bước này phải chạy **sau** bước 1.
3. Tạo tab mặc định cho mọi tài liệu có `tabCount = null`.

Nếu migration chưa chạy, tab mặc định vẫn đọc được bản ghi Yjs chưa có `tabId` (truy vấn `$or`), và tài liệu cũ được tạo tab mặc định ngay lần đầu được mở. Tuy vậy, trong lúc index unique cũ còn tồn tại thì chưa tạo được trạng thái Yjs cho tab thứ hai.

## REST API

Base: `/api/workspaces/:workspaceId/documents/:documentId/tabs`. Mọi route đều yêu cầu đăng nhập và là thành viên workspace.

| Method   | Path           | Role                | Mô tả                                                                    |
| -------- | -------------- | ------------------- | ------------------------------------------------------------------------ |
| `GET`    | `/`            | owner/editor/viewer | Danh sách tab chưa xóa, theo thứ tự hiển thị                             |
| `GET`    | `/content`     | owner/editor/viewer | Tiêu đề tài liệu và nội dung mọi tab, dùng để xuất toàn bộ tài liệu      |
| `POST`   | `/`            | owner/editor        | `{ title? }` tạo tab ở cuối. Không có tên thì đặt `Tab N`. Tối đa 50 tab |
| `PATCH`  | `/:tabId`      | owner/editor        | `{ title }` đổi tên                                                      |
| `POST`   | `/:tabId/move` | owner/editor        | `{ afterTabId }` đặt ngay sau tab đó; `null` để đưa lên đầu              |
| `DELETE` | `/:tabId`      | owner/editor        | Xóa mềm. Trả `409` nếu là tab cuối cùng                                  |

Mỗi tab trả về có dạng `{ _id, documentId, title, order, isDefault, createdBy, createdAt, updatedAt }`. Ngoài ra, `GET /documents/:documentId` trả kèm `tabs`.

`GET /content` dựng nội dung từ snapshot cộng với log update đã lưu, không lấy bản JSON. Vì vậy nội dung chỉ chậm hơn bản đang sửa khoảng một nhịp batch (100 ms), thay vì tối đa 30 giây hoặc 100 update như bản JSON.

### Không bao giờ xóa hết tab

`deleteTab` giảm `tabCount` có điều kiện (`tabCount > 1`) **trước**, rồi mới đánh dấu tab đã xóa. Nếu bước đánh dấu thất bại thì cộng lại. `createTab` chỉ tăng `tabCount` **sau** khi tab đã được tạo. Nhờ thứ tự này, khi có lỗi giữa chừng, bộ đếm chỉ có thể thấp hơn thực tế, tức là chặn bớt thao tác xóa, chứ không bao giờ cho phép xóa tab cuối cùng. Hai người xóa hai tab cuối cùng cùng lúc thì chỉ một người thành công.

## Realtime

- Tên phòng: `document:<documentId>:tab:<tabId>`. Tên cũ `document:<documentId>` được quy về tab mặc định, cùng một Y.Doc trên server.
- `POST /documents/:documentId/yjs-ticket` nhận `{ tabId }` (bỏ trống thì mở tab đầu tiên) và trả thêm `tabId`, `room`. JWT có claim `tabId`; gateway từ chối nếu vé không khớp với tab của phòng. Vé cũ không có `tabId` chỉ mở được tab mặc định.
- `getRealtimeAccess` kiểm tra thêm: tab tồn tại, chưa xóa và thuộc đúng tài liệu. Nếu không, trả lý do `tab-deleted`, và guard đóng socket với mã `4004`, lý do `tab-deleted`.
- Persistence được khóa theo `tabId`: mỗi tab có một tiến trình ghi riêng, snapshot riêng và log update riêng.
- Khi danh sách tab thay đổi, REST phát sự kiện trong tiến trình (`realtimeEvents`). Gateway gửi message Yjs loại `5` (`{ version: 1, deletedTabId }`) tới mọi kết nối của tài liệu và đóng ngay các kết nối của tab vừa xóa. Nếu Yjs chạy ở tiến trình riêng (`yjsServer.js`), client vẫn tự làm mới danh sách tab mỗi 15 giây, và guard vẫn đóng kết nối của tab đã xóa trong khoảng 2 giây.

## Bình luận

`GET /comments?tabId=` và `POST /comments` với `{ tabId }`. Bỏ trống `tabId` nghĩa là tab mặc định, giữ tương thích với client cũ. Bình luận của tab đã xóa bị ẩn; sửa, xóa hoặc trả lời đều nhận `404`.

## Xuất tài liệu

Trên frontend, khi tài liệu có nhiều tab, người dùng chọn được **Tab hiện tại** hoặc **Tất cả N tab**:

- **Tab hiện tại**: giữ nguyên như trước. Tên file là `<Tài liệu> - <Tab>`.
- **Tất cả tab**: các tab theo đúng thứ tự, mỗi tab mở đầu bằng tiêu đề cấp 1 là tên tab. Markdown dùng `# Tên tab`, TXT dùng tên tab gạch chân bằng `=`. Trong PDF, mỗi tab bắt đầu ở trang mới. Tab đang mở lấy nội dung trực tiếp từ trình soạn thảo, các tab khác lấy từ `GET /tabs/content`.
