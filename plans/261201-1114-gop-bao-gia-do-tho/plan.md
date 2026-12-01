# Gộp ứng dụng báo giá đồ thờ vào sổ bán hàng Vũ Gia

Trạng thái: xong, đã deploy (01/12/2026). Còn lại: chủ sổ nạp bản sao lưu cuối của web cũ rồi tắt web cũ.

## Kết quả cần đạt
- Một web duy nhất: mục **Đồ thờ** trong sổ (Tạo bộ ban thờ, Báo giá đồ thờ, Mẫu ban thờ, Bảng giá đồ thờ, Sao lưu) thay cho web báo giá riêng (`../bao-gia-gom-vu-gia`, Python + Coolify).
- Dùng chung đăng nhập, CSDL `gomsu.db`, sao lưu hằng đêm và trang quản trị người dùng của sổ.
- Phân quyền mới (nhóm "Báo giá đồ thờ"): `xem_do_tho` xem & xuất file, `do_tho` tạo / sửa báo giá và mẫu, `gia_do_tho` sửa bảng giá đồ thờ. Thay toàn bộ dữ liệu (khôi phục) chỉ Quản lý sổ.
- Máy chủ kiểm quyền từng thao tác; nhân viên bán hàng (vai trò có `ban_hang`) tự có `do_tho`.
- Nhiều nhân viên cùng dùng: bản nháp riêng từng người, chặn trùng mã báo giá, ghi người lập / người sửa cuối.

## Cấu trúc
- Máy chủ: `server/src/domain/altar.js` (RPC `altar_load`, `altar_image`, `altar_tx`, `altar_export`, đồng bộ bảng giá gốc khi khởi động), bảng `altar_docs`, `altar_images` trong `schema.sql`, bảng giá gốc `server/src/domain/altar-price-list.json`.
- Giao diện: `web/do-tho.html` + `web/src/altar/` (mã cũ chia theo chức năng, Vite gộp thành một module, thư viện xlsx / html2canvas / jsPDF lấy từ npm thay CDN). Trang sổ nhúng bằng iframe cùng tên miền (`web/src/pages/Altar.jsx`), cách ly CSS và sự kiện của hai giao diện.
- Bỏ phần chết khi gộp: máy chủ Python, đăng nhập admin riêng, cài PWA riêng, chuyển dữ liệu IndexedDB bản cũ, đường lưu file thay thế trong khung Claude.

## Không làm
- Không đổi web báo giá cũ; tắt nó sau khi chủ sổ đã nạp bản sao lưu cuối vào sổ.
- Không nối báo giá đồ thờ với đơn bán / hàng hóa của sổ (chưa yêu cầu).

## Kiểm tra
- `node server/test/altar.test.js` (quyền, bản nháp riêng, trùng mã, khôi phục, đồng bộ bảng giá), `permissions`, `upgrade`, `http`.
- Build web; thử nhanh trên trình duyệt: mở mục Đồ thờ, tạo bộ, lưu báo giá, xuất PDF.

## Chuyển dữ liệu
Máy chủ tự nạp bảng giá gốc khi kho đồ thờ còn trống. Mẫu, báo giá, ảnh trên web cũ: chủ sổ vào web cũ → Sao lưu → Xuất bản sao lưu đầy đủ, rồi trong sổ → Đồ thờ → Sao lưu → Khôi phục → Thay thế toàn bộ.
