# Hướng Dẫn Sử Dụng SocialGrid

Tài liệu hướng dẫn chi tiết cách cài đặt, vận hành quy trình **4 bước Quản lý Page & Đăng Nhóm Tự Động** và thiết lập bộ bảo vệ tài khoản **SafeGuard** trên **SocialGrid**.

---

## 1. Yêu cầu hệ thống & Khởi chạy

- **Node.js**: phiên bản **22.5 trở lên** (ứng dụng dùng sẵn `node:sqlite` tích hợp, không cần cài đặt MySQL/PostgreSQL).
- **Cài đặt & chạy lần đầu**:

```bash
npm install
npm run build
npm start
```

Sau khi khởi chạy thành công, mở trình duyệt tại: **http://127.0.0.1:4310**

*(Nếu muốn chạy chế độ phát triển có hot-reload: dùng `npm run dev` và truy cập **http://localhost:5173**).*

Dữ liệu được lưu trữ cục bộ tự động tại `data/socialgrid.db`. Ở lần chạy đầu tiên, hệ thống tự tạo sẵn bộ dữ liệu mẫu để bạn trải nghiệm ngay toàn bộ 4 bước.

---

## 2. Quy trình vận hành 4 bước

### Bước 1: Tạo danh mục & Quản lý tài khoản

1. Ở cột trái **Quản lý danh mục**:
   - Bấm nút **+ Thêm** để mở hộp thoại **Thêm danh mục** → nhập **Tên danh mục \*** (ví dụ: `TK 25.9`, `Khách hàng BĐS`) và ghi chú tùy chọn → bấm **Thêm**.
   - Dùng ô **Nhấn Enter để tìm kiếm** để lọc nhanh danh mục.
   - Bấm biểu tượng **⋮** ở từng danh mục để **Đổi tên** hoặc **Xóa danh mục** (có hộp thoại xác nhận trước khi xóa).
   - Tích chọn một hoặc nhiều danh mục (hoặc **Tất cả**) để lọc danh sách tài khoản bên phải.
2. Ở cột phải **Danh sách tài khoản quản trị**:
   - Bấm **Thêm tài khoản** để gắn tài khoản vào danh mục (hỗ trợ chế độ **Sandbox mô phỏng** hoặc **Meta Graph API** kèm Access Token).
   - Bấm **Kiểm tra Live/Die** để kiểm tra nhanh tình trạng hoạt động; thanh thống kê **Tổng số / Live / Die / Đã chọn** cập nhật tức thì.
   - Bấm **Tiếp tục Bước 2: Quét Page →** để chuyển bước.

### Bước 2: Quét danh sách Page & Theo dõi chỉ số

1. Ở khung trên cùng:
   - Chọn **Danh mục** cần quét (có nút `×` xóa bộ lọc nhanh) và nút lọc chỉ hiện tài khoản **Live**.
   - Tích chọn các tài khoản (hoặc để mặc định toàn bộ tài khoản Live) rồi bấm nút xanh **Bắt đầu** (khi đang chạy sẽ chuyển thành nút đỏ **Dừng lại**).
   - Danh sách Page sẽ tự động tải về bảng phía dưới theo thời gian thực.
2. Ở bảng **Danh sách Page**:
   - Theo dõi đầy đủ 8 chỉ số: `Tên page`, `ID page`, `Lượt like`, `Lượt theo dõi`, `Người mới theo dõi`, `Số lượt xem`, `Lượng tương tác với bài viết`, `Ngày tạo page`.
   - Bấm nút **Bắt đầu** ngay trên thanh bảng Page để làm mới chỉ số tương tác cho các Page đã chọn.
   - Chọn số dòng hiển thị (`20 / 50 / 100 / 1000`), tìm kiếm theo tên hoặc ID Page, và bấm **Xuất dữ liệu** để tải file `socialgrid-pages.csv` (chuẩn UTF-8 BOM, mở trực tiếp bằng Microsoft Excel không bị lỗi font tiếng Việt).

### Bước 3: Quét hội nhóm theo Page

1. Ở bảng trên (**Danh sách Page**):
   - Lọc theo danh mục hoặc tìm tên/ID Page.
   - Tích chọn các Page cần quét nhóm (ví dụ: Page 1 + Page 2), bấm **Bắt đầu**.
   - Cột **Quá trình** và **Kết quả** cập nhật trực tiếp theo từng Page (ví dụ: `100%` — `Đã quét 6 nhóm`). Có thể bấm trực tiếp vào ô **Ghi chú** để sửa ghi chú nhanh.
2. Ở bảng dưới (**Danh sách nhóm đã quét**):
   - Chuyển nhanh giữa **Tất cả nhóm** và **Nhóm của Page đang chọn**.
   - Tích chọn hoặc bỏ chọn từng nhóm ở cột **Đăng** (dùng cho chế độ *Đăng theo nhóm đã chọn* ở Bước 4), hoặc dùng **Chọn tất cả / Bỏ chọn**.
   - Bấm **Xuất dữ liệu** để tải danh sách nhóm (`socialgrid-groups.csv`).

### Bước 4: Cấu hình & Đăng bài vào Nhóm tự động

1. **Khối Cấu hình khi đăng bài**:
   - Chọn nguồn nhóm:
     - `Đăng theo nhóm đã tham gia`: dùng toàn bộ nhóm đã quét của Page.
     - `Đăng theo nhóm đã chọn (từ Bước 3)`: chỉ đăng vào các nhóm đã tích ở cột **Đăng**.
     - `Đăng theo danh sách ID nhóm`: nhập trực tiếp danh sách ID nhóm (mỗi dòng 1 ID).
   - Chọn kiểu phân bổ: `Đăng ngẫu nhiên nhóm đã tham gia` hoặc `Đăng theo cài đặt riêng`.
   - Thiết lập **Mỗi Page đăng tối đa từ `[N]` Nhóm** và **Mỗi nhóm đăng tổng số `[M]` Bài viết**.
   - Chọn mẫu nội dung từ **Kho nội dung** hoặc gõ nội dung nhanh (hỗ trợ Spintax) và bấm **Đổi biến thể** để xem trước.
2. **Khối Bảo vệ tài khoản (SafeGuard)** *(xem chi tiết tại mục 3)*.
3. **Bảng chọn Page & Thực thi**:
   - Tích chọn các Page muốn chạy, theo dõi cột **24h qua** (`đã đăng / trần 24h`), rồi bấm **Bắt đầu**.
   - Có thể bấm **Dừng lại** bất kỳ lúc nào — hệ thống ngắt ngay lập tức (kể cả khi đang trong thời gian chờ giãn cách dài).
   - Theo dõi từng lượt đăng trực tiếp ở bảng **Nhật ký đăng bài vào nhóm** bên dưới và bấm **Xuất báo cáo** để tải file `socialgrid-post-report.csv`.

---

## 3. Hướng dẫn cấu hình SafeGuard (Hạn chế khóa/hạn chế tài khoản)

| Thông số SafeGuard | Khuyến nghị chuẩn | Ý nghĩa bảo vệ |
|--------------------|-------------------|----------------|
| **Giãn cách ngẫu nhiên (giây)** | `30 – 60` giây | Tạo nhịp đăng tự nhiên theo đơn vị giây thật, tránh gửi dồn dập (burst spike). |
| **Nghỉ theo đợt (bài / giây)** | `5` bài / `180` giây | Tự động nghỉ giải lao 3 phút sau mỗi 5 bài đăng liên tiếp. |
| **Trần tối đa / Page / 24h** | `10` bài | Kiểm soát tổng sản lượng trong cửa sổ 24h trượt; khi chạm trần hệ thống tự bỏ qua (`skipped`) ngay lập tức. |
| **Chống trùng nội dung (giờ)** | `24` giờ | Băm SHA-256 nội dung đã chuẩn hóa; tự động xoay biến thể Spintax và bỏ qua nếu vẫn trùng để hạn chế Lỗi 368. |
| **Nghỉ cùng nhóm (giờ)** | `12` giờ | Tránh đăng lặp nhiều lần vào cùng một nhóm trong thời gian ngắn. Khi bật (`> 0`), ô *Mỗi nhóm đăng tổng số* tự khóa ở `1`. |
| **Ngắt khẩn cấp sau lỗi liên tiếp** | `3` lỗi | Tự dừng chiến dịch ngay khi gặp chuỗi lỗi hoặc mã cảnh báo từ Meta (`4`, `17`, `32`, `190`, `368`, `613`, HTTP `429`). |

- **Điểm an toàn (0–100)**: Hệ thống tự chấm điểm cấu hình trước khi bấm **Bắt đầu** và liệt kê cảnh báo cụ thể nếu giãn cách quá ngắn (`< 15s`), thiếu biến thể Spintax hoặc vượt trần 24h.
- Bấm nút **An toàn chuẩn** để áp dụng nhanh toàn bộ thông số khuyến nghị.
- Nút **Test nhanh** chỉ nên dùng khi thử nghiệm nội bộ ở chế độ **Sandbox**.

---

## 4. Lịch đăng bài lên Page (Meta Pages API), Nhập CSV & UTM Builder

Chọn mục **Lịch đăng Page** trên thanh điều hướng trái để lên lịch đăng bài trực tiếp lên chính Fanpage (hoạt động thật với **Meta Pages API** và có chế độ **Sandbox** để thử nghiệm).

1. **Lên lịch từng bài & UTM Builder**:
   - Bấm **Lên lịch bài mới** (hoặc bấm dấu `+` trên bất kỳ ngày nào trong **Lịch tháng**).
   - Chọn 1 hoặc nhiều Page đích, nhập nội dung (hoặc lấy từ Kho nội dung), tùy chọn URL ảnh (dùng endpoint `/{page-id}/photos`) và đường dẫn kèm **UTM Builder** (`utm_source`, `utm_medium`, `utm_campaign`, `utm_content` tự ghép thành URL hoàn chỉnh).
   - Chọn ngày giờ đăng bằng ô `datetime-local` (**bắt buộc từ +11 phút đến tối đa +30 ngày** theo quy định Meta Pages API), hoặc tích **Đăng ngay**.
   - Với tài khoản `graph_api`, Meta tự giữ lịch (`published=false` + `scheduled_publish_time`) nên tắt máy bài vẫn lên đúng giờ; server kiểm tra tự động mỗi 15 giây để đồng bộ trạng thái `Đã đăng`.
2. **Nhập bài hàng loạt từ CSV (tối đa 500 dòng)**:
   - Bấm **Tải CSV mẫu** để lấy file mẫu chuẩn UTF-8 BOM.
   - Hỗ trợ tự nhận dấu phẩy `,` hoặc chấm phẩy `;` (Excel tiếng Việt), ô có ngoặc kép & xuống dòng, và cả định dạng `DD/MM/YYYY HH:mm` lẫn `YYYY-MM-DD HH:mm` (giờ Việt Nam UTC+7).
   - SafeGuard tự kiểm tra trần đăng mỗi ngày lịch VN và chống trùng nội dung theo từng Page; các dòng lỗi sẽ được báo rõ số dòng mà không làm hỏng các dòng hợp lệ.

---

## 5. Báo cáo xu hướng chỉ số Page

Chọn mục **Báo cáo xu hướng** để theo dõi tăng trưởng **7 / 14 / 30 ngày** theo từng Page hoặc tổng toàn hệ thống:
- Biểu đồ xu hướng trực quan cho 4 chỉ số (`Lượt xem`, `Lượt theo dõi`, `Tương tác bài viết`, `Lượt like`) kèm tỷ lệ tăng trưởng `%`.
- Sử dụng đúng bộ metric còn hợp lệ của Meta Page Insights v25.0 (`page_follows`, `page_media_view`, `page_views_total`).
- Bấm **Chụp snapshot hôm nay** để ghi nhận dữ liệu mới nhất (tự động ghi đè theo ngày, không nhân đôi) và **Xuất CSV** để làm báo cáo.

---

## 6. Kho nội dung & Cú pháp Spintax

Vào mục **Kho nội dung** trên thanh điều hướng trái để tạo, sửa, xóa mẫu bài viết dùng lại nhiều lần.

- **Cú pháp Spintax**: đặt các phương án thay thế trong ngoặc nhọn, cách nhau bởi dấu `|`.
  - Ví dụ: `{Xin chào|Chào anh/chị|Hello} cả nhà! Bên mình cập nhật {ưu đãi mới|bảng giá tuần này}.`
- Hệ thống tự tính tổng số biến thể (ví dụ `18 biến thể`) và cho phép xem thử trước khi lưu. Nên có số biến thể lớn hơn hoặc bằng số nhóm dự kiến đăng để bộ lọc chống trùng SafeGuard hoạt động hiệu quả nhất.

---

## 5. Cài đặt hệ thống & Giới hạn Meta Graph API

Vào mục **Cài đặt & API** để:
- Chuyển chế độ thực thi mặc định (`Sandbox` / `Meta Graph API`), cấu hình phiên bản Graph API (`v21.0`), giãn cách và trần bài/Page/24h mặc định.
- Kiểm tra nhanh **Meta Access Token** trực tiếp với Meta trước khi gán vào tài khoản ở Bước 1.
- Xem **Lịch sử tác vụ hệ thống** hoặc bấm **Khôi phục dữ liệu mẫu** để đặt lại cơ sở dữ liệu ban đầu.

> **Lưu ý quan trọng về chính sách Meta & Token:**
> - Từ Graph API **v19.0 (22/04/2024)**, Meta đã ngừng hỗ trợ **Facebook Groups API** trên tất cả phiên bản. Do đó **Bước 1, Bước 2, Lịch đăng Page và Báo cáo xu hướng** hoạt động trực tiếp với **Meta Graph/Pages API** chính thức; còn **Bước 3 & Bước 4 (Đăng nhóm)** vận hành ở chế độ **Sandbox mô phỏng**.
> - **Mẹo Token không hết hạn**: Khi quét Page ở Bước 2, hệ thống tự lưu `page_access_token` (được ẩn hoàn toàn trên API). Lưu ý: Page Token sinh từ **User Access Token ngắn hạn** sẽ hết hạn sau ~1 giờ; hãy đổi sang **Long-Lived User Access Token** trên Meta for Developers trước khi gắn vào Bước 1 để nhận Page Token dài hạn ổn định.

---

## 6. Xử lý sự cố thường gặp

- **Báo lỗi HTTP 409 khi bấm Bắt đầu**: Đang có một tác vụ cùng loại đang chạy. Hãy đợi tác vụ hiện tại kết thúc hoặc bấm **Dừng lại** trước khi khởi chạy lượt mới.
- **Mở file CSV trên Excel bị lỗi font tiếng Việt**: File xuất từ SocialGrid đã gắn sẵn mã **UTF-8 BOM** nên Excel bản mới mở trực tiếp bình thường. Nếu dùng Excel bản cũ, chọn *Data → From Text/CSV → File Origin: 65001 (UTF-8)*.
- **Muốn làm sạch dữ liệu để thử lại từ đầu**: Vào **Cài đặt & API** → bấm **Khôi phục dữ liệu mẫu**.
