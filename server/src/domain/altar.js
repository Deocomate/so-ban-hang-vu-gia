// Báo giá đồ thờ (trước là ứng dụng báo giá riêng của Gốm Vũ Gia): bảng giá đồ thờ, mẫu ban thờ, báo giá khách hàng, ảnh.
// Giao diện ở web/src/altar gửi các thao tác ghi theo nhóm (altar_tx); máy chủ kiểm quyền từng thao tác và ghi trong một giao dịch.
//   Xem, xuất file: xem_do_tho · Lưu mẫu / báo giá, ảnh ban thờ: do_tho · Sửa bảng giá: gia_do_tho · Thay toàn bộ dữ liệu: Quản lý sổ.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { ctx, fail, one, all, run, nowIso } from '../lib/context.js';
import { requirePerm, can } from './access.js';
import { permLabel } from '../lib/labels.js';

// Kho của giao diện → tên trường khóa của tài liệu trong kho đó
const STORES = { kv: 'k', products: 'code', records: 'id', images: 'id' };
// Tên dòng men cũ được đổi sang tên mới (khách dễ hiểu lầm chữ "thường"): áp dụng cho mọi lần ghi, kể cả nạp bản sao lưu cũ
const GLAZE_RENAMES = [['Men lam thường', 'Men lam']].map(([a, b]) => [JSON.stringify(a), JSON.stringify(b)]);
const PRICE_FILE = new URL('./altar-price-list.json', import.meta.url);
const BACKUP_APP = 'gom-vu-gia-bao-gia';

const draftKey = () => `draft:${ctx.uid}`;
const deny = (perm) => fail(`Bạn chưa được cấp quyền: ${permLabel(perm)}`, 403);
const renameGlazes = (text) => GLAZE_RENAMES.reduce((t, [a, b]) => t.split(a).join(b), text);

function rights(book) {
  requirePerm(book, 'xem_do_tho');
  return { edit: can(book, 'do_tho'), prices: can(book, 'gia_do_tho'), owner: can(book, 'owner') };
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

// ---------- Đọc ----------
// Toàn bộ dữ liệu để mở ứng dụng (trừ ảnh, tải riêng từng ảnh) + quyền của người đang dùng. Bản nháp là của riêng người đó.
export function altar_load(p) {
  const b = p.book_id;
  const can = rights(b);
  // Sổ Vũ Gia tạo sau lần khởi động gần nhất: nạp bảng giá gốc ngay lần mở đầu tiên
  if (!docGet(b, 'sys', 'price_file_sha') && one(`select 1 from books where id = ? and short_name = 'VG'`, b)) syncAltarPriceList();
  const out = { can, user: userName(b), kv: [], products: [], records: [] };
  for (const d of all(`select store, k, v from altar_docs where book_id = ? and store in ('kv', 'products', 'records') order by k`, b)) {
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
  const keys = (o) => Object.keys(o).filter((k) => k !== 'image' && k !== 'updatedAt').sort();
  const ka = keys(a); const kb = keys(b);
  return ka.length === kb.length && ka.every((k, i) => k === kb[i] && JSON.stringify(a[k]) === JSON.stringify(b[k]));
};
function checkOp(r, book, store, key, obj) {
  if (store === 'kv') { if (key !== 'draft' && !r.edit) deny('do_tho'); return; }
  if (store === 'records' || store === 'images') { if (!r.edit) deny('do_tho'); return; }
  if (r.prices) return;
  const cur = obj && docGet(book, 'products', key);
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
      if (store === 'images') run(`delete from altar_images where book_id = ? and id = ?`, b, o.key);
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

// ---------- Bảng giá gốc đóng kèm bản phát hành ----------
// Khi khởi động, nếu altar-price-list.json khác lần trước thì cập nhật bảng giá đồ thờ của sổ Vũ Gia theo mã sản phẩm:
// kho trống thì nạp cả bảng; mã chưa có thì thêm; mã đã có chỉ đổi giá khi giá của mã đó trong file khác file đã áp dụng lần trước
// (nên giá sửa trong ứng dụng không bị ghi đè khi file chỉ thêm sản phẩm; ô giá trống trong file thì giữ giá cũ). Không xóa gì.
// Mỗi phiên bản file chỉ áp dụng một lần.
export function syncAltarPriceList(file = PRICE_FILE) {
  if (!fs.existsSync(file)) return [];
  const raw = fs.readFileSync(file);
  const sha = crypto.createHash('sha256').update(raw).digest('hex');
  const variants = JSON.parse(raw.toString('utf8')).variants;
  const msgs = [];
  for (const { id: b, name } of all(`select id, name from books where short_name = 'VG' order by created_at`)) {
    if (docGet(b, 'sys', 'price_file_sha') === sha) continue;
    const empty = !one(`select 1 from altar_docs where book_id = ? and store = 'products' limit 1`, b);
    const prev = docGet(b, 'sys', 'price_file_prices');
    const now = nowIso();
    let added = 0; let changed = 0;
    for (const v of variants) {
      const cur = docGet(b, 'products', v.code);
      if (!cur) { docPut(b, 'products', v.code, { ...v, image: null, createdAt: now, updatedAt: now }, now); added++; }
      else if (v.price != null && cur.price !== v.price && prev && (prev[v.code] ?? -1) !== v.price) {
        docPut(b, 'products', v.code, { ...cur, price: v.price, updatedAt: now }, now); changed++;
      }
    }
    docPut(b, 'sys', 'price_file_sha', sha, now);
    docPut(b, 'sys', 'price_file_prices', Object.fromEntries(variants.map((v) => [v.code, v.price])), now);
    msgs.push(empty ? `${name}: nạp bảng giá đồ thờ ${added} mã` : `${name}: cập nhật bảng giá đồ thờ, đổi giá ${changed} mã, thêm ${added} mã`);
  }
  return msgs;
}
