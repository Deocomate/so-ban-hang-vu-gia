// Nhân viên: hồ sơ, chấm công theo ngày, doanh thu chung của cả nhóm, bảng lương.
// Lương = lương tháng ÷ ngày công chuẩn × số công (nghỉ có phép có lương vẫn tính công)
// + % doanh thu chung của nhóm (doanh thu đơn bán đã giao, trừ đơn đánh dấu không tính thưởng, cộng phần nhập tay) + hỗ trợ ăn trưa. Chốt bảng lương sinh khoản chi phí
// "Lương" cho từng người (nhóm Nhân sự), trả lương bằng phiếu chi gắn vào khoản đó như mọi chi phí khác.
import { ctx, fail, one, all, run, insert, uuid, nowIso, num, nz, trimNz, rnd, asDate, today, json } from '../lib/context.js';
import { requirePerm, can, isOwner, newMasterCode, nextCode, bookSettings, checkDate } from './access.js';
import { insertExpense } from './cash.js';
import { setMembership } from './books.js';
import { inviteUser, resendInvite } from '../lib/auth.js';
import { config } from '../config.js';

// lunch_rate: hỗ trợ ăn trưa mỗi ngày đi làm (đủ công hoặc nửa ngày, có tick ăn trưa); 0 = không hỗ trợ
const STAFF_DEFAULTS = { std_days: 26, lunch_rate: 0 };
export const staffSettings = (b) => ({ ...STAFF_DEFAULTS, ...(bookSettings(b).staff_settings || {}) });

const money0 = (v, label) => { const n = num(v) ?? 0; if (n < 0) fail(`${label} không được âm`); return rnd(n); };

// ---------- HỒ SƠ NHÂN VIÊN ----------
// Lương đã thỏa thuận theo tháng, chia theo công: {type: 'ngay_cong', rate, std_days, revenue_pct, lunch, lunch_rate}
function cleanPay(p = {}) {
  const type = 'ngay_cong';
  const pct = num(p.revenue_pct) ?? 0;
  if (pct < 0 || pct > 100) fail('% doanh thu phải từ 0 đến 100');
  const out = {
    type, rate: money0(p.rate, 'Mức lương'), std_days: num(p.std_days) || null, revenue_pct: rnd(pct, 2),
    // Ăn trưa: mặc định hưởng theo mức chung; lunch_rate riêng (để trống = theo mức chung)
    lunch: p.lunch !== false, lunch_rate: num(p.lunch_rate) == null || p.lunch_rate === '' ? null : money0(p.lunch_rate, 'Mức ăn trưa'),
  };
  if (out.std_days != null && (out.std_days <= 0 || out.std_days > 31)) fail('Ngày công chuẩn từ 1 đến 31');
  return out;
}

export function save_employee(p) {
  const b = p.book_id;
  requirePerm(b, 'quan_ly_luong');
  const name = trimNz(p.name);
  if (!name) fail('Nhập tên nhân viên');
  let id = nz(p.id);
  const pay = cleanPay(p.pay);
  let uid = nz(p.user_id); let invited = false;
  // Chưa có tài khoản: nhập email → dùng tài khoản có sẵn (thêm vào sổ, không quyền nghiệp vụ) hoặc tạo mới và gửi thư mời đặt mật khẩu
  if (!uid && trimNz(p.email)) ({ uid, invited } = accountForEmployee(b, trimNz(p.email), name, nz(p.phone)));
  if (!uid) fail('Nhập email nhân viên');
  if (uid && !one(`select 1 from book_members where book_id = ? and user_id = ?`, b, uid)) fail('Tài khoản không thuộc sổ này');
  const other = uid && one(`select name from employees where book_id = ? and user_id = ? and id is not ?`, b, uid, id);
  if (other) fail(`Tài khoản này đã gắn với nhân viên "${other.name}"`);
  // Mã nhân viên không nhập tay: có tài khoản thì là email đăng nhập (email vốn duy nhất), chưa có thì tự sinh NV…; sửa hồ sơ không tài khoản thì giữ mã cũ
  let code = uid ? one(`select lower(email) e from users where id = ?`, uid)?.e || null : null;
  if (!code && !id) code = newMasterCode(b, 'NV', 'employees');
  if (code && one(`select 1 from employees where book_id = ? and lower(code) = lower(?) and id is not ?`, b, code, id)) fail(`Mã "${code}" đã tồn tại`);
  // Cấp nhanh quyền quản lý lương cho tài khoản của nhân viên (chỉ chủ cửa hàng cấp được)
  if (typeof p.payroll_admin === 'boolean' && uid) setPayrollAdmin(b, uid, p.payroll_admin);
  const f = { name, phone: nz(p.phone), id_no: nz(p.id_no), title: nz(p.title), dept: nz(p.dept), address: nz(p.address), start_date: asDate(p.start_date),
    user_id: uid, pay, note: p.note ?? null };
  if (!id) {
    id = uuid();
    insert('employees', { id, book_id: b, code, ...f, created_at: nowIso() });
  } else {
    const keys = Object.keys(f);
    if (!run(`update employees set code = coalesce(?, code), active = ?, ${keys.map((k) => `${k} = ?`).join(', ')} where id = ? and book_id = ?`,
      code, p.active === false ? 0 : 1, ...keys.map((k) => f[k]), id, b).changes) fail('Không tìm thấy nhân viên');
  }
  return { id, code, user_id: uid, invited };
}

function setPayrollAdmin(b, uid, on) {
  const m = one(`select role, perms from book_members where book_id = ? and user_id = ?`, b, uid);
  if (!m || m.role === 'owner') return;
  const cur = json(m.perms);
  if (!!cur.quan_ly_luong === on) return;
  if (!isOwner(b)) fail('Chỉ chủ cửa hàng được cấp hoặc bỏ quyền quản lý lương');
  if (uid === ctx.uid) fail('Không tự đổi quyền quản lý lương của chính mình');
  const next = { ...cur };
  if (on) next.quan_ly_luong = true; else delete next.quan_ly_luong;
  run(`update book_members set perms = ? where book_id = ? and user_id = ?`, JSON.stringify(next), b, uid);
}

// Thiết lập tính công và lương (ngày công chuẩn, ăn trưa) — người quản lý lương
export function save_staff_settings(p) {
  const b = p.book_id;
  requirePerm(b, 'quan_ly_luong');
  const s = p.settings || {};
  const n = (k, lo, hi, label) => { const v = num(s[k]); if (v == null || v < lo || v > hi) fail(`${label} không hợp lệ`); return v; };
  const out = { std_days: n('std_days', 1, 31, 'Ngày công chuẩn'), lunch_rate: money0(s.lunch_rate, 'Mức ăn trưa') };
  const all0 = bookSettings(b);
  run(`update books set settings = ? where id = ?`, JSON.stringify({ ...all0, staff_settings: out }), b);
  return { staff_settings: out };
}

// Link trang chấm công (đăng nhập xong mở thẳng trang "Chấm công của tôi")
export const attendanceLink = () => `${config.appUrl}/#cham-cong-cua-toi`;
const attNote = () => `Sau khi đặt mật khẩu, bạn vào thẳng trang "Chấm công của tôi" để chấm công hằng ngày và xem lương tạm tính. Lưu lại link chấm công: ${attendanceLink()}`;

function accountForEmployee(b, email, name, phone) {
  const e = email.toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) fail('Email không hợp lệ');
  const u = one(`select id, status from users where lower(email) = ?`, e);
  if (u) {
    if (u.status === 'disabled') fail('Tài khoản dùng email này đang bị khóa — nhờ Tổng quản trị mở khóa');
    if (!one(`select 1 from book_members where book_id = ? and user_id = ?`, b, u.id)) setMembership(b, u.id, { role: 'staff', perms: {}, display_name: name });
    return { uid: u.id, invited: false };
  }
  const nu = inviteUser({ email: e, name, phone, extra: attNote() });
  setMembership(b, nu.id, { role: 'staff', perms: {}, display_name: name });
  return { uid: nu.id, invited: true };
}

// Gửi lại thư mời cho nhân viên chưa kích hoạt tài khoản
export function resend_employee_invite(p) {
  requirePerm(p.book_id, 'quan_ly_luong');
  const e = one(`select user_id from employees where id = ? and book_id = ?`, p.id, p.book_id);
  if (!e?.user_id) fail('Nhân viên này chưa có tài khoản');
  resendInvite(e.user_id, attNote());
  return { ok: true };
}

// ---------- CHẤM CÔNG ----------
// Chấm theo ngày, không ghi giờ vào / ra, không theo ca: đủ công = 1 công, nửa ngày = 0,5 công (cột hours giữ 8 / 4 cho dữ liệu cũ).
export const WORK_STATUSES = ['di_lam', 'nua_ngay'];
export const TS_STATUSES = ['di_lam', 'nua_ngay', 'nghi_phep', 'nghi_khong_phep'];
const dayHours = (status) => (status === 'di_lam' ? 8 : status === 'nua_ngay' ? 4 : 0);

// Ngày đã nằm trong bảng lương đã chốt thì khóa chấm công
export const lockedDay = (employeeId, d) => !!one(`select 1 from paysheet_lines l join paysheets s on s.id = l.paysheet_id
  where l.employee_id = ? and s.status = 'chot' and ? between s.period_from and s.period_to`, employeeId, d);

export function save_timesheet(p) {
  const b = p.book_id;
  requirePerm(b, 'cham_cong');
  return writeTimesheet(b, p);
}

// Ghi một dòng chấm công (người gọi đã kiểm tra quyền). self_marked = 1 khi chính nhân viên đó ghi.
export function writeTimesheet(b, p) {
  const e = one(`select id, user_id from employees where id = ? and book_id = ?`, p.employee_id, b);
  if (!e) fail('Không tìm thấy nhân viên');
  const d = asDate(p.work_date);
  if (!d) fail('Chọn ngày chấm công');
  if (d > today()) fail('Không chấm công cho ngày chưa tới');
  const status = p.status || 'di_lam';
  if (!TS_STATUSES.includes(status)) fail('Trạng thái chấm công không hợp lệ');
  if (lockedDay(e.id, d)) fail('Ngày này đã nằm trong bảng lương đã chốt');
  const working = WORK_STATUSES.includes(status);
  const f = { status, check_in: null, check_out: null, ot_hours: 0, late_minutes: 0, early_minutes: 0, note: p.note ?? null,
    self_marked: e.user_id && e.user_id === ctx.uid ? 1 : 0, no_lunch: working && p.lunch === false ? 1 : 0, hours: dayHours(status) };
  // Mỗi người một dòng mỗi ngày (dòng cũ có ca vẫn được dùng lại)
  const ex = one(`select id from timesheets where employee_id = ? and work_date = ? order by shift_id is not null limit 1`, e.id, d);
  if (ex) {
    run(`update timesheets set status = ?, check_in = null, check_out = null, ot_hours = 0, late_minutes = 0, early_minutes = 0, note = ?, hours = ?, self_marked = ?, no_lunch = ? where id = ?`,
      f.status, f.note, f.hours, f.self_marked, f.no_lunch, ex.id);
    return { id: ex.id };
  }
  const id = uuid();
  insert('timesheets', { id, book_id: b, employee_id: e.id, work_date: d, shift_id: null, ...f, created_by: ctx.uid, created_at: nowIso() });
  return { id };
}

export function delete_timesheet(p) {
  const t = one(`select * from timesheets where id = ?`, p.id);
  if (!t) fail('Không tìm thấy dòng chấm công');
  requirePerm(t.book_id, 'cham_cong');
  return removeTimesheet(t);
}

export function removeTimesheet(t) {
  if (lockedDay(t.employee_id, t.work_date)) fail('Ngày này đã nằm trong bảng lương đã chốt');
  run(`delete from timesheets where id = ?`, t.id);
  return { ok: true };
}

// ---------- DOANH THU CHUNG CỦA NHÓM ----------
// Doanh thu chung = doanh thu bán hàng (tiền hàng của các lần giao trong kỳ sau giảm giá, không gồm phí vận chuyển, trừ hàng trả lại
// trong kỳ) của các đơn chưa bị đánh dấu "không tính thưởng" + phần người quản lý lương nhập tay (bán ngoài sổ…).
// Mỗi người được chia % doanh thu chung theo mức riêng.
const revenueLocked = (b, d) => !!one(`select 1 from paysheets where book_id = ? and status = 'chot' and ? between period_from and period_to`, b, d);

export function save_team_revenue(p) {
  const b = p.book_id;
  requirePerm(b, 'quan_ly_luong');
  const d = asDate(p.rev_date);
  if (!d) fail('Chọn ngày');
  if (d > today()) fail('Không nhập doanh thu cho ngày chưa tới');
  const amount = rnd(num(p.amount) ?? 0);
  if (!amount) fail('Nhập số tiền doanh thu');
  if (revenueLocked(b, d)) fail('Ngày này đã nằm trong bảng lương đã chốt');
  let id = nz(p.id);
  if (id) {
    const old = one(`select * from team_revenues where id = ? and book_id = ?`, id, b);
    if (!old) fail('Không tìm thấy dòng doanh thu');
    if (revenueLocked(b, old.rev_date)) fail('Dòng này đã nằm trong bảng lương đã chốt');
    run(`update team_revenues set rev_date = ?, amount = ?, note = ? where id = ?`, d, amount, trimNz(p.note), id);
  } else {
    id = uuid();
    insert('team_revenues', { id, book_id: b, rev_date: d, amount, note: trimNz(p.note), created_by: ctx.uid, created_at: nowIso() });
  }
  return { id };
}

export function delete_team_revenue(p) {
  const r = one(`select * from team_revenues where id = ?`, p.id);
  if (!r) fail('Không tìm thấy dòng doanh thu');
  requirePerm(r.book_id, 'quan_ly_luong');
  if (revenueLocked(r.book_id, r.rev_date)) fail('Dòng này đã nằm trong bảng lương đã chốt');
  run(`delete from team_revenues where id = ?`, r.id);
  return { ok: true };
}

// Doanh thu bán hàng theo đơn trong kỳ: lần giao cộng, lần trả hàng trừ (theo ngày giao / ngày trả)
const ORDER_REVENUE = `select d.order_id, d.delivery_date as d, x.revenue as v from delivery_lines x join deliveries d on d.id = x.delivery_id
    where d.book_id = :b and d.delivery_date between :from and :to
  union all select r.order_id, r.return_date, -x.revenue from sales_return_lines x join sales_returns r on r.id = x.return_id
    where r.book_id = :b and r.return_date between :from and :to`;
const orderRevenueSql = (sel, tail = '') => `select ${sel} from (${ORDER_REVENUE.replace(/:b/g, '?1').replace(/:from/g, '?2').replace(/:to/g, '?3')}) m
  join sales_orders o on o.id = m.order_id ${tail}`;
export function revenueParts(b, from, to) {
  const sales = rnd(one(orderRevenueSql('coalesce(sum(m.v), 0) v', 'where o.no_bonus = 0'), b, from, to).v);
  const manual = rnd(one(`select coalesce(sum(amount), 0) v from team_revenues where book_id = ? and rev_date between ? and ?`, b, from, to).v);
  return { sales, manual, total: rnd(sales + manual) };
}
export const teamRevenue = (b, from, to) => revenueParts(b, from, to).total;
// Từng đơn có doanh thu trong kỳ, kèm cờ không tính thưởng (để người quản lý lương chọn bỏ)
export const revenueOrders = (b, from, to) => all(orderRevenueSql(`o.id, o.code, o.staff, o.no_bonus, c.name as customer, min(m.d) as first_date,
  max(m.d) as last_date, sum(m.v) as revenue`, 'left join customers c on c.id = o.customer_id group by o.id order by min(m.d) desc, o.code desc'), b, from, to)
  .map((r) => ({ ...r, no_bonus: !!r.no_bonus, revenue: rnd(r.revenue) }));

// Đánh dấu một đơn không tính (hoặc tính lại) vào doanh thu chung chia thưởng. Đơn có lần giao / trả hàng nằm trong bảng lương đã chốt thì khóa.
export function set_order_bonus(p) {
  const b = p.book_id;
  requirePerm(b, 'quan_ly_luong');
  const o = one(`select id, code from sales_orders where id = ? and book_id = ?`, p.order_id, b);
  if (!o) fail('Không tìm thấy đơn hàng');
  const dates = all(`select delivery_date d from deliveries where order_id = ? union select return_date from sales_returns where order_id = ?`, o.id, o.id);
  if (dates.some((x) => revenueLocked(b, x.d))) fail(`Đơn ${o.code} có doanh thu nằm trong bảng lương đã chốt — không đổi được`);
  const off = p.exclude === true;
  run(`update sales_orders set no_bonus = ? where id = ?`, off ? 1 : 0, o.id);
  return { no_bonus: off };
}

// Đặt nhanh % doanh thu chung được chia cho một nhân viên (không phải mở cả hồ sơ)
export function set_revenue_pct(p) {
  const b = p.book_id;
  requirePerm(b, 'quan_ly_luong');
  const e = one(`select id, pay from employees where id = ? and book_id = ?`, p.employee_id, b);
  if (!e) fail('Không tìm thấy nhân viên');
  const pay = cleanPay({ ...json(e.pay), revenue_pct: p.pct });
  run(`update employees set pay = ? where id = ?`, JSON.stringify(pay), e.id);
  return { revenue_pct: pay.revenue_pct };
}

// Doanh số của người bán (sales_orders.staff khớp tên hoặc mã nhân viên): từng dòng giao trừ dòng trả trong kỳ — dùng cho báo cáo
function salesLines(b, emp, from, to) {
  const keys = [emp.name, emp.code].filter(Boolean).map((x) => x.trim().toLowerCase());
  const mine = `lower(trim(coalesce(o.staff, ''))) in (${keys.map(() => '?').join(', ')})`;
  return [
    ...all(`select x.product_id, p.category, x.qty, x.revenue, x.cogs from delivery_lines x join deliveries d on d.id = x.delivery_id
      join sales_orders o on o.id = d.order_id join products p on p.id = x.product_id where d.book_id = ? and d.delivery_date between ? and ? and ${mine}`, b, from, to, ...keys),
    ...all(`select x.product_id, p.category, -x.qty as qty, -x.revenue as revenue, -x.cogs as cogs from sales_return_lines x join sales_returns r on r.id = x.return_id
      join sales_orders o on o.id = r.order_id join products p on p.id = x.product_id where r.book_id = ? and r.return_date between ? and ? and ${mine}`, b, from, to, ...keys),
  ];
}

// ---------- TÍNH LƯƠNG ----------
// Cột của dòng bảng lương: base = lương theo công, commission = phần chia % doanh thu chung, allowance = ăn trưa (ot / bonus / deduction luôn 0).
export function calcPay(b, emp, from, to) {
  const st = staffSettings(b); const pay = cleanPay(json(emp.pay));
  const ts = all(`select * from timesheets where employee_id = ? and work_date between ? and ?`, emp.id, from, to);
  // Đủ công = 1 công, nửa ngày = 0,5 công; một ngày tính tối đa 1 công
  const work = ts.filter((t) => WORK_STATUSES.includes(t.status));
  const dayW = new Map();
  for (const t of work) dayW.set(t.work_date, Math.max(dayW.get(t.work_date) || 0, t.status === 'nua_ngay' ? 0.5 : 1));
  const days = [...dayW.values()].reduce((s, w) => s + w, 0);
  const halfDays = [...dayW.values()].filter((w) => w === 0.5).length;
  // Nghỉ có phép có lương tính như một ngày công; nghỉ có phép không lương không tính
  const leaveDays = new Set(ts.filter((t) => t.status === 'nghi_phep' && !dayW.has(t.work_date)).map((t) => t.work_date)).size;
  const absentDays = new Set(ts.filter((t) => t.status === 'nghi_khong_phep').map((t) => t.work_date)).size;
  const stdDays = pay.std_days || st.std_days;
  const paidDays = days + leaveDays;
  const base = pay.rate / stdDays * paidDays;
  // Ăn trưa: mỗi ngày có đi làm và có tick ăn trưa
  const lunchRate = pay.lunch ? (pay.lunch_rate ?? st.lunch_rate ?? 0) : 0;
  const lunchDays = new Set(work.filter((t) => !t.no_lunch).map((t) => t.work_date)).size;
  const lunch = lunchRate * lunchDays;
  const revenue = teamRevenue(b, from, to);
  const r = { base: rnd(base), ot: 0, bonus: 0, commission: rnd(revenue * pay.revenue_pct / 100), allowance: rnd(lunch), deduction: 0 };
  return { ...r, total: r.base + r.commission + r.allowance,
    detail: { type: pay.type, rate: pay.rate, std_days: stdDays, days, paid_days: paidDays, half_days: halfDays, leave_days: leaveDays, absent_days: absentDays,
      revenue, revenue_pct: pay.revenue_pct, lunch_days: lunchDays, lunch_rate: lunchRate, lunch_amount: rnd(lunch) } };
}

// ---------- BẢNG LƯƠNG ----------
function fillLines(b, ps, ids) {
  run(`delete from paysheet_lines where paysheet_id = ?`, ps.id);
  const emps = all(`select * from employees where book_id = ? and active = 1 order by code`, b).filter((e) => !ids || ids.includes(e.id));
  if (!emps.length) fail('Chưa có nhân viên đang làm việc');
  for (const e of emps) {
    const c = calcPay(b, e, ps.period_from, ps.period_to);
    insert('paysheet_lines', { id: uuid(), paysheet_id: ps.id, book_id: b, employee_id: e.id, base: c.base, ot: c.ot, bonus: c.bonus, commission: c.commission,
      allowance: c.allowance, deduction: c.deduction, adjust: 0, total: c.total, breakdown: c.detail });
  }
  return emps.length;
}

export function create_paysheet(p) {
  const b = p.book_id;
  requirePerm(b, 'quan_ly_luong');
  const from = asDate(p.from); const to = asDate(p.to);
  if (!from || !to || from > to) fail('Kỳ lương không hợp lệ');
  const id = uuid(); const code = nextCode(b, 'BL');
  const ps = { id, book_id: b, code, name: trimNz(p.name) || `Bảng lương ${from.slice(5, 7)}/${from.slice(0, 4)}`, period_from: from, period_to: to,
    status: 'tam', note: p.note ?? null, created_by: ctx.uid, created_at: nowIso() };
  insert('paysheets', ps);
  const n = fillLines(b, ps, Array.isArray(p.employee_ids) && p.employee_ids.length ? p.employee_ids : null);
  return { id, code, lines: n };
}

const openSheet = (id) => {
  const ps = one(`select * from paysheets where id = ?`, id);
  if (!ps) fail('Không tìm thấy bảng lương');
  requirePerm(ps.book_id, 'quan_ly_luong');
  return ps;
};

// Tính lại theo chấm công / doanh số mới nhất (chỉ khi còn tạm tính); giữ khoản cộng/trừ tay
export function recalc_paysheet(p) {
  const ps = openSheet(p.id);
  if (ps.status !== 'tam') fail('Bảng lương đã chốt hoặc đã hủy');
  const adj = Object.fromEntries(all(`select employee_id, adjust, breakdown from paysheet_lines where paysheet_id = ?`, ps.id).map((l) => [l.employee_id, l]));
  const n = fillLines(ps.book_id, ps, Object.keys(adj).length ? Object.keys(adj) : null);
  for (const [eid, l] of Object.entries(adj)) {
    if (!l.adjust) continue;
    const note = json(l.breakdown).adjust_note ?? null;
    run(`update paysheet_lines set adjust = ?, total = total + ?, breakdown = json_set(breakdown, '$.adjust_note', ?) where paysheet_id = ? and employee_id = ?`, l.adjust, l.adjust, note, ps.id, eid);
  }
  return { lines: n };
}

export function adjust_paysheet_line(p) {
  const l = one(`select l.*, s.status, s.book_id as b from paysheet_lines l join paysheets s on s.id = l.paysheet_id where l.id = ?`, p.id);
  if (!l) fail('Không tìm thấy dòng bảng lương');
  requirePerm(l.b, 'quan_ly_luong');
  if (l.status !== 'tam') fail('Bảng lương đã chốt hoặc đã hủy');
  const a = rnd(num(p.adjust) ?? 0);
  const total = l.total - l.adjust + a;
  if (total < 0) fail('Tổng lương không được âm');
  run(`update paysheet_lines set adjust = ?, total = ?, breakdown = json_set(breakdown, '$.adjust_note', ?) where id = ?`, a, total, trimNz(p.note), l.id);
  return { total };
}

// Chốt: mỗi người có lương > 0 thành một khoản chi phí "Lương" chưa trả
export function close_paysheet(p) {
  const ps = openSheet(p.id);
  if (ps.status !== 'tam') fail('Bảng lương đã chốt hoặc đã hủy');
  // Chốt trước khi hết kỳ: chi phí ghi vào hôm nay (không ghi ngày tương lai)
  const d = ps.period_to > today() ? today() : ps.period_to;
  checkDate(ps.book_id, d);
  for (const l of all(`select l.*, e.name from paysheet_lines l join employees e on e.id = l.employee_id where l.paysheet_id = ?`, ps.id)) {
    if (!(l.total > 0)) continue;
    const e = insertExpense(ps.book_id, { exp_date: d, category: 'Lương', expense_group: 'Nhân sự', description: `${ps.name} · ${l.name}`, amount: l.total,
      note: `Bảng lương ${ps.code}` });
    run(`update paysheet_lines set expense_id = ? where id = ?`, e.id, l.id);
  }
  run(`update paysheets set status = 'chot', closed_at = ? where id = ?`, nowIso(), ps.id);
  return { ok: true };
}

// Hủy bảng lương: chỉ khi chưa trả lương cho ai; khoản chi phí đã sinh bị hủy theo
export function cancel_paysheet(p) {
  const ps = openSheet(p.id);
  if (ps.status === 'huy') fail('Bảng lương đã hủy');
  const exps = all(`select expense_id from paysheet_lines where paysheet_id = ? and expense_id is not null`, ps.id).map((x) => x.expense_id);
  if (exps.some((id) => one(`select 1 from v_alloc_signed where doc_id = ?`, id))) fail('Đã trả lương cho nhân viên — hãy hủy phiếu chi trước');
  for (const id of exps) run(`update expenses set voided = 1, void_reason = ? where id = ?`, `Hủy bảng lương ${ps.code}`, id);
  run(`update paysheets set status = 'huy' where id = ?`, ps.id);
  return { ok: true };
}

// Báo cáo nhân viên: doanh số, lãi gộp, số đơn của từng người trong kỳ (theo người bán ghi trên đơn)
export function rpt_staff(p) {
  const b = p.book_id;
  requirePerm(b, 'xem_bao_cao');
  const from = asDate(p.from) || today(); const to = asDate(p.to) || today();
  return all(`select * from employees where book_id = ? order by active desc, code`, b).map((e) => {
    const lines = salesLines(b, e, from, to);
    const keys = [e.name, e.code].filter(Boolean).map((x) => x.trim().toLowerCase());
    const orders = one(`select count(*) n from sales_orders where book_id = ? and status = 'xac_nhan' and order_date between ? and ?
      and lower(trim(coalesce(staff, ''))) in (${keys.map(() => '?').join(', ')})`, b, from, to, ...keys).n;
    const revenue = rnd(lines.reduce((s, l) => s + l.revenue, 0)); const cogs = rnd(lines.reduce((s, l) => s + l.cogs, 0));
    return { id: e.id, code: e.code, name: e.name, active: !!e.active, orders, revenue, gross_profit: can(b, 'xem_gia_von') ? revenue - cogs : null };
  });
}
