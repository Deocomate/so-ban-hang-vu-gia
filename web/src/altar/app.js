// Báo giá đồ thờ – điểm vào của trang do-tho.html (chạy trong sổ bán hàng, mục Đồ thờ; trang sổ nhúng bằng iframe: pages/Altar.jsx).
// Khi dựng, plugin altarParts (vite.config.js) thay nội dung tệp này bằng các phần trong ./parts/ nối theo thứ tự PARTS rồi gọi boot():
// các phần dùng chung một phạm vi (biến S, DB, hàm vẽ từng trang…) như mã gốc của ứng dụng báo giá đồ thờ.
//   core     tiện ích, trạng thái, quyền, gọi máy chủ của sổ, ảnh, hộp thoại, tải / gửi file, thư viện nhập xuất
//   select   ô chọn có tìm kiếm thay mọi <select>
//   app      tính tiền, mã sản phẩm, khởi động, điều hướng, nói chuyện với trang sổ bao ngoài
//   prices   bảng giá: sửa giá, thêm / sửa / xóa sản phẩm, điều chỉnh hàng loạt, xuất Excel
//   import   nhập bảng giá từ Excel / CSV
//   builder  tạo bộ ban thờ, lưu mẫu / báo giá
//   export   dựng trang A4, xuất PDF / PNG, in, xem trước
//   lists    danh sách mẫu, báo giá, sao lưu / khôi phục
//   compose  tự sắp ảnh ban thờ từ ảnh sản phẩm
export const PARTS = ['core', 'select', 'app', 'prices', 'import', 'builder', 'export', 'lists', 'compose'];
