// Kiểm thử báo giá đồ thờ: bảng giá gốc, quyền từng thao tác, bản nháp riêng, trùng mã báo giá, ảnh, sao lưu / khôi phục — chạy: node test/altar.test.js
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { freshDb, makeApi, suite, finish } from './harness.js';
import { callService } from '../src/domain/rpc.js';
import { syncAltarPriceList } from '../src/domain/altar.js';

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

G('Bảng giá gốc');
C('Lần đầu nạp cả bảng giá cho sổ Vũ Gia', callService(() => syncAltarPriceList()), ['Gốm Vũ Gia: nạp bảng giá đồ thờ 673 mã']);
C('Khởi động lại với cùng file: không làm gì', callService(() => syncAltarPriceList()), []);
let data = await load(owner);
C('Có 673 sản phẩm', data.products.length, 673);
C('Sổ khác không có bảng giá đồ thờ', (await api.as(owner).call('altar_load', { book_id: TH })).products.length, 0);
C('Quản lý sổ có mọi quyền', data.can, { edit: true, prices: true, owner: true });

G('Quyền');
C('Nhân viên bán hàng: lập báo giá, không sửa bảng giá', (await load(sale)).can, { edit: true, prices: false, owner: false });
C('Chỉ xem: chỉ xem', (await load(viewer)).can, { edit: false, prices: false, owner: false });
await E('Người ngoài sổ không mở được', () => api.as(sale).call('altar_load', { book_id: TH }), 'không có quyền');
const p0 = data.products.find((p) => p.code === 'DH01-H57-ML');
await E('Nhân viên bán hàng không đổi được giá', () => tx(sale, [{ op: 'put', store: 'products', obj: { ...p0, price: 1 } }]), 'Sửa bảng giá đồ thờ');
await E('Nhân viên bán hàng không xóa được sản phẩm', () => tx(sale, [{ op: 'del', store: 'products', key: p0.code }]), 'Sửa bảng giá đồ thờ');
await tx(sale, [{ op: 'put', store: 'images', obj: { id: 'img_1', type: 'image/png', w: 1, h: 1, data: 'data:image/png;base64,iVBORw0KGgo=' } },
  { op: 'put', store: 'products', obj: { ...p0, image: 'img_1', updatedAt: 'x' } }]);
C('Nhân viên bán hàng được thay ảnh sản phẩm', (await load(owner)).products.find((p) => p.code === p0.code).image, 'img_1');
C('Đọc lại được ảnh', (await api.as(viewer).call('altar_image', { book_id: VG, id: 'img_1' })).data, 'data:image/png;base64,iVBORw0KGgo=');
await tx(owner, [{ op: 'put', store: 'products', obj: { ...p0, image: 'img_1', price: 25000000 } }]);
C('Quản lý sổ đổi được giá', (await load(sale)).products.find((p) => p.code === p0.code).price, 25000000);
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
C('Bản sao lưu đủ các kho', [backup.app, backup.products.length, backup.records.length, backup.images.length], ['gom-vu-gia-bao-gia', 673, 2, 1]);
await E('Thay toàn bộ cần xác nhận', () => tx(owner, [{ op: 'clear', store: 'records' }]), 'xác nhận');
const ops = ['kv', 'products', 'records', 'images'].map((s) => ({ op: 'clear', store: s }));
await tx(owner, [...ops, { op: 'put', store: 'products', obj: backup.products[0] }, { op: 'put', store: 'records', obj: rec('q_9', 'BG261201-001', { createdBy: { id: 'cu', name: 'Bản cũ' } }) }], { confirm: true });
data = await load(owner);
C('Thay toàn bộ: chỉ còn dữ liệu trong file', [data.products.length, data.records.map((x) => x.id)], [1, ['q_9']]);
C('Khôi phục giữ người lập trong file', data.records[0].createdBy.name, 'Bản cũ');
C('Khôi phục không xóa nháp của người khác', (await load(sale)).kv.find((x) => x.k === 'draft').v.draft.name, 'nháp của bán hàng');
C('Khôi phục xóa ảnh cũ', await api.as(owner).call('altar_image', { book_id: VG, id: 'img_1' }), null);

G('Cập nhật giá theo file mới');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'altar-'));
const file = path.join(dir, 'list.json');
const base = JSON.parse(fs.readFileSync(new URL('../src/domain/altar-price-list.json', import.meta.url))).variants.slice(0, 3);
await tx(owner, [{ op: 'clear', store: 'products' }], { confirm: true });
fs.writeFileSync(file, JSON.stringify({ variants: base }));
callService(() => syncAltarPriceList(file));
await tx(owner, [{ op: 'put', store: 'products', obj: { ...(await load(owner)).products.find((p) => p.code === base[0].code), price: 111 } }]);
fs.writeFileSync(file, JSON.stringify({ variants: [...base, { ...base[0], code: 'MOI-1' }] }));
C('File chỉ thêm mã: thêm mã mới, giữ giá đã sửa', callService(() => syncAltarPriceList(file)), ['Gốm Vũ Gia: cập nhật bảng giá đồ thờ, đổi giá 0 mã, thêm 1 mã']);
C('Giá sửa tay còn nguyên', (await load(owner)).products.find((p) => p.code === base[0].code).price, 111);
fs.writeFileSync(file, JSON.stringify({ variants: [{ ...base[0], price: 222 }, ...base.slice(1)] }));
callService(() => syncAltarPriceList(file));
C('File đổi giá mã đó: theo giá mới của file', (await load(owner)).products.find((p) => p.code === base[0].code).price, 222);
fs.rmSync(dir, { recursive: true, force: true });

finish('Báo giá đồ thờ');
