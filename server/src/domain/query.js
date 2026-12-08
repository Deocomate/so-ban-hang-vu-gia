// Đọc dữ liệu chung: p = {view, book_id, filters:[[cột, phép, giá trị]...], order:'cột desc', limit}
import { ctx, fail, all, one, json, outRows } from '../lib/context.js';
import { requirePerm, isOwner, bookSettings, hasBusiness, can } from './access.js';

// view → quyền cần có ('' = thành viên có quyền nghiệp vụ; 'nv' = như '' hoặc có quyền chấm công)
const VIEWS = {
  products: '', price_books: '', price_book_items: '', customers: '', suppliers: '', sales_orders: 'xem_ban_hang', sales_order_lines: 'xem_ban_hang', deliveries: 'xem_ban_hang', order_invoices: 'xem_ban_hang', delivery_lines: 'xem_ban_hang', sales_returns: 'xem_ban_hang',
  stock_moves: '', adjustments: '', productions: '', bom_items: '', employees: 'nv', shifts: 'nv', work_schedules: 'nv', timesheets: 'quan_ly_luong', commission_tables: 'quan_ly_luong', paysheets: 'quan_ly_luong', paysheet_lines: 'quan_ly_luong', opening_debts: '', doc_payments: '', order_adjustments: 'xem_ban_hang', purchase_orders: 'xem_nhap_hang', purchase_order_lines: 'xem_nhap_hang', receipts: 'xem_nhap_hang',
  supplier_returns: 'xem_nhap_hang', funds: '', drivers: '', driver_trips: 'xem_ban_hang', quotes: 'xem_ban_hang', contracts: 'xem_ban_hang', attachments: '', tax_invoices: 'xem_bao_cao', payments: 'xem_thu_chi', open_docs: '', expenses: 'xem_chi_phi', expense_recurring: 'xem_chi_phi', members: 'nv', audit: 'owner', order_events: 'xem_ban_hang', shipments: 'xem_ban_hang', bank_txns: 'xem_thu_chi',
};
const BOOL_COLS = new Set(['is_kit', 'active', 'is_low', 'voided', 'restock', 'is_late', 'is_final', 'has_problem', 'assigned', 'order_cancelled', 'sell_direct', 'in_effect']);
const IDENT = /^[a-z_][a-z0-9_]*$/;

// Giá trị lọc: 'true'/'false' cho cột đúng/sai → 1/0; chuỗi số chuẩn → số (so được cả với cột tính toán)
function value(col, v) {
  if (v == null) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'number') return v;
  const s = String(v);
  if (BOOL_COLS.has(col) && (s === 'true' || s === 'false')) return s === 'true' ? 1 : 0;
  if (/^-?\d+(\.\d+)?$/.test(s) && String(Number(s)) === s) return Number(s);
  return s;
}

// Giới hạn theo thiết lập: nhân viên chỉ thấy hàng thuộc nhóm hàng được giao, khách mình phụ trách
export function scope(v, b, where, args) {
  if (isOwner(b) || !ctx.uid) return;
  const s = bookSettings(b);
  if (v === 'products' && s.category_perm) {
    const cats = json(one(`select categories from book_members where book_id = ? and user_id = ?`, b, ctx.uid)?.categories, []);
    if (cats.length) { where.push(`category in (${cats.map(() => '?').join(', ')})`); args.push(...cats); }
  }
  if (v === 'customers' && s.customer_owner && s.customer_owner_only) {
    where.push(`exists (select 1 from json_each(owner_ids) where value = ?)`); args.push(ctx.uid);
  }
}

export function q(p) {
  const v = p.view;
  if (!Object.hasOwn(VIEWS, v)) fail(`Không có bảng dữ liệu "${v ?? ''}"`);
  const need = VIEWS[v];
  if (need === '' || need === 'nv') {
    requirePerm(p.book_id, null);
    // Tài khoản chỉ chấm công / lương không xem hàng hóa, khách hàng, nhà cung cấp, kho…
    if (!hasBusiness(p.book_id) && !(need === 'nv' && can(p.book_id, 'quan_ly_luong'))) fail('Tài khoản của bạn chưa được cấp quyền xem mục này', 403);
    if (v === 'members' && !can(p.book_id, 'quan_ly_luong')) fail('Chỉ người quản lý lương xem được danh sách tài khoản', 403);
  } else requirePerm(p.book_id, need);
  const where = ['book_id = ?']; const args = [p.book_id];
  scope(v, p.book_id, where, args);
  for (const f of p.filters || []) {
    const [col, op0, raw] = f; const op = op0 || 'eq';
    if (!IDENT.test(String(col))) fail('Cột không hợp lệ');
    const c = `"${col}"`;
    switch (op) {
      case 'eq': where.push(`${c} = ?`); args.push(value(col, raw)); break;
      case 'neq': where.push(`${c} is not ?`); args.push(value(col, raw)); break;
      case 'gte': where.push(`${c} >= ?`); args.push(value(col, raw)); break;
      case 'lte': where.push(`${c} <= ?`); args.push(value(col, raw)); break;
      case 'gt': where.push(`${c} > ?`); args.push(value(col, raw)); break;
      case 'lt': where.push(`${c} < ?`); args.push(value(col, raw)); break;
      case 'in': {
        const arr = Array.isArray(raw) ? raw : [];
        where.push(arr.length ? `${c} in (${arr.map(() => '?').join(', ')})` : '0');
        args.push(...arr.map((x) => value(col, x)));
        break;
      }
      case 'is_null': where.push(`${c} is null`); break;
      case 'not_null': where.push(`${c} is not null`); break;
      case 'ilike': where.push(`vi_lower(${c}) like ?`); args.push('%' + String(raw ?? '').toLowerCase() + '%'); break;
      default: fail('Phép lọc không hợp lệ');
    }
  }
  let order = '';
  if (p.order && String(p.order).trim()) {
    const [col, dir] = String(p.order).trim().split(/\s+/);
    if (!IDENT.test(col)) fail('Cột sắp xếp không hợp lệ');
    order = ` order by "${col}" ${String(dir || '').toLowerCase() === 'desc' ? 'desc' : 'asc'} nulls last`;
  }
  const lim = Math.min(Number.isFinite(Number(p.limit)) && p.limit != null ? Math.trunc(Number(p.limit)) : 2000, 10000);
  const rows = outRows(all(`select * from v_${v} where ${where.join(' and ')}${order} limit ${lim}`, ...args));
  // Ảnh đầy đủ (vài chục KB mỗi ảnh) chỉ trả khi xem một hàng hóa theo id; danh sách dùng ảnh đại diện thu nhỏ image_url
  if (v === 'products' && !(p.filters || []).some(([col, op]) => col === 'id' && (op || 'eq') === 'eq')) for (const r of rows) delete r.images;
  // Chỉ xem giá lẻ: người không bán / nhập hàng / sửa danh mục / xem báo cáo / xem giá sỉ không nhận các mức giá 2–5
  if (v === 'products' && !['ban_hang', 'danh_muc', 'them_hang_hoa', 'nhap_hang', 'xem_bao_cao', 'xem_gia_si_do_tho'].some((k) => can(p.book_id, k))) {
    for (const r of rows) { r.price2 = r.price3 = r.price4 = r.price5 = null; if (Array.isArray(r.units)) r.units = r.units.map((u) => ({ ...u, prices: (u.prices || []).slice(0, 1) })); }
  }
  return rows;
}
