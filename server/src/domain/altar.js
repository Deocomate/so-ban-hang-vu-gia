// Báo giá đồ thờ (trước là ứng dụng báo giá riêng của Gốm Vũ Gia): bảng giá đồ thờ, mẫu ban thờ, báo giá khách hàng, ảnh.
// Bảng giá đồ thờ chính là danh mục Hàng hóa của sổ: mã (SKU), đơn giá (mức giá 1), ĐVT, dòng men (Màu sắc / men), đang bán / ngừng bán
// đọc và ghi thẳng vào bảng products, nên bán hàng, kho, doanh thu và báo giá dùng chung một danh mục. Kho 'products' trong altar_docs chỉ
// giữ phần hiển thị riêng của báo giá theo mã: nhóm, tên gọn, họa tiết, kích thước, ghi chú, thứ tự, ảnh (thiếu thì lấy từ Hàng hóa).
// Giao diện ở web/src/altar gửi các thao tác ghi theo nhóm (altar_tx); máy chủ kiểm quyền từng thao tác và ghi trong một giao dịch.
//   Xem, xuất file: xem_do_tho · Lưu mẫu / báo giá, ảnh ban thờ: do_tho · Sửa bảng giá: gia_do_tho · Thay toàn bộ dữ liệu: Quản lý sổ.
import fs from 'node:fs';
import { ctx, fail, one, all, run, insert, uuid, nowIso } from '../lib/context.js';
import { requirePerm, can } from './access.js';
import { productInUse } from './catalog.js';
import { permLabel } from '../lib/labels.js';

// Kho của giao diện → tên trường khóa của tài liệu trong kho đó
const STORES = { kv: 'k', products: 'code', records: 'id', images: 'id' };
// Tên dòng men cũ được đổi sang tên mới (khách dễ hiểu lầm chữ "thường"): áp dụng cho mọi lần ghi, kể cả nạp bản sao lưu cũ
const GLAZE_RENAMES = [['Men lam thường', 'Men lam']].map(([a, b]) => [JSON.stringify(a), JSON.stringify(b)]);
const BACKUP_APP = 'gom-vu-gia-bao-gia';

const draftKey = () => `draft:${ctx.uid}`;
const deny = (perm) => fail(`Bạn chưa được cấp quyền: ${permLabel(perm)}`, 403);
const renameGlazes = (text) => GLAZE_RENAMES.reduce((t, [a, b]) => t.split(a).join(b), text);

function rights(book) {
  requirePerm(book, 'xem_do_tho');
  return { edit: can(book, 'do_tho'), prices: can(book, 'gia_do_tho'), owner: can(book, 'owner'), wholesale: can(book, 'xem_gia_si_do_tho') };
}
const userName = (book) => one(`select coalesce(u.name, m.display_name, u.email) as n from users u
  left join book_members m on m.user_id = u.id and m.book_id = ? where u.id = ?`, book, ctx.uid)?.n || '';

function docGet(book, store, k) {
  const r = one(`select v from altar_docs where book_id = ? and store = ? and k = ?`, book, store, k);
  return r ? JSON.parse(r.v) : null;
}
function docPut(book, store, k, obj, now = nowIso()) {
  run(`insert into altar_docs (book_id, store, k, v, updated_by, updated_at) values (?, ?, ?, ?, ?, ?)
    on conflict (book_id, store, k) do update set v = excluded.v, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
  book, store, k, renameGlazes(JSON.stringify(obj)), ctx.uid, now);
}

// ---------- Bảng giá = Hàng hóa ----------
const VIEW_KEYS = ['group', 'name', 'pattern', 'size', 'note', 'ord', 'image', 'images'];
const pickView = (o) => Object.fromEntries(VIEW_KEYS.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));
// Tên hàng hóa kết thúc bằng cỡ (Ø30, H57, S1 (H35)…): tách ra để báo giá gom các cỡ của cùng một sản phẩm vào một thẻ
const SIZE_TAIL = /^(.+?)\s+((?:Ø|D|H|S)\s?\d+(?:[.,]\d+)?(?:\s*\([^)]*\))?)$/i;
function defaultView(p) {
  const m = SIZE_TAIL.exec(p.name.trim());
  return { group: p.category || '', name: m ? m[1] : p.name, pattern: p.pattern || '', size: m ? m[2] : p.size || '', note: p.note || '' };
}
// Danh sách ảnh theo thứ tự (ảnh đầu là ảnh chính); dữ liệu cũ chỉ có một ảnh (trường image)
const viewImages = (v) => (v?.images?.length ? v.images : v?.image ? [v.image] : []);
const asAltar = (p, view) => ({
  code: p.sku, ...defaultView(p), ...view, glaze: p.color || '', unit: p.unit, price: p.price1 > 0 ? p.price1 : null,
  active: !!p.active, ord: view?.ord ?? null, image: view?.image ?? null, images: viewImages(view), createdAt: p.created_at, updatedAt: p.updated_at,
});
const PRODUCT_COLS = `id, sku, name, category, pattern, size, color, unit, price1, active, note, created_at, updated_at`;
function altarProducts(book) {
  const views = new Map(all(`select k, v from altar_docs where book_id = ? and store = 'products'`, book).map((r) => [r.k.toLowerCase(), JSON.parse(r.v)]));
  return all(`select ${PRODUCT_COLS} from products where book_id = ? and product_type <> 'dich_vu' order by sku`, book)
    .map((p) => asAltar(p, views.get(p.sku.toLowerCase())));
}
const productBySku = (book, code) => one(`select ${PRODUCT_COLS} from products where book_id = ? and lower(sku) = lower(?)`, book, code);
function altarProduct(book, code) {
  const p = productBySku(book, code);
  return p ? asAltar(p, docGet(book, 'products', p.sku)) : null;
}

// Ghi một sản phẩm từ bảng giá đồ thờ: phần dùng chung vào Hàng hóa (thêm mới nếu chưa có mã), phần hiển thị vào altar_docs
function putProduct(book, obj, now) {
  const ex = productBySku(book, obj.code);
  const price = obj.price == null || obj.price === '' ? 0 : Number(obj.price);
  if (!Number.isFinite(price) || price < 0) fail(`Đơn giá của ${obj.code} không hợp lệ`);
  const unit = String(obj.unit ?? '').trim() || ex?.unit || 'Cái';
  const color = String(obj.glaze ?? '').trim() || null;
  const active = obj.active === false ? 0 : 1;
  let code = obj.code;
  if (ex) {
    code = ex.sku;
    if (ex.price1 !== price || ex.unit !== unit || (ex.color || null) !== color || ex.active !== active) {
      run(`update products set price1 = ?, unit = ?, color = ?, active = ?, updated_at = ? where id = ?`, price, unit, color, active, now, ex.id);
    }
  } else {
    const name = [obj.name, obj.size].map((x) => String(x ?? '').trim()).filter(Boolean).join(' ');
    if (!name) fail(`Thiếu tên sản phẩm ${obj.code}`);
    insert('products', { id: uuid(), book_id: book, sku: code, name, category: obj.group || null, pattern: obj.pattern || null, size: obj.size || null,
      color, unit, price1: price, active, note: obj.note || null, created_at: now, updated_at: now });
  }
  docPut(book, 'products', code, pickView(obj), now);
}
function deleteProduct(book, code) {
  const ex = productBySku(book, code);
  if (ex && productInUse(ex.id)) fail(`${ex.sku} đã có giao dịch bán hàng / kho trong Hàng hóa — không xóa được. Hãy dùng "Ngừng dùng".`);
  if (ex) run(`delete from products where id = ?`, ex.id);
  run(`delete from altar_docs where book_id = ? and store = 'products' and lower(k) = lower(?)`, book, code);
}

// ---------- Đọc ----------
// Toàn bộ dữ liệu để mở ứng dụng (trừ ảnh, tải riêng từng ảnh) + quyền của người đang dùng. Bản nháp là của riêng người đó.
export function altar_load(p) {
  const b = p.book_id;
  const can = rights(b);
  const out = { can, user: userName(b), kv: [], products: altarProducts(b), records: [] };
  // Giá sỉ (mức giá 2 trong Hàng hóa): chỉ gửi cho người có quyền xem giá sỉ đồ thờ
  if (can.wholesale) out.wholesale = Object.fromEntries(all(`select sku, price2 from products where book_id = ? and price2 > 0`, b).map((r) => [r.sku, r.price2]));
  for (const d of all(`select store, k, v from altar_docs where book_id = ? and store in ('kv', 'records') order by k`, b)) {
    if (d.store === 'kv' && d.k.startsWith('draft:') && d.k !== draftKey()) continue;
    out[d.store].push(JSON.parse(d.v));
  }
  return out;
}

const imageOut = (r) => ({ ...JSON.parse(r.meta), id: r.id, data: `data:${JSON.parse(r.meta).type || 'application/octet-stream'};base64,${r.data.toString('base64')}` });
export function altar_image(p) {
  rights(p.book_id);
  const r = one(`select id, meta, data from altar_images where book_id = ? and id = ?`, p.book_id, String(p.id ?? ''));
  return r ? imageOut(r) : null;
}

// ---------- Kho ảnh sản phẩm (cho giao diện và bot chăm sóc khách) ----------
// Ảnh gắn ở hai cấp, mỗi nơi nhiều ảnh (ảnh đầu là ảnh chính): ảnh của TỪNG MÃ (images / image trong phần hiển thị của sản phẩm) và ảnh của DÒNG SẢN PHẨM (nhóm hàng
// theo từng dòng men, lưu ở kv với khóa "line:<dòng men>|<nhóm>", giá trị {image, images}). Mã chưa có ảnh riêng thì lấy ảnh dòng. Mỗi ảnh có đường dẫn công khai cố định
// /api/media/<mã sổ>/<mã ảnh> (chỉ phục vụ ảnh đang gắn vào sản phẩm hoặc dòng sản phẩm), để bot đưa thẳng cho khách.
const LINE_PREFIX = 'line:';
const plain = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').toLowerCase();
const mediaPath = (book, id) => `/api/media/${book}/${encodeURIComponent(id)}`;
const imageRef = (book, id) => (id ? { id, url: mediaPath(book, id) } : null);
// p: {glaze?, group?, q?} lọc theo dòng men / nhóm / từ khóa (không phân biệt hoa thường, dấu)
export function altar_media(p) {
  const b = p.book_id;
  requirePerm(b, 'xem_do_tho');
  const covers = new Map(all(`select k, v from altar_docs where book_id = ? and store = 'kv' and k like 'line:%'`, b).map((r) => [r.k, viewImages(JSON.parse(r.v).v)]));
  const refs = (ids) => (ids || []).map((id) => imageRef(b, id));
  const fg = plain(p.glaze); const fp = plain(p.group); const fq = plain(p.q);
  const lines = new Map();
  for (const x of altarProducts(b)) {
    if (!x.active) continue;
    const group = x.group || 'Khác'; const glaze = x.glaze || '';
    if ((fg && plain(glaze) !== fg) || (fp && plain(group) !== fp)) continue;
    if (fq && !plain([glaze, group, x.name, x.size, x.code].join(' ')).includes(fq)) continue;
    const key = `${LINE_PREFIX}${glaze}|${x.group || ''}`;
    if (!lines.has(key)) {
      const own = covers.get(key) || [];
      lines.set(key, { key, glaze, group, image: refs(own)[0] ?? null, images: refs(own), products: [] });
    }
    const line = lines.get(key);
    const shown = x.images.length ? x.images : covers.get(key) || [];
    line.products.push({ code: x.code, name: x.name, size: x.size, unit: x.unit, price: x.price, image: refs(x.images)[0] ?? null, images: refs(x.images), photo: refs(shown)[0] ?? null, photos: refs(shown) });
  }
  return { lines: [...lines.values()].sort((a, c) => a.glaze.localeCompare(c.glaze, 'vi') || a.group.localeCompare(c.group, 'vi')) };
}
// Ảnh cho đường dẫn công khai: chỉ ảnh đang gắn vào sản phẩm hoặc dòng sản phẩm (ảnh ban thờ của báo giá khách không lộ ra ngoài)
export function mediaFile(book, id) {
  const used = one(`select 1 from altar_docs where book_id = ? and ((store = 'products' and json_extract(v, '$.image') = ?
      or exists (select 1 from json_each(v, '$.images') where value = ?))
    or (store = 'kv' and k like 'line:%' and (json_extract(v, '$.v.image') = ?
      or exists (select 1 from json_each(v, '$.v.images') where value = ?))))`, book, id, id, id, id);
  const r = used && one(`select meta, data from altar_images where book_id = ? and id = ?`, book, id);
  const type = r && JSON.parse(r.meta).type;
  return type && /^image\/(jpeg|png|webp|gif)$/.test(type) ? { type, data: r.data } : null;
}

// File PDF bảng giá sỉ (server/src/assets/bang-gia-si): không để công khai, chỉ người có quyền xem giá sỉ tải được
const WHOLESALE_PDFS = ['si-men-lam.pdf', 'si-lam-ve-vang.pdf', 'si-hoang-tho.pdf', 'si-hoang-tho-ve-vang.pdf', 'si-men-ran.pdf'];
export function altar_wholesale_pdf(p) {
  if (!rights(p.book_id).wholesale) deny('xem_gia_si_do_tho');
  const name = String(p.name || '');
  if (!WHOLESALE_PDFS.includes(name)) fail('Không có file bảng giá này', 404);
  return { name, data: fs.readFileSync(new URL(`../assets/bang-gia-si/${name}`, import.meta.url)).toString('base64') };
}

// Bản sao lưu đầy đủ (cùng định dạng file .json của ứng dụng cũ, nạp lại được bằng Khôi phục)
export function altar_export(p) {
  const b = p.book_id;
  if (!rights(b).owner) deny('owner');
  const { kv, products, records } = altar_load(p);
  const images = all(`select id, meta, data from altar_images where book_id = ? order by id`, b).map(imageOut);
  return { app: BACKUP_APP, format: 1, workspace: 'real', exportedAt: nowIso(), kv, products, records, images };
}

// ---------- Ghi ----------
// Quyền cần cho một thao tác. Người chỉ có quyền lập báo giá vẫn được thay ảnh sản phẩm (khi tự sắp ảnh ban thờ), không đổi gì khác của sản phẩm.
const sameExceptImage = (a, b) => {
  const keys = (o) => Object.keys(o).filter((k) => k !== 'image' && k !== 'images' && k !== 'updatedAt').sort();
  const ka = keys(a); const kb = keys(b);
  return ka.length === kb.length && ka.every((k, i) => k === kb[i] && JSON.stringify(a[k]) === JSON.stringify(b[k]));
};
function checkOp(r, book, store, key, obj) {
  if (store === 'kv') { if (key !== 'draft' && !r.edit) deny('do_tho'); return; }
  if (store === 'records' || store === 'images') { if (!r.edit) deny('do_tho'); return; }
  if (r.prices) return;
  const cur = obj && altarProduct(book, key);
  if (!(r.edit && cur && sameExceptImage(cur, obj))) deny('gia_do_tho');
}

// Mã báo giá không được trùng giữa các báo giá. Báo giá mới mà mã tự sinh vừa bị người khác dùng: lấy số kế tiếp trong ngày.
function uniqueQuoteCode(book, rec, isNew) {
  if (rec.kind !== 'quote' || !rec.quoteCode) return rec;
  const taken = (c) => !!one(`select 1 from altar_docs where book_id = ? and store = 'records' and k <> ?
    and json_extract(v, '$.kind') = 'quote' and json_extract(v, '$.quoteCode') = ?`, book, rec.id, c);
  if (!taken(rec.quoteCode)) return rec;
  const m = /^(BG\d{6}-)(\d+)$/.exec(rec.quoteCode);
  if (!isNew || !m) fail(`Mã báo giá ${rec.quoteCode} đã có ở báo giá khác — đổi mã khác rồi lưu lại`, 409);
  let n = Number(m[2]); let code;
  do { code = m[1] + String(++n).padStart(3, '0'); } while (taken(code));
  return { ...rec, quoteCode: code };
}

function putImage(book, obj) {
  const m = /^data:[^;,]*;base64,(.*)$/s.exec(typeof obj.data === 'string' ? obj.data : '');
  if (!m) fail('Ảnh không đúng định dạng');
  const { data, ...meta } = obj;
  run(`insert into altar_images (book_id, id, meta, data) values (?, ?, ?, ?)
    on conflict (book_id, id) do update set meta = excluded.meta, data = excluded.data`, book, obj.id, JSON.stringify(meta), Buffer.from(m[1], 'base64'));
}

function clearStore(book, store) {
  if (store === 'images') run(`delete from altar_images where book_id = ?`, book);
  // Bản nháp của người khác giữ nguyên
  else if (store === 'kv') run(`delete from altar_docs where book_id = ? and store = 'kv' and (k not like 'draft:%' or k = ?)`, book, draftKey());
  else run(`delete from altar_docs where book_id = ? and store = ?`, book, store);
}

// ops: [{op: 'put', store, obj} | {op: 'del', store, key} | {op: 'clear', store}], ghi tất cả hoặc không ghi gì.
// op.auto: ghi tự động (đơn giá theo bảng giá mới), không tính là người đang dùng sửa bản ghi.
// Trả về phần máy chủ đặt cho từng bản ghi (người lập, người sửa, mã báo giá nếu phải đổi) để giao diện cập nhật theo.
export function altar_tx(p) {
  const b = p.book_id;
  const r = rights(b);
  if (!Array.isArray(p.ops)) fail('Thiếu danh sách thao tác');
  const restoring = p.ops.some((o) => o?.op === 'clear');
  if (restoring && !r.owner) deny('owner');
  if (restoring && p.confirm !== true) fail('Thay thế dữ liệu cần xác nhận');
  const me = { id: ctx.uid, name: userName(b) };
  const now = nowIso();
  const stamps = {};
  for (const o of p.ops) {
    if (!o || typeof o !== 'object' || !Object.hasOwn(STORES, o.store)) fail('Thao tác không hợp lệ');
    const { op, store } = o;
    if (op === 'clear') { clearStore(b, store); continue; }
    if (op === 'del') {
      if (typeof o.key !== 'string' || !o.key) fail('Thiếu khóa cần xóa');
      checkOp(r, b, store, o.key, null);
      if (store === 'products' && !restoring) deleteProduct(b, o.key);
      else if (store === 'images') run(`delete from altar_images where book_id = ? and id = ?`, b, o.key);
      else run(`delete from altar_docs where book_id = ? and store = ? and k = ?`, b, store, store === 'kv' && o.key === 'draft' ? draftKey() : o.key);
      continue;
    }
    if (op !== 'put') fail('Thao tác không hợp lệ');
    const obj = o.obj;
    const key = obj && typeof obj === 'object' && !Array.isArray(obj) ? obj[STORES[store]] : null;
    if (typeof key !== 'string' || !key) fail(`Thiếu khóa "${STORES[store]}" khi ghi vào ${store}`);
    checkOp(r, b, store, key, obj);
    if (store === 'images') { putImage(b, obj); continue; }
    if (store === 'kv' && key === 'draft') { docPut(b, 'kv', draftKey(), obj, now); continue; }
    // Khôi phục bản sao lưu chỉ thay phần hiển thị của bảng giá, không đổi giá hay thêm mã trong Hàng hóa
    if (store === 'products') { if (restoring) docPut(b, 'products', key, pickView(obj), now); else putProduct(b, obj, now); continue; }
    let val = obj;
    if (store === 'records' && !restoring) {
      const prev = docGet(b, 'records', key);
      val = uniqueQuoteCode(b, { ...obj, createdBy: prev?.createdBy || obj.createdBy || me, updatedBy: o.auto ? prev?.updatedBy || obj.updatedBy || null : me }, !prev);
      stamps[key] = { createdBy: val.createdBy, updatedBy: val.updatedBy, quoteCode: val.quoteCode };
    }
    docPut(b, store, key, val, now);
  }
  return { ok: true, stamps };
}

// Danh sách báo giá đồ thờ cho trang Đơn hàng → Báo giá (nằm chung với báo giá ngói / gốm). Tổng tiền tính như giao diện đồ thờ:
// đơn giá theo Hàng hóa hiện tại, trừ dòng đã sửa giá tay; giảm giá theo % hoặc số tiền, cộng phí vận chuyển / lắp đặt / khác.
export function altar_quotes(p) {
  const b = p.book_id;
  requirePerm(b, 'xem_do_tho');
  const price = new Map(altarProducts(b).map((x) => [x.code, x.price]));
  return all(`select v from altar_docs where book_id = ? and store = 'records'`, b).map((d) => JSON.parse(d.v)).filter((r) => r.kind === 'quote').map((r) => {
    let subtotal = 0, missing = 0, count = 0;
    for (const l of r.items || []) {
      const q = Number.isInteger(l.qty) && l.qty > 0 ? l.qty : 0;
      const v = !l.manual && price.has(l.code) ? price.get(l.code) : l.price;
      count += q;
      if (v == null) missing++; else subtotal += v * q;
    }
    const disc = r.discount || {};
    let discount = disc.mode === 'percent' ? Math.round(subtotal * Math.min(Math.max(Number(disc.value) || 0, 0), 100) / 100)
      : disc.mode === 'amount' ? Math.max(0, Math.round(Number(disc.value) || 0)) : 0;
    discount = Math.min(discount, subtotal);
    const total = subtotal - discount + (r.shipping || 0) + (r.install || 0) + (r.otherFee || 0);
    return { id: r.id, code: r.quoteCode || '', quote_date: r.quoteDate || (r.createdAt || '').slice(0, 10), customer_name: r.customer?.name || '',
      phone: r.customer?.phone || '', address: r.customer?.address || '', name: r.name || '', lines: (r.items || []).length, count, total, missing,
      valid_until: r.validUntil || '', created_at: r.createdAt || '' };
  });
}
