// Kiểm thử báo giá đồ thờ: bảng giá dùng chung Hàng hóa, quyền từng thao tác, bản nháp riêng, trùng mã báo giá, ảnh, sao lưu / khôi phục — chạy: node test/altar.test.js
import { freshDb, makeApi, suite, finish } from './harness.js';
import { mediaFile } from '../src/domain/altar.js';

const { G, C, E } = suite();
freshDb();
const api = makeApi();
const owner = await api.user('chu@gomsu.vn');
api.as(owner);
const books = await api.call('bootstrap');
const VG = books.find((b) => b.short_name === 'VG').id;
const TH = books.find((b) => b.short_name === 'TH').id;
const ov = await api.call('admin_overview');
const role = (n) => ov.roles.find((r) => r.name === n).id;
const sale = await api.user('ban@gomsu.vn');
const sale2 = await api.user('ban2@gomsu.vn');
const viewer = await api.user('xem@gomsu.vn');
for (const [u, r] of [[sale, 'Nhân viên bán hàng'], [sale2, 'Nhân viên bán hàng'], [viewer, 'Chỉ xem']]) {
  await api.call('admin_save_user', { id: u, books: { [VG]: { access: 'staff', role_id: role(r) } } });
}
const load = (u) => api.as(u).call('altar_load', { book_id: VG });
const tx = (u, ops, extra = {}) => api.as(u).call('altar_tx', { book_id: VG, ops, ...extra });

G('Bảng giá đồ thờ = Hàng hóa');
const row = (sku, name, color, price1, extra = {}) => ({ sku, name, category: 'Bát hương rồng', pattern: 'Phúc Liên Hoa', size: 'H:17cm', color, unit: 'chiếc', price1, price2: price1 / 2, ...extra });
await api.as(owner).call('import_products', { book_id: VG, rows: [row('TYC027', 'Bát hương rồng kĩ Ø18', 'Men lam', 550000), row('TYC028', 'Bát hương rồng kĩ Ø18', 'Lam vàng kim', 1850000),
  row('TYC029', 'Bát hương rồng kĩ Ø16', 'Men lam', 500000), row('DV1', 'Phí lắp đặt', '', 100000, { product_type: 'dich_vu' })] });
let data = await load(owner);
C('Giá sỉ (mức giá 2) chỉ gửi cho người có quyền xem giá sỉ', [data.wholesale?.TYC027, (await load(sale)).wholesale], [275000, undefined]);
await E('Nhân viên không tải được PDF giá sỉ', () => api.as(sale).call('altar_wholesale_pdf', { book_id: VG, name: 'si-men-lam.pdf' }), 'giá sỉ');
C('Chủ sổ tải được PDF giá sỉ', (await api.as(owner).call('altar_wholesale_pdf', { book_id: VG, name: 'si-men-lam.pdf' })).data.length > 1000, true);
C('Bảng giá là hàng hóa của sổ, trừ dịch vụ', data.products.map((p) => p.code), ['TYC027', 'TYC028', 'TYC029']);
C('Tên có cỡ ở cuối được tách thành tên gọn + cỡ, giá là mức giá 1, dòng men là màu sắc / men',
  (({ group, name, size, glaze, unit, price, active }) => ({ group, name, size, glaze, unit, price, active }))(data.products[0]),
  { group: 'Bát hương rồng', name: 'Bát hương rồng kĩ', size: 'Ø18', glaze: 'Men lam', unit: 'chiếc', price: 550000, active: true });
C('Sổ khác không thấy hàng của sổ Vũ Gia', (await api.as(owner).call('altar_load', { book_id: TH })).products.length, 0);
C('Quản lý sổ có mọi quyền', data.can, { edit: true, prices: true, owner: true, wholesale: true });

G('Quyền');
C('Nhân viên bán hàng: lập báo giá, không sửa bảng giá', (await load(sale)).can, { edit: true, prices: false, owner: false, wholesale: false });
C('Chỉ xem: chỉ xem', (await load(viewer)).can, { edit: false, prices: false, owner: false, wholesale: false });
await E('Người ngoài sổ không mở được', () => api.as(sale).call('altar_load', { book_id: TH }), 'không có quyền');
const p0 = data.products.find((p) => p.code === 'TYC027');
const hh = async (sku) => (await api.as(owner).q('products', VG, [['sku', 'eq', sku]]))[0];
await E('Nhân viên bán hàng không đổi được giá', () => tx(sale, [{ op: 'put', store: 'products', obj: { ...p0, price: 1 } }]), 'Sửa bảng giá đồ thờ');
await E('Nhân viên bán hàng không xóa được sản phẩm', () => tx(sale, [{ op: 'del', store: 'products', key: p0.code }]), 'Sửa bảng giá đồ thờ');
await tx(sale, [{ op: 'put', store: 'images', obj: { id: 'img_1', type: 'image/png', w: 1, h: 1, data: 'data:image/png;base64,iVBORw0KGgo=' } },
  { op: 'put', store: 'products', obj: { ...p0, image: 'img_1', updatedAt: 'x' } }]);
C('Nhân viên bán hàng được thay ảnh sản phẩm', (await load(owner)).products.find((p) => p.code === p0.code).image, 'img_1');
C('Đọc lại được ảnh', (await api.as(viewer).call('altar_image', { book_id: VG, id: 'img_1' })).data, 'data:image/png;base64,iVBORw0KGgo=');
G('Kho ảnh cho bot');
const PNG = 'data:image/png;base64,iVBORw0KGgo=';
await tx(sale, [{ op: 'put', store: 'images', obj: { id: 'img_line', type: 'image/png', w: 1, h: 1, data: PNG } }, { op: 'put', store: 'kv', obj: { k: 'line:Men lam|Bát hương rồng', v: { image: 'img_line', images: ['img_line', 'img_line2'] } } },
  { op: 'put', store: 'images', obj: { id: 'img_line2', type: 'image/png', w: 1, h: 1, data: PNG } }]);
await tx(sale, [{ op: 'put', store: 'images', obj: { id: 'img_ban_tho', type: 'image/png', w: 1, h: 1, data: PNG } }]);
C('Ảnh dòng sản phẩm tải về cùng dữ liệu', (await load(viewer)).kv.find((x) => x.k === 'line:Men lam|Bát hương rồng')?.v, { image: 'img_line', images: ['img_line', 'img_line2'] });
await E('Chỉ xem không gắn được ảnh dòng', () => tx(viewer, [{ op: 'put', store: 'kv', obj: { k: 'line:Men lam|X', v: { image: 'img_line' } } }]), 'Tạo / sửa mẫu ban thờ');
const media = await api.as(viewer).call('altar_media', { book_id: VG });
const mline = media.lines.find((l) => l.glaze === 'Men lam' && l.group === 'Bát hương rồng');
C('Kho ảnh: dòng có nhiều ảnh, ảnh đầu là ảnh chính, mỗi ảnh có đường dẫn công khai', [mline.image, mline.images.map((i) => i.id)], [{ id: 'img_line', url: `/api/media/${VG}/img_line` }, ['img_line', 'img_line2']]);
C('Kho ảnh: mã có ảnh riêng dùng ảnh riêng, mã chưa có dùng ảnh dòng',
  mline.products.map((p) => [p.code, p.image?.id ?? null, p.photo?.id]), [['TYC027', 'img_1', 'img_1'], ['TYC029', null, 'img_line']]);
C('Kho ảnh lọc theo từ khóa không dấu', (await api.as(viewer).call('altar_media', { book_id: VG, q: 'bat huong ronG', glaze: 'men lam' })).lines.length, 1);
C('Đường dẫn công khai trả ảnh đang gắn vào sản phẩm / dòng', [mediaFile(VG, 'img_1')?.type, mediaFile(VG, 'img_line')?.type, mediaFile(VG, 'img_line2')?.type], ['image/png', 'image/png', 'image/png']);
C('Ảnh không gắn vào sản phẩm (ảnh ban thờ) hoặc sổ khác thì không phục vụ', [mediaFile(VG, 'img_ban_tho'), mediaFile(TH, 'img_1'), mediaFile(VG, 'khong_co')], [null, null, null]);
const p29 = (await load(owner)).products.find((p) => p.code === 'TYC029');
await tx(sale, [{ op: 'put', store: 'images', obj: { id: 'img_a', type: 'image/png', w: 1, h: 1, data: PNG } }, { op: 'put', store: 'images', obj: { id: 'img_b', type: 'image/png', w: 1, h: 1, data: PNG } },
  { op: 'put', store: 'products', obj: { ...p29, image: 'img_b', images: ['img_b', 'img_a'], updatedAt: 'x' } }]);
C('Mã có nhiều ảnh: danh mục ảnh trả đủ, ảnh đầu là ảnh chính', (({ image, images, photos }) => [image.id, images.map((i) => i.id), photos.map((i) => i.id)])((await api.as(viewer).call('altar_media', { book_id: VG })).lines.find((l) => l.group === 'Bát hương rồng' && l.glaze === 'Men lam').products.find((x) => x.code === 'TYC029')), ['img_b', ['img_b', 'img_a'], ['img_b', 'img_a']]);
C('Ảnh thứ hai của mã cũng có đường dẫn công khai', mediaFile(VG, 'img_a')?.type, 'image/png');
await tx(sale, [{ op: 'put', store: 'products', obj: { ...p29, image: null, images: [], updatedAt: 'x' } }, { op: 'del', store: 'images', key: 'img_a' }, { op: 'del', store: 'images', key: 'img_b' }]);
await tx(sale, [{ op: 'del', store: 'kv', key: 'line:Men lam|Bát hương rồng' }, { op: 'del', store: 'images', key: 'img_line' }, { op: 'del', store: 'images', key: 'img_line2' }, { op: 'del', store: 'images', key: 'img_ban_tho' }]);
C('Bỏ ảnh dòng thì đường dẫn công khai ngừng phục vụ', mediaFile(VG, 'img_line'), null);
await tx(owner, [{ op: 'put', store: 'products', obj: { ...p0, image: 'img_1', price: 25000000 } }]);
C('Quản lý sổ đổi được giá', (await load(sale)).products.find((p) => p.code === p0.code).price, 25000000);
C('Đổi giá ở bảng giá đồ thờ là đổi giá lẻ trong Hàng hóa, giữ các mức giá khác', [(await hh('TYC027')).price1, (await hh('TYC027')).price2], [25000000, 275000]);
await tx(owner, [{ op: 'put', store: 'products', obj: { ...p0, image: 'img_1', price: 25000000, name: 'Bát hương rồng', pattern: 'Rồng', group: 'Bát hương', ord: 3 } }]);
data = await load(owner);
C('Tên gọn, họa tiết, nhóm, thứ tự chỉ đổi trên báo giá, tên hàng hóa giữ nguyên',
  [data.products[0].name, data.products[0].group, data.products[0].ord, (await hh('TYC027')).name, (await hh('TYC027')).category], ['Bát hương rồng', 'Bát hương', 3, 'Bát hương rồng kĩ Ø18', 'Bát hương rồng']);
await api.as(owner).call('save_product', { ...(await hh('TYC029')), book_id: VG, price1: 520000 });
C('Sửa giá trong Hàng hóa thì bảng giá đồ thờ thấy ngay', (await load(owner)).products.find((p) => p.code === 'TYC029').price, 520000);
await tx(owner, [{ op: 'put', store: 'products', obj: { code: 'MOI-01', group: 'Chóe', name: 'Chóe thờ sen', size: 'S3', glaze: 'Men lam', unit: 'chiếc', price: 150000, active: true } }]);
C('Thêm sản phẩm ở bảng giá đồ thờ là thêm hàng hóa', (({ name, category, size, color, price1, unit }) => ({ name, category, size, color, price1, unit }))(await hh('MOI-01')),
  { name: 'Chóe thờ sen S3', category: 'Chóe', size: 'S3', color: 'Men lam', price1: 150000, unit: 'chiếc' });
await tx(owner, [{ op: 'put', store: 'products', obj: { ...(await load(owner)).products.find((p) => p.code === 'MOI-01'), active: false } }]);
C('Ngừng dùng ở bảng giá là ngừng bán trong Hàng hóa', !!(await hh('MOI-01')).active, false);
await tx(owner, [{ op: 'del', store: 'products', key: 'MOI-01' }]);
C('Xóa sản phẩm chưa có giao dịch thì xóa khỏi Hàng hóa', await hh('MOI-01'), undefined);
const cus = (await api.as(owner).call('save_party', { book_id: VG, type: 'kh', name: 'Khách thử' })).id;
await api.as(owner).call('save_sales_order', { book_id: VG, customer_id: cus, status: 'xac_nhan', lines: [{ product_id: (await hh('TYC028')).id, qty: 1, unit_price: 1850000 }] });
await E('Sản phẩm đã lên đơn bán thì không xóa được, chỉ ngừng dùng', () => tx(owner, [{ op: 'del', store: 'products', key: 'TYC028' }]), 'không xóa được');
const rec = (id, code, extra = {}) => ({ id, kind: 'quote', quoteCode: code, name: 'Bộ thử', items: [{ code: p0.code, qty: 1, price: 25000000 }], updatedAt: '2026-12-01', ...extra });
await E('Chỉ xem không lưu được báo giá', () => tx(viewer, [{ op: 'put', store: 'records', obj: rec('q_v', 'BG261201-009') }]), 'Tạo / sửa mẫu ban thờ');
await E('Chỉ xem không ghi được thiết lập chung', () => tx(viewer, [{ op: 'put', store: 'kv', obj: { k: 'meta', v: {} } }]), 'Tạo / sửa mẫu ban thờ');
await E('Nhân viên không thay được toàn bộ dữ liệu', () => tx(sale, [{ op: 'clear', store: 'records' }], { confirm: true }), 'Quản lý sổ');
await E('Nhân viên không xuất được bản sao lưu', () => api.as(sale).call('altar_export', { book_id: VG }), 'Quản lý sổ');

G('Bản nháp riêng từng người');
await tx(viewer, [{ op: 'put', store: 'kv', obj: { k: 'draft', v: { draft: { name: 'nháp của người xem' } } } }]);
await tx(sale, [{ op: 'put', store: 'kv', obj: { k: 'draft', v: { draft: { name: 'nháp của bán hàng' } } } }]);
C('Người xem thấy nháp của mình', (await load(viewer)).kv.find((x) => x.k === 'draft').v.draft.name, 'nháp của người xem');
C('Bán hàng thấy nháp của mình', (await load(sale)).kv.find((x) => x.k === 'draft').v.draft.name, 'nháp của bán hàng');
C('Quản lý sổ chưa có nháp', (await load(owner)).kv.some((x) => x.k === 'draft'), false);

G('Lập báo giá, người lập, trùng mã');
let r = await tx(sale, [{ op: 'put', store: 'records', obj: rec('q_1', 'BG261201-001') }]);
C('Ghi người lập', r.stamps.q_1.createdBy.id, sale);
r = await tx(sale2, [{ op: 'put', store: 'records', obj: rec('q_2', 'BG261201-001') }]);
C('Báo giá mới trùng mã tự lấy số kế tiếp', r.stamps.q_2.quoteCode, 'BG261201-002');
await E('Sửa báo giá sang mã đã có thì chặn', () => tx(sale2, [{ op: 'put', store: 'records', obj: rec('q_2', 'BG261201-001') }]), 'đã có ở báo giá khác');
r = await tx(owner, [{ op: 'put', store: 'records', obj: rec('q_1', 'BG261201-001', { note: 'sửa' }) }]);
C('Sửa: giữ người lập, đổi người sửa cuối', [r.stamps.q_1.createdBy.id, r.stamps.q_1.updatedBy.id], [sale, owner]);
r = await tx(sale2, [{ op: 'put', store: 'records', obj: rec('q_1', 'BG261201-001', { note: 'sửa', items: [] }) }], {});
r = await tx(sale, [{ op: 'put', store: 'records', obj: (await load(sale)).records.find((x) => x.id === 'q_1'), auto: true }]);
C('Ghi tự động (giá theo bảng giá) không đổi người sửa cuối', r.stamps.q_1.updatedBy.id, sale2);
await tx(sale, [{ op: 'del', store: 'records', key: 'q_2' }]);
C('Xóa báo giá', (await load(sale)).records.map((x) => x.id), ['q_1']);
await tx(owner, [{ op: 'put', store: 'records', obj: rec('q_3', 'BG261201-003', { items: [{ code: 'x', glaze: 'Men lam thường' }] }) }]);
C('Đổi tên dòng men cũ khi ghi', (await load(owner)).records.find((x) => x.id === 'q_3').items[0].glaze, 'Men lam');

G('Sao lưu và khôi phục');
const backup = await api.as(owner).call('altar_export', { book_id: VG });
C('Bản sao lưu đủ các kho', [backup.app, backup.products.length, backup.records.length, backup.images.length], ['gom-vu-gia-bao-gia', 3, 2, 1]);
await E('Thay toàn bộ cần xác nhận', () => tx(owner, [{ op: 'clear', store: 'records' }]), 'xác nhận');
const ops = ['kv', 'products', 'records', 'images'].map((s) => ({ op: 'clear', store: s }));
await tx(owner, [...ops, { op: 'put', store: 'products', obj: { ...backup.products[0], price: 1, name: 'Tên cũ' } }, { op: 'put', store: 'products', obj: { code: 'CU-01', name: 'Mã cũ', price: 5 } },
  { op: 'put', store: 'records', obj: rec('q_9', 'BG261201-001', { createdBy: { id: 'cu', name: 'Bản cũ' } }) }], { confirm: true });
data = await load(owner);
C('Thay toàn bộ: mẫu / báo giá theo file, bảng giá vẫn là Hàng hóa', [data.products.map((p) => p.code), data.records.map((x) => x.id)], [['TYC027', 'TYC028', 'TYC029'], ['q_9']]);
C('Khôi phục chỉ thay phần hiển thị, không đổi giá hay thêm mã trong Hàng hóa',
  [data.products[0].name, data.products[0].price, data.products[1].name, await hh('CU-01')], ['Tên cũ', 25000000, 'Bát hương rồng kĩ', undefined]);
C('Khôi phục giữ người lập trong file', data.records[0].createdBy.name, 'Bản cũ');
C('Khôi phục không xóa nháp của người khác', (await load(sale)).kv.find((x) => x.k === 'draft').v.draft.name, 'nháp của bán hàng');
C('Khôi phục xóa ảnh cũ', await api.as(owner).call('altar_image', { book_id: VG, id: 'img_1' }), null);

const aq = await api.as(sale).call('altar_quotes', { book_id: VG });
C('Danh sách báo giá đồ thờ cho trang Báo giá: tính tổng theo giá Hàng hóa', aq.map((x) => [x.id, x.code, x.total, x.count]), [['q_9', 'BG261201-001', 25000000, 1]]);

finish('Báo giá đồ thờ');
