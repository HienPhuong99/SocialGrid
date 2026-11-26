# SocialGrid — Quản Lý Page & Đăng Nhóm Tự Động (4 Bước + SafeGuard)

Ứng dụng quản lý hệ thống Facebook Page, phân loại danh mục tài khoản, quét hội nhóm theo Page và tự động đăng bài vào nhóm theo đúng quy trình 4 bước trong [SocialGrid.mp4](./SocialGrid.mp4), tích hợp bộ bảo vệ tài khoản **SafeGuard** chuẩn công nghiệp.

> 📖 **Hướng dẫn sử dụng chi tiết cho người dùng cuối**: xem [USER_GUIDE.md](./USER_GUIDE.md).

## Tính năng chính

1. **Bước 1 — Tạo danh mục & Quản lý tài khoản**
   - Tạo, tìm kiếm, đổi tên, xóa danh mục tài khoản (`Quản lý danh mục`).
   - Thêm tài khoản quản trị (hỗ trợ chế độ **Sandbox mô phỏng** và **Meta Graph API v21.0**), kiểm tra trạng thái `Live / Die` theo thời gian thực.
2. **Bước 2 — Quét Page & Theo dõi chỉ số**
   - Lọc tài khoản theo danh mục, hiển thị thống kê `Tổng số / Live / Die / Đã chọn`.
   - Quét danh sách Page và cập nhật các chỉ số: `Tên page`, `ID page`, `Lượt like`, `Lượt theo dõi`, `Người mới theo dõi`, `Số lượt xem`, `Lượng tương tác với bài viết`, `Ngày tạo page`.
   - Hỗ trợ **Bắt đầu / Dừng lại** trực tiếp và **Xuất dữ liệu CSV** (chuẩn UTF-8 BOM mở ngay trên Excel).
3. **Bước 3 — Quét Nhóm theo Page**
   - Chọn từng Page hoặc hàng loạt Page để quét toàn bộ hội nhóm đã tham gia.
   - Hiển thị chi tiết tên nhóm, ID nhóm, thành viên, loại nhóm (`Công khai / Riêng tư`), kiểm duyệt bài viết và cho phép tích chọn nhóm ưu tiên đăng.
4. **Bước 4 — Đăng bài vào Nhóm tự động + SafeGuard chống khóa tài khoản**
   - Khối **Cấu hình khi đăng bài**: chọn chế độ (`Đăng theo nhóm đã tham gia`, `Đăng theo nhóm đã chọn`, `Đăng theo danh sách ID nhóm`), phân bổ (`Đăng ngẫu nhiên` / `Cài đặt riêng`), số nhóm tối đa mỗi Page, số bài mỗi nhóm.
   - Hỗ trợ **Kho nội dung** & cú pháp **Spintax** (`{Xin chào|Chào anh/chị}`) kèm xem trước biến thể trực tiếp.
   - **Hệ thống bảo vệ tài khoản SafeGuard**:
     - **Giãn cách ngẫu nhiên (Jitter) + Nghỉ theo đợt**: Đặt khoảng chờ `Min–Max giây` thật (`× 1000 ms`, ngắt ngay lập tức khi bấm Dừng lại) và tự nghỉ giải lao sau mỗi đợt `N` bài để tránh burst spike.
     - **Giới hạn an toàn mỗi ngày theo Page (Daily Cap)**: Đếm số bài đã đăng trong 24h gần nhất từ SQLite (`Hôm nay: x/10`) và tự bỏ qua khi Page chạm trần.
     - **Chống trùng nội dung & Giãn cách nhóm**: Băm SHA-256 nội dung chuẩn hóa (`content_hash`), tự xoay biến thể Spintax và giữ cửa sổ chống trùng (24h) + nghỉ cùng nhóm (12h) để hạn chế Lỗi 368.
     - **Circuit Breaker & Giám sát Header Meta**: Đọc `X-App-Usage` / `X-Business-Use-Case-Usage` (>80% tự giảm tốc ×2) và tự dừng khẩn cấp ngay khi gặp mã lỗi `4`, `17`, `32`, `190`, `368`, `613`, HTTP `429` hoặc vượt số lỗi liên tiếp.
     - **Chấm điểm an toàn trước khi chạy (Pre-flight Risk Score)**: Cảnh báo trực quan trước khi bấm **Bắt đầu** + nút 1-click **An toàn chuẩn**.
5. **Lịch đăng bài lên Page (Meta Pages API) + Nhập CSV hàng loạt + UTM Builder**
   - Lên lịch đăng chữ/link/ảnh trực tiếp lên Fanpage qua `POST /{page-id}/feed` và `/{page-id}/photos` (`published=false` + `scheduled_publish_time`, cửa sổ `+11 phút` → `+30 ngày`), xem dạng **Lịch tháng** & **Danh sách**.
   - Nhập lịch hàng loạt từ CSV tối đa 500 dòng (tự nhận `,` / `;` từ Excel VN, hỗ trợ `DD/MM/YYYY HH:mm`, báo lỗi từng dòng), tích hợp **UTM Builder** tự động gắn tham số đo lường.
6. **Báo cáo xu hướng chỉ số Page**
   - Lưu snapshot chỉ số theo ngày (SQLite upsert không nhân đôi), biểu đồ xu hướng SVG 7/14/30 ngày, tương thích bộ metric Meta Page Insights v25.0 (`page_follows`, `page_media_view`, `page_views_total`).

## Lưu ý về giới hạn Meta Graph API

Từ phiên bản **Graph API v19.0 (22/04/2024)**, Meta đã chính thức ngừng hỗ trợ **Facebook Groups API** trên tất cả các phiên bản (bao gồm `/me/groups` và `POST /{group-id}/feed`).
- **Bước 1 & Bước 2** (kiểm tra Access Token, đồng bộ danh sách Page quản lý và chỉ số) hoạt động trực tiếp với **Meta Graph API chính thức** khi bạn gắn Token hợp lệ.
- **Bước 3 & Bước 4** vận hành ở chế độ **Sandbox mô phỏng an toàn** (ứng dụng **không** sử dụng scraping hay tự động hóa trình duyệt trái với điều khoản của Meta).

## Cài đặt & Khởi chạy

Yêu cầu: **Node.js >= 22.5** (sử dụng sẵn `node:sqlite`, không cần cài đặt database ngoài).

```bash
# Cài đặt dependencies
npm install

# Khởi chạy môi trường phát triển (API + Web)
npm run dev
```

- Giao diện Web: `http://localhost:5173`
- API Backend: `http://127.0.0.1:4310`

## Kiểm thử & Build Production

```bash
# Kiểm tra kiểu TypeScript
npm run typecheck

# Chạy bộ test tự động (Vitest)
npm test

# Build production & khởi chạy
npm run build
npm start
```
