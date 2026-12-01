# so-ban-hang-vu-gia

Sổ bán hàng riêng của **Gốm Vũ Gia**, tách từ bộ mã chung [so-ban-hang-gvg](https://github.com/Deocomate/so-ban-hang-gvg) ngày 01/12/2026. Bản chạy thật: https://kiot-gvg.thceramics.admirable.site

Sổ gồm cả **báo giá đồ thờ** (menu Đồ thờ), trước là web riêng `bao-gia-gom-vu-gia`: máy chủ `server/src/domain/altar.js` (bảng giá đồ thờ đọc / ghi thẳng bảng `products` của sổ; mẫu, báo giá, ảnh và phần hiển thị riêng của bảng giá trong `altar_docs`, `altar_images`), giao diện `web/do-tho.html` + `web/src/altar/` chạy trong khung của trang `web/src/pages/Altar.jsx`.

Windows: bấm đúp `Mo-Ung-Dung.bat` để mở Bảng điều khiển (bật/tắt ứng dụng, dữ liệu mẫu, sao lưu). Hướng dẫn đầy đủ ở [HUONG-DAN.md](HUONG-DAN.md). Deploy lên máy chủ: [docs/deploy-server.md](docs/deploy-server.md).
