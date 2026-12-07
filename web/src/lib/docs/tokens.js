// Biến dùng trong mẫu in: viết {Ten_Bien} trong mẫu, khi in được thay bằng dữ liệu của chứng từ.
// Biến nhóm "Hàng hóa" là biến theo dòng: dòng bảng nào chứa biến này sẽ được lặp lại cho từng mặt hàng.
// Giá trị là chuỗi (in nguyên văn) hoặc { h: '<html>' } (đoạn HTML dựng sẵn: logo, bảng đối chiếu…);
// { h, block: true } là khối lớn (bảng) — đặt riêng một dòng trong mẫu thì thay luôn cả dòng đó.
import { specText, addDays } from '../format.js';
import { invoiceMoney } from '../pay-term.js';
import { fmtNum, phoneFmt, dateLine, moneyWords, profileFor, goodsLines, packLabel, totalKg, fmtKg, weightPerUnit, DEFAULT_TEXTS, runsOf, PER_DELIVERY, RECONCILE, qtyFigures, invoiceReturned, invoiceVat, progressRound } from './model.js';

const T = (k, label, desc) => ({ k, label, desc: desc || label });

// Phần ghi chú hóa đơn bán hàng (dưới bảng kê, trên chữ ký) in nhỏ cố định, không theo cỡ chữ cơ bản của sổ.
// Dấu --tpl-note nằm ngay trong style nên trình sửa mẫu (chỉ giữ style của đoạn) không làm mất; withBaseSize() bỏ qua đoạn có dấu này.
export const NOTE_PT = 9;
export const NOTE_ST = `font-size:${NOTE_PT}pt; --tpl-note:1`;

// Nhóm biến (theo thứ tự hiện trong bảng "Chèn thông tin")
export const TOKEN_GROUPS = [
  { id: 'don_vi', label: 'Đơn vị phát hành', icon: 'store', tokens: [
    T('Logo_Don_Vi', 'Logo đơn vị', 'Ảnh logo của đơn vị phát hành (Cài đặt → Mẫu in → Đơn vị phát hành)'),
    T('Ten_Don_Vi', 'Tên đơn vị', 'Tên in đầu trang (in hoa)'), T('Ten_Phap_Ly', 'Tên pháp lý', 'Tên dùng trong nội dung, ví dụ "Hộ kinh doanh Gốm sứ Mai Hiếu"'),
    T('Ten_Phap_Ly_In_Hoa', 'Tên pháp lý in hoa'), T('Dia_Chi_Don_Vi', 'Địa chỉ đơn vị'), T('Dien_Thoai_Don_Vi', 'Điện thoại đơn vị'),
    T('Email_Don_Vi', 'Email đơn vị'), T('Website_Don_Vi', 'Website đơn vị'), T('Lien_He_Don_Vi', 'Liên hệ gọn', '"ĐT: … - Email: …" trên một dòng'),
    T('Ma_So_Thue_Don_Vi', 'Mã số thuế đơn vị'), T('So_Tai_Khoan_Don_Vi', 'Số tài khoản', 'Dòng số tài khoản ngân hàng của đơn vị'),
    T('Nguoi_Dai_Dien', 'Người đại diện'), T('Chuc_Danh_Dai_Dien', 'Chức danh người đại diện'), T('Chuc_Danh_Dai_Dien_In_Hoa', 'Chức danh đại diện in hoa'),
    T('Ma_Don_Vi_Ngan', 'Ký hiệu đơn vị', 'TH hoặc HKD — dùng trong số đối chiếu'),
    T('Ten_Viet_Tat', 'Tên viết tắt', 'Tên viết tắt của đơn vị, vd. "CÔNG TY TNHH SX&TM THANH HẢI" (trống thì dùng tên pháp lý in hoa)'),
  ] },
  { id: 'chung_tu', label: 'Chứng từ', icon: 'quote', tokens: [
    T('Ngay_Thang_Nam', 'Ngày tháng năm', '"Ngày 25 tháng 12 năm 2026"'), T('Ngay_Thang_Nam_Thuong', 'ngày tháng năm (chữ thường)', '"ngày 25 tháng 12 năm 2026"'),
    T('Ngay', 'Ngày'), T('Thang', 'Tháng'), T('Nam', 'Năm'), T('Ngay_Chung_Tu', 'Ngày (dd/mm/yyyy)'),
    T('So_Chung_Tu', 'Số chứng từ', 'Mã phiếu giao, mã đơn, mã phiếu thu… tùy chứng từ'), T('Ma_Don_Hang', 'Mã đơn hàng'), T('Ma_Phieu_Giao', 'Mã phiếu giao'),
    T('Ghi_Chu', 'Ghi chú đơn'), T('Thoi_Gian_In', 'Thời gian in'),
  ] },
  { id: 'khach_hang', label: 'Khách hàng', icon: 'users', tokens: [
    T('Khach_Hang', 'Khách hàng', 'Tên khách hàng'), T('Khach_Hang_In_Hoa', 'Khách hàng in hoa'), T('Khach_Hang_Kem_SDT', 'Khách hàng kèm SĐT', '"Anh Hòa - 0987.654.321"'),
    T('Ma_Khach_Hang', 'Mã khách hàng'), T('So_Dien_Thoai', 'Số điện thoại khách'), T('Dia_Chi_Khach_Hang', 'Địa chỉ khách hàng'),
    T('Cong_No_Hien_Tai', 'Công nợ hiện tại', 'Dư nợ hiện tại của khách'),
  ] },
  { id: 'giao_nhan', label: 'Giao nhận', icon: 'truck', tokens: [
    T('Dia_Chi_Nhan_Hang', 'Địa chỉ nhận hàng'), T('SDT_Nhan_Hang', 'SĐT nhận hàng'), T('Nguoi_Nhan_Hang', 'Người nhận hàng'),
    T('SDT_Kem_Nguoi_Nhan', 'SĐT kèm người nhận', '"0987.654.321 - Anh Hòa"'), T('Nguoi_Nhan_Kem_SDT', 'Người nhận kèm SĐT', '"Anh Hòa - 0987.654.321"'),
    T('Ben_Nhan_Hang', 'Bên nhận hàng'), T('Ben_Nhan_Hang_In_Hoa', 'Bên nhận hàng in hoa'), T('Noi_Lap', 'Nơi lập / kho xuất'),
    T('Dai_Dien_Ben_Giao', 'Đại diện bên giao'), T('Lai_Xe', 'Lái xe'), T('Lai_Xe_In_Hoa', 'Lái xe in hoa'), T('SDT_Lai_Xe', 'SĐT lái xe'),
    T('Ben_Van_Chuyen', 'Bên vận chuyển', '"Tên lái xe - SĐT" (in hoa), trống thì in dấu chấm'), T('CCCD_Lai_Xe', 'CCCD lái xe'), T('Bien_So_Xe', 'Biển số xe'),
    T('Ben_B_Van_Chuyen', 'Bên B (chủ xe) in hoa'), T('Dia_Chi_Ben_B', 'Địa chỉ bên B'), T('Tinh_Trang_Hang', 'Tình trạng hàng hóa'),
    T('So_Ngay_Van_Chuyen', 'Số ngày vận chuyển tối đa'), T('Can_Nang_Gia_Cuoc', 'Cân nặng và giá cước'), T('Thanh_Toan_Cuoc_Tai', 'Thanh toán cước phí tại'),
    T('Ly_Do_Xuat', 'Lý do xuất kho'), T('Chung_Tu_Kem_Theo', 'Số chứng từ gốc kèm theo'),
    T('SDT_Dai_Dien_Ben_Giao', 'SĐT đại diện bên giao'), T('SDT_Ben_B', 'SĐT bên B (chủ xe)'), T('Thu_Van_Chuyen', 'Dòng thu cước dưới bảng hàng', '"THU VẬN CHUYỂN KHÁCH HÀNG"'),
    T('Ngay_Bat_Dau_Van_Chuyen', 'Vận chuyển từ ngày', '"ngày 01 Tháng 12 Năm 2026"'), T('Ngay_Giao_Hang', 'Ngày giao hàng (vận chuyển đến ngày)', '"ngày 04 Tháng 12 Năm 2026"'),
    T('Thoi_Gian_Van_Chuyen', 'Thời gian vận chuyển', '"Thời gian vận chuyển từ ngày 01 Tháng 12 Năm 2026 đến ngày 04 Tháng 12 Năm 2026"'),
    T('Dieu_Khoan_Van_Chuyen', 'Điều II, III (hợp đồng vận chuyển)', 'Đoạn điều khoản dựng sẵn: nhận hàng, đền bù, thời gian giao, hình thức thanh toán'),
    T('Dieu_Khoan_Cuoi_Van_Chuyen', 'Điều IV (hợp đồng vận chuyển)', 'Cam kết của hai bên, số bản hợp đồng'),
  ] },
  { id: 'hang_hoa', label: 'Hàng hóa (từng dòng)', icon: 'box', item: true, tokens: [
    T('STT', 'STT', 'Số thứ tự dòng hàng'), T('Ma_Hang', 'Mã hàng'), T('Ten_Hang', 'Tên hàng'), T('Ghi_Chu_Hang', 'Ghi chú dòng hàng'), T('Mau_Sac', 'Màu sắc / men', '"Men lam" — theo Hàng hóa'),
    T('Quy_Cach', 'Quy cách đóng gói', '"4 hộp x 140 viên + 40 viên"'), T('Quy_Cach_Ghi_Chu', 'Quy cách + ghi chú', 'Quy cách và ghi chú dòng hàng, mỗi ý một dòng'),
    T('So_Luong', 'Số lượng'), T('Don_Vi_Tinh', 'Đơn vị tính'), T('Don_Vi_Tinh_Thuong', 'Đơn vị tính (chữ thường)'),
    T('Don_Gia', 'Đơn giá', 'Đơn giá sau chiết khấu dòng'), T('Thanh_Tien', 'Thành tiền'), T('So_Hop', 'Số hộp của dòng'),
    T('Kg_Moi_Hop', 'Kg mỗi hộp'), T('Trong_Luong', 'Trọng lượng dòng (kg)'),
  ] },
  { id: 'tong', label: 'Tổng & thanh toán', icon: 'cash', tokens: [
    T('Tong_So_Luong', 'Tổng số lượng'), T('So_Dong_Hang', 'Số dòng hàng'), T('Tong_So_Hop', 'Tổng số hộp'), T('Don_Vi_Dong_Goi', 'Đơn vị đóng gói', '"hộp", "thùng" hoặc "kiện"'),
    T('Tong_Trong_Luong', 'Tổng trọng lượng', '"1,234.5 kg" (trống nếu chưa khai)'), T('Tong_Trong_Luong_So', 'Tổng trọng lượng (số)'),
    T('Ghi_Chu_Trong_Luong', 'Ghi chú trọng lượng', '"(chưa gồm 2 mặt hàng chưa khai trọng lượng)"'),
    T('Tong_Trong_Luong_Kem', 'Kèm tổng trọng lượng', '" · Tổng trọng lượng: … kg" — dùng nối sau dòng tổng'),
    T('Tong_Tien_Hang', 'Tổng tiền hàng'), T('Tong_Tien_Hang_Bang_Chu', 'Tổng tiền hàng bằng chữ'),
    T('Chiet_Khau', 'Chiết khấu', 'Trống khi không chiết khấu (dòng tự ẩn)'), T('No_Cu', 'Nợ cũ'),
    T('Ten_VAT', 'Tên VAT', '"VAT 8%" — trống khi không có VAT'), T('Tien_VAT', 'Tiền VAT', 'Trống khi không có VAT (dòng tự ẩn)'),
    T('Phi_Van_Chuyen', 'Tiền vận chuyển'), T('Hang_Tra_Lai', 'Hàng trả lại', 'Trống khi không trả hàng (dòng tự ẩn)'),
    T('Tong_Thanh_Toan', 'Tổng thanh toán', 'Tổng giá trị hóa đơn'), T('Tien_Coc_Da_Nhan', 'Tiền cọc đã nhận', 'Hóa đơn bán hàng: tiền cọc trừ trên hóa đơn — trống khi không có (dòng tự ẩn)'),
    T('Nhan_Da_Thanh_Toan', 'Nhãn đã thanh toán', '"Đã thanh toán"'), T('Da_Thanh_Toan', 'Đã thanh toán / đặt cọc', 'Hóa đơn: tiền cọc + các đợt thanh toán; đơn đặt hàng: tiền đã đặt cọc'),
    T('Con_Thanh_Toan', 'Còn thanh toán'), T('Con_Thanh_Toan_Bang_Chu', 'Còn thanh toán bằng chữ'),
  ] },
  { id: 'dot_tt', label: 'Các đợt thanh toán (từng dòng)', icon: 'cash', pay: true, tokens: [
    T('Nhan_Dot_Thanh_Toan', 'Tên đợt thanh toán', '"Thanh toán đợt 1 (12/11/2026)" — dòng bảng chứa biến này lặp lại cho từng đợt, không có đợt nào thì bỏ dòng'),
    T('Ngay_Dot_Thanh_Toan', 'Ngày nhận tiền của đợt'), T('Tien_Dot_Thanh_Toan', 'Số tiền của đợt'),
  ] },
  { id: 'phieu', label: 'Phiếu thu / chi', icon: 'receipt', tokens: [
    T('Tieu_De_Phieu', 'Tiêu đề phiếu', '"PHIẾU THU" hoặc "PHIẾU CHI"'), T('Mau_So_Phieu', 'Mẫu số phiếu', 'Dòng "Mẫu số 01 - TT…" theo phiếu thu / chi'),
    T('Nhan_Nguoi_Nop', 'Nhãn người nộp', '"người nộp tiền" / "người nhận tiền"'), T('Nhan_Nguoi_Nop_In_Hoa', 'Nhãn người nộp in hoa'),
    T('Nhan_Ly_Do', 'Nhãn lý do', '"Lý do nộp" / "Lý do chi"'), T('Nguoi_Nop_Tien', 'Họ tên người nộp / nhận'), T('Dia_Chi_Nguoi_Nop', 'Địa chỉ người nộp / nhận'),
    T('Ly_Do', 'Lý do'), T('So_Tien', 'Số tiền'), T('So_Tien_Bang_Chu', 'Số tiền bằng chữ'), T('Kem_Theo', 'Kèm theo'), T('Trang_Thai_Phieu', 'Dấu "PHIẾU ĐÃ HỦY"', 'Chỉ hiện khi phiếu đã hủy'),
  ] },
  { id: 'hop_dong', label: 'Hợp đồng', icon: 'contract', tokens: [
    T('So_Hop_Dong', 'Số hợp đồng'), T('Can_Cu_Doi_Chieu', 'Căn cứ đối chiếu', '"THEO HỢP ĐỒNG SỐ: …" hoặc "THEO ĐƠN HÀNG SỐ: …" khi đơn chưa có hợp đồng'), T('Ngay_Ky_Hop_Dong', 'Ngày ký hợp đồng'), T('Tong_Gia_Tri_Hop_Dong', 'Tổng giá trị hợp đồng'),
    T('So_Tien_Tam_Ung', 'Số tiền đề nghị tạm ứng'), T('Noi_Dung_Tam_Ung', 'Nội dung tạm ứng', '" (30% giá trị hợp đồng)" nếu có ghi chú'),
    T('Gia_Tri_Da_Giao', 'Tổng giá trị hàng đã giao'), T('Da_Tam_Ung', 'Đã tạm ứng / thanh toán'), T('Con_Lai_Can_TT', 'Còn lại cần thanh toán'),
    T('So_Tien_De_Nghi_Bang_Chu', 'Số tiền đề nghị bằng chữ'),
    T('Bang_Doi_Chieu_So_Luong', 'Bảng đối chiếu số lượng', 'Bảng dựng sẵn: mỗi ngày giao một hàng, mỗi mặt hàng một cột'),
    T('Bang_Doi_Chieu_Cong_No', 'Bảng đối chiếu công nợ', 'Bảng dựng sẵn: từng đợt giao, VAT, các lần thanh toán, còn phải thanh toán và dòng bằng chữ'),
    T('Con_No_Doi_Chieu_Bang_Chu', 'Còn nợ đối chiếu bằng chữ'),
  ] },
  { id: 'hoa_don_vat', label: 'Yêu cầu xuất hóa đơn VAT', icon: 'invoice', tokens: [
    T('Can_Cu_Xuat_HD', 'Căn cứ xuất hóa đơn', '"Đơn hàng HD000456, phiếu giao GH000123"'),
    T('Nguoi_Mua_Hang', 'Họ tên người mua hàng'), T('Ten_Don_Vi_Mua', 'Tên đơn vị mua hàng'), T('MST_Mua', 'Mã số thuế bên mua'),
    T('Dia_Chi_Mua', 'Địa chỉ bên mua'), T('Email_Nhan_HD', 'Email nhận hóa đơn'), T('Hinh_Thuc_TT', 'Hình thức thanh toán', '"TM/CK"'), T('STK_Mua', 'Số tài khoản bên mua'),
    T('Cong_Tien_Hang', 'Cộng tiền hàng (trước thuế)'), T('Thue_Suat_GTGT', 'Thuế suất GTGT', '"8"'), T('Tien_Thue_GTGT', 'Tiền thuế GTGT'),
    T('Tong_Tien_Thanh_Toan_VAT', 'Tổng tiền thanh toán (gồm thuế)'), T('Tong_Tien_VAT_Bang_Chu', 'Tổng tiền thanh toán bằng chữ'), T('Ghi_Chu_Xuat_HD', 'Ghi chú cho kế toán'),
  ] },
  { id: 'xuat_xuong', label: 'Chứng nhận xuất xưởng', icon: 'kiln', tokens: [
    T('Don_Vi_Mua_Hang', 'Đơn vị mua hàng'), T('Dia_Chi_Don_Vi_Mua', 'Địa chỉ đơn vị mua'), T('Du_An', 'Dự án'), T('Dia_Diem_Du_An', 'Địa điểm dự án'),
    T('Ket_Luan_Xuat_Xuong', 'Kết luận', '"Sản phẩm đủ tiêu chuẩn xuất xưởng."'),
  ] },
  { id: 'bao_gia', label: 'Báo giá', icon: 'quote', tokens: [
    T('Ma_Bao_Gia', 'Mã báo giá'), T('Kinh_Gui', 'Kính gửi (khách)'), T('Dia_Chi_Bao_Gia', 'Địa chỉ khách'), T('Dia_Diem_Cong_Trinh', 'Địa điểm công trình'),
    T('Bang_Bao_Gia', 'Bảng báo giá', 'Bảng dựng sẵn: nhóm hàng, hình ảnh, định mức, tổng tiền'), T('Luu_Y_Bao_Gia', 'Lưu ý báo giá', 'Mục "LƯU Ý" của báo giá'),
    T('Tong_Thanh_Toan_Bao_Gia', 'Tổng thanh toán báo giá'),
  ] },
];

// Nhóm biến dùng được cho từng loại chứng từ
const GOODS = ['don_vi', 'chung_tu', 'khach_hang', 'giao_nhan', 'hang_hoa', 'tong'];
export const GROUPS_FOR = {
  hoa_don: [...GOODS, 'dot_tt'], don_dat_hang: GOODS, bien_ban: GOODS, phieu_xuat_kho: GOODS, hd_van_chuyen: GOODS, phieu_dong_hang: GOODS,
  phieu_thu: ['don_vi', 'chung_tu', 'phieu'],
  de_nghi_tam_ung: ['don_vi', 'chung_tu', 'khach_hang', 'hop_dong'], de_nghi_tt: ['don_vi', 'chung_tu', 'khach_hang', 'hop_dong'],
  doi_chieu_sl: ['don_vi', 'chung_tu', 'khach_hang', 'hop_dong'], doi_chieu_tt: ['don_vi', 'chung_tu', 'khach_hang', 'hop_dong', 'tong'],
  bao_gia: ['don_vi', 'chung_tu', 'bao_gia'],
  yeu_cau_vat: ['don_vi', 'chung_tu', 'khach_hang', 'hoa_don_vat', 'hang_hoa'],
  cn_xuat_xuong: ['don_vi', 'chung_tu', 'khach_hang', 'hang_hoa', 'xuat_xuong'],
};

export const ALL_TOKENS = Object.fromEntries(TOKEN_GROUPS.flatMap((g) => g.tokens.map((t) => [t.k, { ...t, group: g.id, item: !!g.item }])));
export const ITEM_TOKENS = new Set(TOKEN_GROUPS.filter((g) => g.item).flatMap((g) => g.tokens.map((t) => t.k)));
// Biến theo từng đợt thanh toán (hóa đơn bán hàng): dòng bảng chứa biến này lặp lại cho từng đợt
export const PAY_TOKENS = new Set(TOKEN_GROUPS.filter((g) => g.pay).flatMap((g) => g.tokens.map((t) => t.k)));
export const groupsFor = (type) => (GROUPS_FOR[type] || GOODS).map((id) => TOKEN_GROUPS.find((g) => g.id === id));

// ---------- Dựng giá trị ----------
export const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const dmy = (iso) => { const [y, m, d] = String(iso || '').slice(0, 10).split('-'); return y ? `${d}/${m}/${y}` : ''; };
const upper = (s) => String(s || '').toUpperCase();
const nowText = () => { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`; };
// Văn bản nhiều dòng có **đậm** → HTML
export const richText = (txt) => String(txt || '').split('\n').map((ln) => runsOf(ln).map((r) => (r.b ? `<strong>${esc(r.text)}</strong>` : esc(r.text))).join('')).join('<br>');
// Bảng dựng sẵn (cùng kiểu bảng có viền của mẫu)
// Ô: { text | h, b, i, align, sub, colSpan, rowSpan, mid (canh giữa theo chiều dọc), bg, join ('t' / 'b' / 'tb': bỏ đường kẻ trên / dưới để
// các ô liền nhau trông như một ô gộp — không dùng rowspan vì ô gộp qua chỗ ngắt trang làm PDF dựng một hàng cao cả trang) }; opt.headBg: nền dòng tiêu đề
function htmlTable(head, rows, widthsPt, size, opt = {}) {
  const col = widthsPt.map((w) => (w === '*' ? '<col>' : `<col style="width:${Math.round(w * 4 / 3)}px">`)).join('');
  const cell = (c) => {
    if (!c) return '';
    const tdSt = [c.mid && 'vertical-align:middle', c.bg && `background-color:${c.bg}`].filter(Boolean).join(';');
    let inner = c.h ?? esc(c.text);
    if (c.h === undefined && c.i) inner = `<em>${inner}</em>`;
    if (c.h === undefined && c.b) inner = `<strong>${inner}</strong>`;
    const sub = c.sub ? `<br><em>${esc(c.sub).replace(/\n/g, '<br>')}</em>` : '';
    return `<td${c.colSpan ? ` colspan="${c.colSpan}"` : ''}${c.rowSpan > 1 ? ` rowspan="${c.rowSpan}"` : ''}${c.join ? ` data-join="${c.join}"` : ''}${tdSt ? ` style="${tdSt}"` : ''}><p${c.align ? ` style="text-align:${c.align}"` : ''}>${inner}${sub}</p></td>`;
  };
  const tr = (r) => `<tr>${r.filter((c) => c !== null).map(cell).join('')}</tr>`;
  const hd = head.map((h) => ({ ...(typeof h === 'string' ? { text: h } : h), b: true, align: 'center', mid: true, bg: opt.headBg }));
  return `<table data-border="1" style="font-size:${size}pt"><colgroup>${col}</colgroup><tbody>${tr(hd)}${rows.map(tr).join('')}</tbody></table>`;
}

function docDate(type, data, info) {
  if (data.kind === 'payment') return info.doc_date;
  if (data.kind === 'quote') return data.q.quote_date;
  return info[`date_${type}`];
}

// type: loại chứng từ; data: loadDocData(); ds: docSettings(); info: thông tin đã gộp (mặc định + đã lưu + đang sửa); sep: dấu phân cách nghìn
export function tokenValues(type, data, ds, info, sep = ',') {
  const N = (v) => fmtNum(v, sep);
  const prof = profileFor(ds, type, info);
  const v = {};
  const legal = prof.legal_name || prof.name || '';
  Object.assign(v, {
    Logo_Don_Vi: prof.logo && /^data:image\//.test(prof.logo) ? { h: `<img src="${prof.logo}" style="width:128px">` } : '',
    Ten_Don_Vi: prof.name || '', Ten_Phap_Ly: legal, Ten_Phap_Ly_In_Hoa: upper(legal), Dia_Chi_Don_Vi: prof.address || '', Dien_Thoai_Don_Vi: prof.phone || '',
    Email_Don_Vi: prof.email || '', Website_Don_Vi: prof.website || '', Ma_So_Thue_Don_Vi: prof.tax_code || '', So_Tai_Khoan_Don_Vi: prof.bank_line || '',
    Lien_He_Don_Vi: [prof.phone && `ĐT: ${prof.phone}`, prof.email && `Email: ${prof.email}`].filter(Boolean).join(' - '),
    Nguoi_Dai_Dien: prof.representative || '', Chuc_Danh_Dai_Dien: prof.rep_title || 'Người đại diện', Chuc_Danh_Dai_Dien_In_Hoa: upper(prof.rep_title || 'Người đại diện'),
    Ma_Don_Vi_Ngan: String(legal.split(/\s+/).pop()).slice(0, 2).toUpperCase() === 'HẢ' ? 'TH' : 'HKD',
    Ten_Viet_Tat: String(prof.short_name || '').trim() || upper(legal),
  });
  const dt = docDate(type, data, info); const [y, m, d] = String(dt || '').slice(0, 10).split('-');
  Object.assign(v, { Ngay_Thang_Nam: dateLine(dt), Ngay_Thang_Nam_Thuong: dateLine(dt, false), Ngay: d || '.....', Thang: m || '.....', Nam: y || '.........', Ngay_Chung_Tu: dmy(dt), Thoi_Gian_In: nowText() });

  const items = [];
  if (data.kind === 'payment') {
    const p = data.p; const thu = p.direction !== 'chi';
    const form = (ds.types.phieu_thu.text || {})[thu ? 'form_thu' : 'form_chi'] ?? DEFAULT_TEXTS[thu ? 'form_thu' : 'form_chi'];
    Object.assign(v, {
      So_Chung_Tu: p.code, Tieu_De_Phieu: thu ? 'PHIẾU THU' : 'PHIẾU CHI',
      Mau_So_Phieu: { h: String(form || '').split('\n').map((t, i) => (i === 0 ? `<strong>${esc(t)}</strong>` : `<em>${esc(t)}</em>`)).join('<br>') },
      Nhan_Nguoi_Nop: thu ? 'người nộp tiền' : 'người nhận tiền', Nhan_Nguoi_Nop_In_Hoa: thu ? 'NGƯỜI NỘP TIỀN' : 'NGƯỜI NHẬN TIỀN', Nhan_Ly_Do: thu ? 'Lý do nộp' : 'Lý do chi',
      Nguoi_Nop_Tien: info.payer_name || '', Dia_Chi_Nguoi_Nop: info.payer_address || '', Ly_Do: info.reason || '', So_Tien: `${N(p.amount)} đồng`, So_Tien_Bang_Chu: moneyWords(p.amount),
      Kem_Theo: info.attach || '......', Trang_Thai_Phieu: p.voided ? { h: '<span style="color:#b3261e"><strong>PHIẾU ĐÃ HỦY</strong></span>' } : '',
    });
    return { v, items };
  }
  if (data.kind === 'quote') {
    const q = data.q;
    Object.assign(v, { So_Chung_Tu: q.code, Ma_Bao_Gia: q.code, Kinh_Gui: q.customer_name || '', Dia_Chi_Bao_Gia: q.address || '', Dia_Diem_Cong_Trinh: q.site || '',
      Bang_Bao_Gia: { h: quoteTable(q, N), block: true }, Luu_Y_Bao_Gia: String(q.body?.terms || '').trim() ? { h: quoteTerms(q.body.terms), block: true } : '',
      Tong_Thanh_Toan_Bao_Gia: N(q.body?.total) });
    return { v, items };
  }

  const o = data.o; const c = data.cust || {};
  Object.assign(v, {
    So_Chung_Tu: data.d ? data.d.code : o.code, Ma_Don_Hang: o.code, Ma_Phieu_Giao: data.d?.code || '', Ghi_Chu: info.note || '',
    Khach_Hang: o.customer_name || '', Khach_Hang_In_Hoa: upper(o.customer_name), Khach_Hang_Kem_SDT: `${o.customer_name || ''}${o.customer_phone ? ' - ' + phoneFmt(o.customer_phone) : ''}`,
    Ma_Khach_Hang: c.code || '', So_Dien_Thoai: phoneFmt(o.customer_phone), Dia_Chi_Khach_Hang: c.address || o.customer_address || '',
    Cong_No_Hien_Tai: c.balance !== undefined && c.balance !== null ? N(c.balance) : '',
  });

  if (data.kind === 'contract' || RECONCILE.includes(type)) {
    const k = data.k; const remain = Math.max(Number(o.delivered_value) - Number(o.paid_net), 0); const isAdv = type === 'de_nghi_tam_ung';
    if (k) {
      Object.assign(v, {
        So_Hop_Dong: k.code, So_Chung_Tu: k.code, Ngay_Ky_Hop_Dong: dmy(k.sign_date), Tong_Gia_Tri_Hop_Dong: N(o.order_total), So_Tien_Tam_Ung: N(k.advance_amount),
        Noi_Dung_Tam_Ung: k.advance_note ? ` (${k.advance_note})` : '', Gia_Tri_Da_Giao: N(o.delivered_value), Da_Tam_Ung: N(o.paid_net), Con_Lai_Can_TT: N(remain),
        So_Tien_De_Nghi_Bang_Chu: moneyWords(isAdv ? k.advance_amount : remain),
      });
    }
    v.Can_Cu_Doi_Chieu = data.invs ? invoiceBasis(data.invs) : k ? `THEO HỢP ĐỒNG SỐ: ${k.code}` : `THEO ĐƠN HÀNG SỐ: ${o.code}`;
    if (type === 'doi_chieu_sl') v.Bang_Doi_Chieu_So_Luong = { h: qtyTable(data, N), block: true };
    if (type === 'doi_chieu_tt') { const t = payTable(data, N, info); v.Bang_Doi_Chieu_Cong_No = { h: t.html, block: true }; v.Con_No_Doi_Chieu_Bang_Chu = moneyWords(t.due); }
    return { v, items };
  }

  // Đơn hàng / phiếu giao: hóa đơn, đơn đặt hàng, biên bản, phiếu xuất kho, hợp đồng vận chuyển
  const g = goodsLines(type, data);
  g.forEach((l, i) => {
    const p = data.prods[l.product_id] || {}; const per = weightPerUnit(p) * (Number(p.units_per_pack) || 0);
    items.push({ STT: String(i + 1), Ma_Hang: l.sku || '', Ten_Hang: l.name || '', Ghi_Chu_Hang: l.note || '', Mau_Sac: p.color || '', Quy_Cach: l.pack || '', Quy_Cach_Ghi_Chu: l.sub || '',
      So_Luong: N(l.qty), Don_Vi_Tinh: l.unit || '', Don_Vi_Tinh_Thuong: String(l.unit || '').toLowerCase(), Don_Gia: N(l.price), Thanh_Tien: N(l.total),
      So_Hop: l.boxes ? N(l.boxes) : '', Kg_Moi_Hop: per ? N(Math.round(per * 10) / 10) : '', Trong_Luong: l.kg ? N(Math.round(l.kg * 10) / 10) : '' });
  });
  const tk = totalKg(g); const phone = info.recv_phone || o.customer_phone;
  Object.assign(v, {
    Dia_Chi_Nhan_Hang: info.recv_address || o.customer_address || '', SDT_Nhan_Hang: phone || '', Nguoi_Nhan_Hang: info.recv_name || '',
    SDT_Kem_Nguoi_Nhan: [info.recv_phone && phoneFmt(info.recv_phone), info.recv_name].filter(Boolean).join(' - '),
    Nguoi_Nhan_Kem_SDT: [info.recv_name, info.recv_phone && phoneFmt(info.recv_phone)].filter(Boolean).join(' - '),
    Ben_Nhan_Hang: info.recv_party || o.customer_name || '', Ben_Nhan_Hang_In_Hoa: upper(info.recv_party || o.customer_name), Noi_Lap: info.place || '',
    Dai_Dien_Ben_Giao: info.handover_rep || (type === 'hd_van_chuyen' ? prof.representative || '' : ''), Lai_Xe: info.driver_name || '', Lai_Xe_In_Hoa: upper(info.driver_name), SDT_Lai_Xe: phoneFmt(info.driver_phone),
    Ben_Van_Chuyen: upper([info.driver_name, info.driver_phone && phoneFmt(info.driver_phone)].filter(Boolean).join(' - ')) || '..............................................',
    CCCD_Lai_Xe: info.id_no || '', Bien_So_Xe: info.vehicle || '', Ben_B_Van_Chuyen: upper(info.carrier_party || info.driver_name), Dia_Chi_Ben_B: info.carrier_address || '',
    Tinh_Trang_Hang: info.goods_condition || '', So_Ngay_Van_Chuyen: info.transit_days || '04', Can_Nang_Gia_Cuoc: info.freight_note || 'tính theo từng khách hàng',
    Thanh_Toan_Cuoc_Tai: info.pay_at || 'khách nhận hàng', Chung_Tu_Kem_Theo: info.attach || '',
    ...transportValues(info, dt),
    Don_Vi_Mua_Hang: info.cert_buyer || '', Dia_Chi_Don_Vi_Mua: info.cert_address || '', Du_An: info.cert_project || '', Dia_Diem_Du_An: info.cert_site || '', Ket_Luan_Xuat_Xuong: info.cert_result || '',
    Ly_Do_Xuat: `Xuất bán theo đơn hàng ${o.code}${data.d ? `, phiếu giao ${data.d.code}` : ''}`,
    Tong_So_Luong: N(g.reduce((s, l) => s + l.qty, 0)), So_Dong_Hang: N(g.length), Tong_So_Hop: info.box_total || '0',
    Don_Vi_Dong_Goi: type === 'hd_van_chuyen' ? (g.find((l) => l.packUnit)?.packUnit || 'hộp') : packLabel(g),
    Tong_Trong_Luong: tk.kg > 0 ? fmtKg(tk.kg, sep) : '', Tong_Trong_Luong_So: N(Math.round(tk.kg * 10) / 10),
    Ghi_Chu_Trong_Luong: tk.kg > 0 && tk.missing ? ` (chưa gồm ${tk.missing} mặt hàng chưa khai trọng lượng)` : '',
    Tong_Trong_Luong_Kem: tk.kg > 0 ? ` · Tổng trọng lượng: ${fmtKg(tk.kg, sep)}${tk.missing ? ` (chưa gồm ${tk.missing} mặt hàng chưa khai)` : ''}` : '',
  });
  const goods = g.reduce((s, l) => s + l.total, 0);
  if (type === 'yeu_cau_vat') return { v: vatRequest(v, items, data, info, N, goods), items };
  const isInv = type === 'hoa_don'; const perDel = PER_DELIVERY.includes(type) && !!data.d;
  const vat = perDel ? invoiceVat(data, goods) : Number(o.vat_total || 0);
  const ship = perDel ? Number(data.d.shipping_fee || 0) : Math.max(0, Number(o.order_total || 0) - Number(o.goods_total || 0) - vat);
  const disc = perDel ? 0 : Math.max(0, goods - Number(o.goods_total || 0));
  const ret = perDel ? invoiceReturned(data) : Number(o.returned_value || 0);
  // Hóa đơn bán hàng: tiền cọc đã nhận và từng đợt thanh toán bổ sung. Hóa đơn của cả đơn, hoặc hóa đơn duy nhất của đơn thanh toán
  // trên hóa đơn (giao một lần): mọi khoản của đơn; hóa đơn một chuyến của đơn giao nhiều chuyến: chỉ tiền trả cho đúng hóa đơn đó.
  const whole = !perDel || (o.pay_term !== 'don_lon' && Number(o.delivery_count) === 1);
  const money = isInv ? invoiceMoney(data.pays, { whole, deliveryId: data.d?.id }) : null;
  const paid = money ? money.total : Number(o.paid_net || 0);
  const old = isInv ? Number(info.old_debt || 0) : 0;
  const total = goods - disc + old + ship + vat - ret; const due = total - paid;
  const pays = (money?.payments || []).map((p, i, ls) => ({ Nhan_Dot_Thanh_Toan: `${p.amount < 0 ? 'Hoàn tiền' : `Thanh toán đợt ${i + 1}`} (${dmy(p.date)})`,
    Ngay_Dot_Thanh_Toan: dmy(p.date), Tien_Dot_Thanh_Toan: N(p.amount) }));
  Object.assign(v, {
    Tong_Tien_Hang: N(goods), Tong_Tien_Hang_Bang_Chu: moneyWords(goods), Chiet_Khau: disc > 0 ? N(-disc) : '', No_Cu: N(old),
    Ten_VAT: Number(o.vat_rate) > 0 ? `VAT ${fmtNum(o.vat_rate)}%` : '', Tien_VAT: Number(o.vat_rate) > 0 ? N(vat) : '', Phi_Van_Chuyen: N(ship),
    Hang_Tra_Lai: ret > 0 ? N(-ret) : '', Tong_Thanh_Toan: N(total), Nhan_Da_Thanh_Toan: 'Đã thanh toán', Da_Thanh_Toan: N(paid),
    Tien_Coc_Da_Nhan: money?.deposit ? N(money.deposit) : '',
    Con_Thanh_Toan: N(due), Con_Thanh_Toan_Bang_Chu: moneyWords(due),
  });
  return { v, items, pays, due };
}

// Hợp đồng vận chuyển: SĐT hai bên, thời gian vận chuyển (đến ngày trống = từ ngày + số ngày tối đa), điều khoản dựng sẵn
const longDate = (iso) => { const [y, m, d] = String(iso || '').slice(0, 10).split('-'); return y ? `ngày ${d} Tháng ${m} Năm ${y}` : 'ngày ..... Tháng ..... Năm .........'; };
// Đoạn **đậm**, nhãn "Điều …" gạch chân như mẫu HĐVC của xưởng
const termsHtml = (txt, days) => String(txt || '').replace('{days}', esc(days)).split('\n').map((ln) => `<p style="font-size:10.5pt; margin-top:3pt; line-height:1.35">${
  richText(ln).replace(/<strong>(Điều [IVX]+)(:?)<\/strong>/, '<strong><u>$1</u></strong>$2')}</p>`).join('');
function transportValues(info, docDay) {
  const days = String(info.transit_days || '04');
  const from = info.transit_from || docDay; const n = parseInt(days, 10);
  const to = info.transit_to || (from && n > 0 ? addDays(String(from).slice(0, 10), n - 1) : '');
  return {
    SDT_Dai_Dien_Ben_Giao: phoneFmt(info.handover_phone), SDT_Ben_B: phoneFmt(info.carrier_phone), Thu_Van_Chuyen: info.freight_collect || '',
    Ngay_Bat_Dau_Van_Chuyen: longDate(from), Ngay_Giao_Hang: longDate(to),
    Thoi_Gian_Van_Chuyen: `Thời gian vận chuyển từ ${longDate(from)} đến ${longDate(to)}`,
    Dieu_Khoan_Van_Chuyen: { h: termsHtml(DEFAULT_TEXTS.transport_terms, days), block: true },
    Dieu_Khoan_Cuoi_Van_Chuyen: { h: termsHtml(DEFAULT_TEXTS.transport_closing, days), block: true },
  };
}

// Phiếu yêu cầu xuất hóa đơn VAT: dòng hàng theo giá trước thuế (giá trên đơn chưa gồm VAT), thêm dòng cước vận chuyển / chiết khấu
// của đơn nếu có, rồi tính thuế theo thuế suất trên phiếu — đúng các con số kế toán cần gõ vào phần mềm hóa đơn điện tử.
function vatRequest(v, items, data, info, N, goods) {
  const o = data.o; const perDel = !!data.d;
  const vatOrder = perDel ? Number(data.d.vat || 0) : Number(o.vat_total || 0);
  const ship = perDel ? Number(data.d.shipping_fee || 0) : Math.max(0, Number(o.order_total || 0) - Number(o.goods_total || 0) - vatOrder);
  const disc = perDel ? 0 : Math.max(0, goods - Number(o.goods_total || 0));
  const extra = (name, amount) => items.push({ STT: String(items.length + 1), Ma_Hang: '', Ten_Hang: name, Ghi_Chu_Hang: '', Quy_Cach: '', Quy_Cach_Ghi_Chu: '',
    So_Luong: N(1), Don_Vi_Tinh: '', Don_Vi_Tinh_Thuong: '', Don_Gia: N(amount), Thanh_Tien: N(amount), So_Hop: '', Kg_Moi_Hop: '', Trong_Luong: '' });
  if (ship > 0) extra('Cước vận chuyển', ship);
  if (disc > 0) extra('Chiết khấu thương mại', -disc);
  const base = goods + ship - disc;
  const rate = Number(String(info.vat_rate ?? '').replace(',', '.')) || 0;
  const tax = Math.round(base * rate / 100); const total = base + tax;
  return Object.assign(v, {
    Can_Cu_Xuat_HD: `Đơn hàng ${o.code}${perDel ? `, phiếu giao ${data.d.code}` : ''}`,
    Nguoi_Mua_Hang: info.vat_buyer || '', Ten_Don_Vi_Mua: info.vat_unit || '', MST_Mua: info.vat_tax_code || '', Dia_Chi_Mua: info.vat_address || '',
    Email_Nhan_HD: info.vat_email || '', Hinh_Thuc_TT: info.vat_pay_method || '', STK_Mua: info.vat_bank || '', Ghi_Chu_Xuat_HD: info.vat_note || '',
    Cong_Tien_Hang: N(base), Thue_Suat_GTGT: fmtNum(rate, '.'), Tien_Thue_GTGT: N(tax), Tong_Tien_Thanh_Toan_VAT: N(total), Tong_Tien_VAT_Bang_Chu: `${moneyWords(total)}.`,
  });
}

// Căn cứ của bảng gộp nhiều hóa đơn: liệt kê mã khi ít, nhiều thì ghi số hóa đơn và khoảng ngày
function invoiceBasis(invs) {
  if (invs.length <= 4) return `THEO HÓA ĐƠN SỐ: ${invs.map((iv) => iv.code).join(', ')}`;
  const a = dmy(invs[0].date); const b = dmy(invs[invs.length - 1].date);
  return `THEO ${invs.length} HÓA ĐƠN ${a === b ? `NGÀY ${a}` : `TỪ NGÀY ${a} ĐẾN NGÀY ${b}`}`;
}

// ---------- Bảng dựng sẵn ----------
// Mỗi ngày giao một hàng, mỗi mặt hàng một cột (theo thứ tự dòng trong đơn). Gộp nhiều hóa đơn của một khách: mỗi hóa đơn một hàng (ngày và mã hóa đơn).
// Có dòng hàng của đơn: thêm hàng "Số lượng đặt hàng" ở đầu và "Còn phải giao" ở cuối, để khách thấy đã giao bao nhiêu, còn bao nhiêu.
function qtyTable(data, N) {
  const t = qtyFigures(data);
  const val = (q, b = false) => ({ text: q ? N(q) : '', align: 'center', b });
  const body = [];
  if (t.hasOrder) body.push([{ text: 'Số lượng đặt hàng', b: true, align: 'center' }, ...t.cols.map((c) => val(c.ordered, true))]);
  for (const g of t.groups) body.push([{ text: dmy(g.date), sub: g.sub, align: 'center' }, ...t.cols.map((c) => val(g.qty(c.pid)))]);
  body.push([{ text: 'Tổng đã giao', b: true, align: 'center' }, ...t.cols.map((c) => ({ text: N(c.delivered), align: 'center', b: true }))]);
  if (t.hasOrder) body.push([{ text: 'Còn phải giao', b: true, align: 'center' }, ...t.cols.map((c) => ({ text: N(c.remaining), align: 'center', b: true }))]);
  return htmlTable([data.invs ? 'Ngày / Hóa đơn' : 'Ngày', ...t.cols.map((c) => c.name)], body, [90, ...t.cols.map(() => '*')], 11);
}

// Số liệu bảng đối chiếu công nợ: nhóm dòng hàng (đợt giao / hóa đơn), tiền hàng, VAT, cước, hàng trả, các lần thu
function payFigures(data) {
  const add = (f) => data.invs.reduce((s, iv) => s + f(iv), 0);
  if (data.invs) {
    // Ghi thuế suất khi mọi hóa đơn cùng một mức; gộp hóa đơn khác thuế suất (kể cả không VAT) thì chỉ ghi "VAT"
    const rates = [...new Set(data.invs.map((iv) => iv.vat_rate))];
    return {
      groups: data.invs.map((iv) => ({ date: iv.date, sub: iv.code, lines: iv.lines })),
      goods: add((iv) => iv.goods), vat: add((iv) => iv.vat), ship: add((iv) => iv.ship), ret: add((iv) => iv.ret), total: add((iv) => iv.total),
      vatLabel: rates.length === 1 ? (rates[0] ? `VAT ${fmtNum(rates[0])}%` : null) : 'VAT',
      // Đủ mọi hóa đơn của các đơn liên quan: từng phiếu thu theo ngày (không chia vào hóa đơn); chỉ một phần hóa đơn của đơn thì theo từng hóa đơn
      pays: data.wholeOrders ? paysByReceipt(data.pays, data.invs[0]?.date)
        : data.invs.flatMap((iv) => iv.pays.map((p) => ({ date: p.date, label: `${p.label} ${iv.code}`, amount: p.amount }))),
    };
  }
  const o = data.o; const rows = data.allDl || [];
  const groups = [...new Set(rows.map((r) => r.delivery_code))].map((dc) => { const ls = rows.filter((r) => r.delivery_code === dc); return { date: ls[0].delivery_date, lines: ls }; });
  const goods = rows.reduce((s, r) => s + Number(r.revenue), 0);
  const vat = Number(o.vat_net) || 0; const ship = Number(o.ship_billed) || 0; const ret = Number(o.returned_value) || 0;
  const pays = paysByReceipt(data.pays, rows.length ? rows[0].delivery_date : null);
  return { groups, goods, vat, ship, ret, total: goods + vat + ship - ret, vatLabel: Number(o.vat_rate) ? `VAT ${fmtNum(o.vat_rate)}%` : null, pays };
}
// Từng lần khách trả / hoàn tiền theo ngày, mỗi phiếu thu một dòng đủ số tiền (một phiếu trả cho nhiều hóa đơn không bị chia ra).
// Thu trước đợt giao đầu tiên là tiền đặt cọc.
function paysByReceipt(rows, first) {
  const by = new Map();
  for (const p of rows || []) {
    const v = Number(p.signed_amount); if (!v) continue;
    const x = by.get(p.payment_id) || { date: p.pay_date, code: p.code, amount: 0 };
    x.amount += v; by.set(p.payment_id, x);
  }
  return [...by.values()].filter((x) => Math.abs(x.amount) >= 1)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.code).localeCompare(String(b.code)))
    .map((x) => ({ date: x.date, amount: x.amount, label: `${x.amount < 0 ? 'Hoàn tiền' : first && x.date < first ? 'Đặt cọc' : 'Thanh toán'}${x.code ? ` (${x.code})` : ''}` }));
}
// Từng đợt giao / hóa đơn, VAT, các lần thanh toán, còn phải thanh toán và dòng bằng chữ. Không gộp ô theo chiều dọc: STT, ngày / mã hóa đơn
// và tổng của hóa đơn ghi ở dòng đầu mỗi nhóm (ô gộp dọc qua chỗ ngắt trang làm PDF dựng ra một hàng cao cả trang)
const joinOf = (j, n) => (n < 2 ? undefined : j === 0 ? 'b' : j === n - 1 ? 't' : 'tb');
function payTable(data, N, info = {}) {
  if (data.payBase && (info.pay_term || data.payBase.term) === 'don_lon') return progressTable(data, N, info);
  const f = payFigures(data); const body = [];
  f.groups.forEach((g, i) => {
    const sum = g.lines.reduce((s, r) => s + Number(r.revenue), 0);
    g.lines.forEach((l, j) => { const join = joinOf(j, g.lines.length); body.push([
      { text: j ? '' : String(i + 1), align: 'center', join }, j ? { text: '', join } : { text: dmy(g.date), sub: g.sub, align: 'center', join },
      { text: l.product_name }, { text: N(l.qty), align: 'center' }, { text: l.unit, align: 'center' }, { text: N(l.unit_price_net), align: 'right' }, { text: N(l.revenue), align: 'right' },
      { text: j ? '' : N(sum), align: 'right', b: true, join },
    ]); });
  });
  const sumRow = (label, val) => [{ text: '', colSpan: 3 }, null, null, { text: label, colSpan: 4, b: true }, null, null, null, { text: N(val), align: 'right', b: true }];
  const payRow = (left, label, val, b) => [{ text: '', colSpan: 2 }, null, { text: left, align: 'center' }, { text: label, colSpan: 4, b }, null, null, null, { text: N(val), align: 'right', b }];
  body.push(sumRow('TỔNG TIỀN', f.goods));
  if (f.vatLabel) body.push(sumRow(f.vatLabel, f.vat));
  if (f.ship) body.push(sumRow('TIỀN VẬN CHUYỂN', f.ship));
  if (f.ret) body.push(sumRow('HÀNG TRẢ LẠI', -f.ret));
  body.push(sumRow('TỔNG THANH TOÁN (1)', f.total));
  const paid = f.pays.reduce((s, p) => s + p.amount, 0);
  body.push(payRow('', 'ĐÃ THANH TOÁN (2)', paid, true));
  for (const p of f.pays) body.push(payRow(dmy(p.date), p.label, p.amount, false));
  const due = f.total - paid;
  const owe = Math.max(due, 0);
  body.push(payRow('', 'CÒN THANH TOÁN (3) = (1) - (2)', owe, true));
  // Đã trả nhiều hơn tiền hàng đã giao: phần dư là tiền cọc / khách trả trước, không ghi thành số âm phải thanh toán
  if (due < 0) body.push(payRow('', 'TIỀN CỌC / KHÁCH TRẢ TRƯỚC CÒN LẠI', -due, true));
  body.push([{ text: `Bằng chữ: ${moneyWords(owe, false)}.`, colSpan: 8, align: 'center', b: true, i: true }, null, null, null, null, null, null, null]);
  const head = ['STT', data.invs ? 'NGÀY / HÓA ĐƠN' : 'NGÀY GIAO', 'TÊN HÀNG', 'SỐ LƯỢNG', 'ĐVT', 'ĐƠN GIÁ', 'SỐ TIỀN', data.invs ? 'TỔNG THEO HÓA ĐƠN' : 'TỔNG THEO ĐƠN'];
  return { html: htmlTable(head, body, [34, 72, '*', 58, 38, 50, 80, 84], 10, { headBg: '#d9d9d9' }), due: owe };
}

// Biên bản đối chiếu công nợ của đơn thanh toán theo tiến độ giao hàng, lũy kế đến hết ngày chốt (ngày trên biên bản):
// bảng chi tiết hàng giao theo từng hóa đơn (chuyến), rồi phần tổng hợp: tổng giá trị hàng đã giao, tiền vận chuyển (dòng riêng), số tiền đến hạn
// (tỷ lệ % giá trị hàng từng chuyến + tiền vận chuyển), khoản đến hạn bổ sung khi quyết toán, từng khoản khách thực trả (ngày nhận, mã phiếu thu,
// số tiền), tiền cọc cấn trừ (chỉ khi đã nhập), còn phải thanh toán = (1) − (2) − (3) hoặc số khách đã thanh toán dư.
// Tiền cọc đã nhận chỉ vào phép trừ qua khoản cấn trừ. Số dư cọc chưa sử dụng và giá trị hàng đã giao chưa đến hạn chỉ xem trong sổ nội bộ,
// không bao giờ in ra đây.
function progressTable(data, N, info = {}) {
  const base = data.payBase;
  const { st, ratio, cutoff, cur, prev } = progressRound(data, info);
  const W = 8;
  const span = (text, o = {}) => [{ text, colSpan: W, b: true, ...o }, ...Array(W - 1).fill(null)];
  const sumRow = (label, val, o = {}) => [{ text: '', colSpan: 3 }, null, null, { text: label, colSpan: 4, b: true, ...o }, null, null, null, { text: N(val), align: 'right', b: true }];
  const payRow = (left, label, val) => [{ text: '', colSpan: 2 }, null, { text: left, align: 'center' }, { text: label, colSpan: 4 }, null, null, null, { text: N(val), align: 'right' }];
  const body = [];
  for (const t of st.trips) {
    const ls = (data.allDl || []).filter((l) => l.delivery_id === t.id);
    const first = { no: { text: String(t.no), align: 'center' }, day: { text: dmy(t.date), sub: `Chuyến ${t.no} · ${t.code}`, align: 'center' },
      sum: { text: N(t.goods), sub: t.ship ? `+ vận chuyển ${N(t.ship)}` : undefined, align: 'right', b: true } };
    if (!ls.length) body.push([first.no, first.day, { text: '' }, { text: '' }, { text: '' }, { text: '' }, { text: '' }, first.sum]);
    ls.forEach((l, j) => { const join = joinOf(j, ls.length); body.push([{ ...(j ? { text: '' } : first.no), join }, { ...(j ? { text: '' } : first.day), join },
      { text: l.product_name }, { text: N(l.qty), align: 'center' }, { text: l.unit, align: 'center' }, { text: N(l.unit_price_net), align: 'right' }, { text: N(l.revenue), align: 'right' },
      { ...(j ? { text: '' } : first.sum), join }]); });
  }
  if (!st.trips.length) body.push(span('Chưa giao chuyến nào đến ngày chốt', { b: false, i: true, align: 'center' }));
  const vat = Number(data.o?.vat_rate) > 0;
  body.push(sumRow(`TỔNG GIÁ TRỊ HÀNG ĐÃ GIAO${vat ? ' (GỒM VAT)' : ''}`, st.goods));
  if (st.ship) body.push(sumRow('TIỀN VẬN CHUYỂN', st.ship));
  const settle = st.settlements.length > 0;
  body.push(sumRow(`SỐ TIỀN ĐẾN HẠN THEO TIẾN ĐỘ (${fmtNum(ratio)}% GIÁ TRỊ HÀNG${st.ship ? ' + TIỀN VẬN CHUYỂN' : ''})${settle ? '' : ' (1)'}`, st.dueTrips));
  for (const x of st.settlements) body.push(payRow(dmy(x.date), `Khoản đến hạn bổ sung khi quyết toán${x.note ? ` – ${x.note}` : ''}`, x.amount));
  if (settle) body.push(sumRow('TỔNG SỐ TIỀN ĐẾN HẠN (1)', st.due));
  body.push(sumRow('TỔNG TIỀN KHÁCH ĐÃ THANH TOÁN (2)', st.paid));
  for (const p of st.payments) body.push(payRow(dmy(p.date), [p.amount < 0 ? `Hoàn tiền ${p.code}` : p.code, p.ref_no && `mã giao dịch ${p.ref_no}`].filter(Boolean).join(' · '), p.amount));
  if (!st.payments.length) body.push(payRow('', 'Chưa có khoản khách thanh toán đến ngày chốt', 0));
  // Tiền cọc: tổng cọc đã nhận, cấn trừ các đợt trước (nếu có), cấn trừ đợt này (ngày chốt), cọc còn lại
  const showDep = st.deposit > 0 || st.offset > 0;
  if (showDep) {
    body.push(sumRow('TỔNG TIỀN CỌC', st.deposit));
    if (prev) body.push(sumRow('TIỀN CỌC ĐÃ CẤN TRỪ CÁC ĐỢT TRƯỚC (3a)', prev));
    body.push(sumRow(`TIỀN CỌC CẤN TRỪ ĐỢT NÀY ${prev ? '(3b)' : '(3)'}`, cur));
    body.push(sumRow('TIỀN CỌC CÒN LẠI', st.deposit - st.offset));
  }
  const over = st.remaining < 0; const amount = Math.abs(st.remaining);
  body.push(sumRow(over ? 'KHÁCH ĐÃ THANH TOÁN DƯ' : `CÒN PHẢI THANH TOÁN = (1) − (2)${prev ? ' − (3a) − (3b)' : showDep ? ' − (3)' : ''}`, amount));
  body.push(span(`Bằng chữ: ${moneyWords(amount, false)}.`, { align: 'center', i: true }));
  const headInfo = `<p style="font-size:11pt; margin-bottom:4pt">Mã đơn hàng: <strong>${esc(base.order_code)}</strong> · Tổng giá trị đơn hàng: <strong>${N(base.total)} đồng</strong>`
    + ` · Ngày chốt: <strong>${cutoff === '9999-12-31' ? '' : dmy(cutoff)}</strong></p>`;
  const head = ['STT', 'NGÀY / HÓA ĐƠN', 'TÊN HÀNG', 'SỐ LƯỢNG', 'ĐVT', 'ĐƠN GIÁ', 'SỐ TIỀN', 'GIÁ TRỊ HÀNG THEO HÓA ĐƠN'];
  return { html: headInfo + htmlTable(head, body, [34, 72, '*', 58, 38, 50, 80, 84], 10, { headBg: '#d9d9d9' }), due: over ? 0 : amount };
}
function quoteTable(q, N) {
  const b = q.body || { groups: [] }; const mosaic = q.template === 'mosaic'; const showNorm = !mosaic && b.show_norm;
  const head = ['STT', 'Tên sản phẩm', 'Quy cách', 'Hình ảnh', 'Khối lượng', ...(showNorm ? ['Định mức'] : []), ...(mosaic ? [] : ['Số lượng']), 'ĐVT', mosaic ? 'Giá bán' : 'Đơn giá', 'Thành tiền'];
  const widths = [22, '*', 78, 44, 46, ...(showNorm ? [54] : []), ...(mosaic ? [] : [44]), 26, 52, 62];
  // m2 → m², m3 → m³; định mức ghi kèm đơn vị (vd. 42 viên/m²) để người đọc hiểu là bao nhiêu cái trên một đơn vị khối lượng
  const mu = (u) => String(u || '').replace(/^m2$/i, 'm²').replace(/^m3$/i, 'm³');
  const normText = (l) => (l.norm ? `${N(l.norm)}${l.unit ? ` ${l.unit}` : ''}${l.measure_unit ? `/${mu(l.measure_unit)}` : ''}` : '');
  const n = head.length; const multi = b.groups.filter((g) => g.lines.length).length > 1 || b.groups[0]?.name;
  const roman = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X']; const rows = [];
  b.groups.forEach((g, gi) => {
    if (multi) {
      const sum = g.lines.reduce((s, l) => s + l.amount, 0);
      rows.push([{ text: roman[gi] || String(gi + 1), align: 'center', b: true }, { text: g.name || '', sub: g.note || undefined, colSpan: n - 2, b: true }, { text: N(sum), align: 'right', b: true }]);
    }
    g.lines.forEach((l, i) => rows.push([{ text: String(i + 1), align: 'center' }, { text: l.name, sub: l.note || undefined }, { text: specText(l.spec) },
      l.image && /^data:image\//.test(l.image) ? { h: `<img src="${l.image}" style="width:50px">`, align: 'center' } : { text: '' },
      { text: l.measure ? `${N(l.measure)} ${mu(l.measure_unit)}` : (mosaic ? N(l.qty) : ''), align: 'center' }, ...(showNorm ? [{ text: normText(l), align: 'center' }] : []),
      ...(mosaic ? [] : [{ text: N(l.qty), align: 'right' }]), { text: l.unit || '', align: 'center' }, { text: N(l.price), align: 'right' }, { text: N(l.amount), align: 'right' }]));
  });
  const total = (label, val, bold) => [{ text: label, colSpan: n - 1, align: 'right', b: bold }, { text: N(val), align: 'right', b: bold }];
  if (b.ship?.amount) rows.push(total(`Vận chuyển (${N(b.ship.qty)} ${b.ship.unit} × ${N(b.ship.price)})`, b.ship.amount));
  rows.push(total('Tổng tiền', b.goods + (b.ship?.amount || 0), true));
  if (b.vat_mode === 'them') rows.push(total(`VAT ${fmtNum(b.vat_rate)}%`, b.vat));
  rows.push(total('Tổng thanh toán', b.total, true));
  return htmlTable(head, rows, widths, 8.5);
}
function quoteTerms(terms) {
  const lines = String(terms).split('\n').map((ln) => `<p style="font-size:9.5pt; line-height:1.25${/^\s/.test(ln) ? '; margin-left:10pt' : ''}">${richText(ln.trim()) || '&nbsp;'}</p>`);
  return `<p style="font-size:10pt; margin-top:8pt; margin-bottom:2pt"><strong>LƯU Ý:</strong></p>${lines.join('')}`;
}

// ---------- Dữ liệu mẫu cho trình sửa mẫu ----------
const SAMPLE_PRODS = {
  p1: { id: 'p1', units_per_pack: 140, pack_unit: 'hộp', unit_weight: 2.1 },
  p2: { id: 'p2', units_per_pack: 100, pack_unit: 'hộp', unit_weight: 1.6 },
  p3: { id: 'p3', units_per_pack: null, pack_unit: 'hộp', unit_weight: null },
};
export function sampleData(type) {
  const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
  if (type === 'phieu_thu') return { kind: 'payment', p: { id: 's', code: 'PT000123', direction: 'thu', amount: 13800000, pay_date: today, party_name: 'Anh Hòa', kind_label: 'Thu tiền khách hàng', allocations: [{ doc_code: 'HD000456' }], note: '', voided: false }, party: { address: 'Số 10, Phổ Quang, Tân Bình, TP.HCM' }, info: {} };
  if (type === 'bao_gia') return { kind: 'quote', info: {}, q: { id: 's', code: 'BG000045', customer_name: 'Anh Hòa', address: 'Số 10, Phổ Quang, Tân Bình, TP.HCM', site: 'Biệt thự Thảo Điền, TP Thủ Đức', quote_date: today, template: 'ngoi', profile_id: null,
    body: { groups: [{ name: 'Ngói lợp', note: '', lines: [{ name: 'Ngói âm 80 men lam', spec: '80 x 230 mm', note: 'Men lam cổ', measure: 120, measure_unit: 'm²', norm: 42, qty: 5040, unit: 'viên', price: 12000, amount: 60480000 },
      { name: 'Ngói dương 80 men lam', spec: '80 x 230 mm', note: '', measure: 120, measure_unit: 'm²', norm: 42, qty: 5040, unit: 'viên', price: 12000, amount: 60480000 }] }],
    vat_mode: 'them', vat_rate: 8, ship: { qty: 0, unit: 'tấn', price: 0, amount: 0 }, terms: '- Giá đã bao gồm vận chuyển tới chân công trình.\n- Thời gian sản xuất: 30 ngày kể từ khi đặt cọc.', show_norm: true, goods: 120960000, vat: 9676800, total: 130636800 } } };
  const o = { id: 's', code: 'HD000456', customer_name: 'Anh Hòa', customer_phone: '0987654321', customer_address: 'Số 10, Phổ Quang, Tân Bình, TP.HCM', order_date: today, last_delivery_date: today,
    goods_total: 15040000, order_total: 15840000, vat_total: 0, vat_rate: 0, delivered_value: 15840000, paid_net: 2000000, returned_value: 0, note: 'Giao giờ hành chính', vat_net: 0, ship_billed: 800000 };
  const lines = [
    { id: 'l1', product_id: 'p1', sku: 'NA80-ML', product_name: 'Ngói âm 80 men lam', unit: 'Viên', eff_qty: 600, unit_price: 12000, discount_pct: 0, line_total: 7200000, unit_conv: 1, note: '' },
    { id: 'l2', product_id: 'p2', sku: 'ND80-ML', product_name: 'Ngói dương 80 men lam', unit: 'Viên', eff_qty: 560, unit_price: 14000, discount_pct: 0, line_total: 7840000, unit_conv: 1, note: 'Chọn màu đều' },
  ];
  const base = { kind: 'order', o, lines, dels: [], d: null, dlines: null, cust: { code: 'KH000123', address: o.customer_address, balance: 13840000 }, prods: SAMPLE_PRODS,
    pays: [{ payment_id: 's1', code: 'PT000101', pay_date: today, purpose: 'coc', signed_amount: 2000000 }],
    orderInfo: {}, delInfo: null, k: null, allDl: null, kInfo: {}, driver: { name: 'Nguyễn An Giang', phone: '0977937690', plate: '29C-123.45', id_no: '001088012345' } };
  if (['de_nghi_tam_ung', 'doi_chieu_sl', 'doi_chieu_tt', 'de_nghi_tt'].includes(type)) {
    const dl = (code, date, pid, name, qty, price) => ({ delivery_code: code, delivery_date: date, product_id: pid, product_name: name, qty, unit: 'Viên', unit_price_net: price, revenue: qty * price });
    return { ...base, kind: 'contract', k: { id: 's', code: 'HĐ-045/2026', sign_date: today, advance_amount: 4752000, advance_note: '30% giá trị hợp đồng', reconciled_at: today, profile_id: null },
      allDl: [dl('GH0001', '2026-11-02', 'p1', 'Ngói âm 80 men lam', 300, 12000), dl('GH0001', '2026-11-02', 'p2', 'Ngói dương 80 men lam', 280, 14000), dl('GH0002', '2026-11-09', 'p1', 'Ngói âm 80 men lam', 300, 12000), dl('GH0002', '2026-11-09', 'p2', 'Ngói dương 80 men lam', 280, 14000)],
      pays: [{ pay_date: '2026-10-28', signed_amount: 2000000 }] };
  }
  return base;
}
