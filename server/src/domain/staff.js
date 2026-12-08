// Nhân viên: hồ sơ, chấm công theo ngày, doanh thu chung của cả nhóm, bảng lương.
// Lương chính: lương tháng ÷ ngày công chuẩn × số công (nghỉ có phép có lương vẫn tính công), hoặc lương theo giờ × số giờ ca chính
// (+ tiền live trưa / tối, phụ cấp trực fanpage). Hoa hồng: quỹ bậc thang trên doanh thu chung (doanh thu đơn bán đã giao, trừ đơn
// đánh dấu không tính thưởng, cộng phần nhập tay), không vượt trần % lãi đóng góp, chia theo tỷ trọng từng người. Cộng hỗ trợ ăn trưa.
// Chốt bảng lương sinh khoản chi phí "Lương" cho từng người (nhóm Nhân sự), trả lương bằng phiếu chi gắn vào khoản đó như mọi chi phí khác.
import { ctx, fail, one, all, run, insert, uuid, nowIso, num, nz, trimNz, rnd, asDate, today, json, addDays } from '../lib/context.js';
import { requirePerm, can, isOwner, newMasterCode, nextCode, bookSettings, checkDate } from './access.js';
import { insertExpense } from './cash.js';
import { setMembership } from './books.js';
import { inviteUser, resendInvite } from '../lib/auth.js';
import { config } from '../config.js';

// lunch_rate: hỗ trợ ăn trưa mỗi ngày đi làm T2–T6 (đủ công hoặc nửa ngày, có tick ăn trưa — mặc định không tick); 0 = không hỗ trợ.
// live_day_rate / live_night_rate: đ/giờ live trưa / tối cho người lương theo giờ.
// comm: quỹ hoa hồng = tổng từng mốc: phần doanh thu từ mốc này đến mốc kế × tỷ lệ của mốc (tiers: [{from, rate}], mốc đầu từ 0);
// trần = cap_pct% × lãi đóng góp (doanh thu × (100% − giá vốn − quảng cáo − hỏng/hủy − biến phí khác)).
export const COMM_TIERS_MAX = 10;
export const COMM_DEFAULTS = { tiers: [{ from: 0, rate: 2 }, { from: 100000000, rate: 2.5 }, { from: 150000000, rate: 3 }], cap_pct: 15, cogs_pct: 50, ads_pct: 15, damage_pct: 10, other_pct: 15 };
// Sổ đã lưu theo kiểu cũ (t1, t2, r1, r2, r3) vẫn đọc được: đổi sang danh sách mốc
function commOf(raw = {}) {
  const { t1, t2, r1, r2, r3, tiers, ...rest } = raw;
  const legacy = [t1, t2, r1, r2, r3].some((v) => v != null);
  const d = COMM_DEFAULTS.tiers;
  const list = tiers || (legacy ? [{ from: 0, rate: r1 ?? d[0].rate }, { from: t1 ?? d[1].from, rate: r2 ?? d[1].rate }, { from: t2 ?? d[2].from, rate: r3 ?? d[2].rate }] : d);
  return { ...COMM_DEFAULTS, ...rest, tiers: list };
}
const STAFF_DEFAULTS = { std_days: 26, lunch_rate: 0, live_day_rate: 0, live_night_rate: 0 };
export const staffSettings = (b) => {
  const s = bookSettings(b).staff_settings || {};
  return { ...STAFF_DEFAULTS, ...s, comm: commOf(s.comm) };
};

const money0 = (v, label) => { const n = num(v) ?? 0; if (n < 0) fail(`${label} không được âm`); return rnd(n); };
const pct0 = (v, label) => { const n = num(v) ?? 0; if (n < 0 || n > 100) fail(`${label} phải từ 0 đến 100%`); return rnd(n, 2); };
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const mins = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const dow = (d) => new Date(d + 'T00:00:00Z').getUTCDay();
const cleanTime = (v, label) => { const t = trimNz(v); if (t == null) return null; if (!TIME.test(t)) fail(`${label}: giờ theo dạng HH:MM`); return t; };
const cleanWin = (w, label) => {
  const a = cleanTime(w?.[0], label); const z = cleanTime(w?.[1], label);
  if (!a || !z || mins(z) <= mins(a)) fail(`${label}: nhập giờ bắt đầu và kết thúc (kết thúc sau bắt đầu)`);
  return [a, z];
};

// ---------- HỒ SƠ NHÂN VIÊN ----------
export const PAY_TYPES = { ngay_cong: 'Lương tháng theo công', gio: 'Lương theo giờ + live' };
// Khung giờ trực fanpage mặc định (T2–T6, T7, CN); ngày nghỉ ca mà vẫn trực page cả ngày thì được cộng thêm phần giờ từ đầu khung CN
const PAGE_WIN = { wd: ['16:00', '23:00'], sat: ['12:30', '23:00'], sun: ['09:00', '23:00'] };
// {type: 'ngay_cong' | 'gio', rate (lương tháng), std_days, hourly (đ/giờ), live, page (phụ cấp fanpage đ/tháng), page_win,
//  share (tỷ trọng hoa hồng %), lunch, lunch_rate}
function cleanPay(p = {}) {
  const type = p.type === 'gio' ? 'gio' : 'ngay_cong';
  const out = {
    type, rate: type === 'ngay_cong' ? money0(p.rate, 'Mức lương') : 0, std_days: type === 'ngay_cong' ? num(p.std_days) || null : null,
    share: pct0(p.share ?? p.revenue_pct, 'Tỷ trọng hoa hồng'),
    // Ăn trưa: mặc định hưởng theo mức chung; lunch_rate riêng (để trống = theo mức chung)
    lunch: p.lunch !== false, lunch_rate: num(p.lunch_rate) == null || p.lunch_rate === '' ? null : money0(p.lunch_rate, 'Mức ăn trưa'),
  };
  if (out.std_days != null && (out.std_days <= 0 || out.std_days > 31)) fail('Ngày công chuẩn từ 1 đến 31');
  if (type === 'gio') {
    out.hourly = money0(p.hourly, 'Lương giờ');
    out.live = !!p.live;
    out.page = money0(p.page, 'Phụ cấp fanpage');
    if (out.page) {
      const w = p.page_win || {};
      out.page_win = { wd: cleanWin(w.wd || PAGE_WIN.wd, 'Trực page T2–T6'), sat: cleanWin(w.sat || PAGE_WIN.sat, 'Trực page T7'), sun: cleanWin(w.sun || PAGE_WIN.sun, 'Trực page CN') };
    }
  }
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

// Các mốc hoa hồng: mốc đầu bắt đầu từ 0, các mốc sau lớn dần
function cleanTiers(list) {
  if (!Array.isArray(list) || !list.length) fail('Cần ít nhất một mốc hoa hồng');
  if (list.length > COMM_TIERS_MAX) fail(`Tối đa ${COMM_TIERS_MAX} mốc hoa hồng`);
  const out = list.map((t, i) => ({ from: i === 0 ? 0 : money0(t?.from, `Mốc ${i + 1}`), rate: pct0(t?.rate, `Tỷ lệ mốc ${i + 1}`) }));
  out.forEach((t, i) => { if (i && t.from <= out[i - 1].from) fail(`Mốc ${i + 1} phải lớn hơn mốc ${i}`); });
  return out;
}

// Thiết lập tính công và lương (ngày công chuẩn, ăn trưa, giá live, hoa hồng) — người quản lý lương.
// Chỉ đổi các mục được gửi lên; mục không gửi giữ nguyên.
export function save_staff_settings(p) {
  const b = p.book_id;
  requirePerm(b, 'quan_ly_luong');
  const s = p.settings || {};
  const cur = staffSettings(b);
  const out = { ...cur };
  if ('std_days' in s) { const v = num(s.std_days); if (v == null || v < 1 || v > 31) fail('Ngày công chuẩn không hợp lệ'); out.std_days = v; }
  if ('lunch_rate' in s) out.lunch_rate = money0(s.lunch_rate, 'Mức ăn trưa');
  if ('live_day_rate' in s) out.live_day_rate = money0(s.live_day_rate, 'Giá live trưa');
  if ('live_night_rate' in s) out.live_night_rate = money0(s.live_night_rate, 'Giá live tối');
  if (s.comm) {
    const c = { ...cur.comm };
    if ('tiers' in s.comm) c.tiers = cleanTiers(s.comm.tiers);
    const labels = { cap_pct: 'Trần hoa hồng', cogs_pct: 'Giá vốn', ads_pct: 'Quảng cáo', damage_pct: 'Hỏng/hủy', other_pct: 'Biến phí khác' };
    for (const [k, l] of Object.entries(labels)) if (k in s.comm) c[k] = pct0(s.comm[k], l);
    if (c.cogs_pct + c.ads_pct + c.damage_pct + c.other_pct > 100) fail('Tổng giá vốn, quảng cáo, hỏng/hủy và biến phí khác không quá 100%');
    out.comm = c;
  }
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
// Lương tháng: chấm theo ngày, không ghi giờ: đủ công = 1 công, nửa ngày = 0,5 công (cột hours giữ 8 / 4 cho dữ liệu cũ).
// Lương theo giờ: ghi giờ vào / ra ca chính (hours = số giờ ca), các ca live và cờ trực page cả ngày; có giờ vào là "đi làm",
// ngày chỉ trực page / live không đi ca ghi trạng thái nghỉ không lương (không tính công, chỉ tính live / page).
export const WORK_STATUSES = ['di_lam', 'nua_ngay'];
export const TS_STATUSES = ['di_lam', 'nua_ngay', 'nghi_phep', 'nghi_khong_phep'];
const dayHours = (status) => (status === 'di_lam' ? 8 : status === 'nua_ngay' ? 4 : 0);

// Ngày đã nằm trong bảng lương đã chốt thì khóa chấm công
export const lockedDay = (employeeId, d) => !!one(`select 1 from paysheet_lines l join paysheets s on s.id = l.paysheet_id
  where l.employee_id = ? and s.status = 'chot' and ? between s.period_from and s.period_to`, employeeId, d);

export function save_timesheet(p) {
  const b = p.book_id;
  requirePerm(b, 'quan_ly_luong');
  return writeTimesheet(b, p);
}

// Ghi một dòng chấm công (người gọi đã kiểm tra quyền). self_marked = 1 khi chính nhân viên đó ghi.
// Giờ của một ngày lương theo giờ: ca chính (vào / ra), các ca live, trực page cả ngày
function hourFields(p) {
  const cin = cleanTime(p.check_in, 'Giờ vào'); const cout = cin ? cleanTime(p.check_out, 'Giờ ra') : null;
  if (cin && cout && mins(cout) <= mins(cin)) fail('Giờ ra phải sau giờ vào');
  const live = (Array.isArray(p.live) ? p.live : []).filter((s) => s && (trimNz(s.in) || trimNz(s.out))).map((s) => {
    const label = s.t === 'N' ? 'Live tối' : 'Live trưa';
    const [a, z] = cleanWin([s.in, s.out], label);
    return { t: s.t === 'N' ? 'N' : 'D', in: a, out: z };
  });
  return { check_in: cin, check_out: cout, live, page_duty: p.page_duty ? 1 : 0, hours: cin && cout ? rnd((mins(cout) - mins(cin)) / 60, 4) : 0 };
}

export function writeTimesheet(b, p) {
  const e = one(`select id, user_id, pay from employees where id = ? and book_id = ?`, p.employee_id, b);
  if (!e) fail('Không tìm thấy nhân viên');
  const d = asDate(p.work_date);
  if (!d) fail('Chọn ngày chấm công');
  if (d > today()) fail('Không chấm công cho ngày chưa tới');
  const hourly = cleanPay(json(e.pay)).type === 'gio';
  const h = hourly ? hourFields(p) : { check_in: null, check_out: null, live: [], page_duty: 0, hours: null };
  let status = p.status || 'di_lam';
  if (hourly) {
    if (h.check_in) status = 'di_lam';
    else if (!['nghi_phep', 'nghi_khong_phep'].includes(status)) {
      if (!h.live.length && !h.page_duty) fail('Nhập giờ vào ca, giờ live hoặc đánh dấu trực page');
      status = 'nghi_khong_phep';
    }
  }
  if (!TS_STATUSES.includes(status)) fail('Trạng thái chấm công không hợp lệ');
  if (lockedDay(e.id, d)) fail('Ngày này đã nằm trong bảng lương đã chốt');
  const working = WORK_STATUSES.includes(status);
  const f = { status, check_in: h.check_in, check_out: h.check_out, ot_hours: 0, late_minutes: 0, early_minutes: 0, note: p.note ?? null,
    self_marked: e.user_id && e.user_id === ctx.uid ? 1 : 0, no_lunch: working && p.lunch !== true ? 1 : 0, hours: hourly ? h.hours : dayHours(status),
    live: JSON.stringify(h.live), page_duty: h.page_duty };
  // Mỗi người một dòng mỗi ngày (dòng cũ có ca vẫn được dùng lại)
  const ex = one(`select id from timesheets where employee_id = ? and work_date = ? order by shift_id is not null limit 1`, e.id, d);
  if (ex) {
    run(`update timesheets set status = ?, check_in = ?, check_out = ?, ot_hours = 0, late_minutes = 0, early_minutes = 0, note = ?, hours = ?, self_marked = ?, no_lunch = ?,
      live = ?, page_duty = ? where id = ?`, f.status, f.check_in, f.check_out, f.note, f.hours, f.self_marked, f.no_lunch, f.live, f.page_duty, ex.id);
    return { id: ex.id };
  }
  const id = uuid();
  insert('timesheets', { id, book_id: b, employee_id: e.id, work_date: d, shift_id: null, ...f, created_by: ctx.uid, created_at: nowIso() });
  return { id };
}

export function delete_timesheet(p) {
  const t = one(`select * from timesheets where id = ?`, p.id);
  if (!t) fail('Không tìm thấy dòng chấm công');
  requirePerm(t.book_id, 'quan_ly_luong');
  return removeTimesheet(t);
}

export function removeTimesheet(t) {
  if (lockedDay(t.employee_id, t.work_date)) fail('Ngày này đã nằm trong bảng lương đã chốt');
  run(`delete from timesheets where id = ?`, t.id);
  return { ok: true };
}

// ---------- DOANH THU CHUNG CỦA NHÓM ----------
// Doanh thu chung = doanh thu bán hàng (tiền hàng sau giảm giá, không gồm phí vận chuyển, trừ hàng trả lại; tính vào ngày đơn
// giao đủ và thu đủ — xem REV_ITEMS) của các đơn chưa bị đánh dấu "không tính thưởng" + phần người quản lý lương nhập tay (bán ngoài sổ…).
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

// Doanh thu tính cho nhân viên (chia hoa hồng, doanh số báo cáo): hàng giao từ PAID_FROM chỉ tính khi đơn đã giao đủ và khách trả đủ,
// vào ngày thu đủ (ngày tiền trả cộng dồn đủ tổng đơn, không sớm hơn lần giao cuối); hàng trả lại trước ngày đó trừ luôn, trả sau thì trừ
// vào ngày trả. Hàng giao trước PAID_FROM (đã chia theo cách cũ) và hàng trả lại của nó tính theo ngày giao / ngày trả như trước.
export const PAID_FROM = '2026-12-01';
const REV_ITEMS = `with pay as (select doc_id, pay_date, sum(signed_amount) amt from v_alloc_signed
    where doc_id in (select id from sales_orders where book_id = ?1) group by doc_id, pay_date),
  cum as (select doc_id, pay_date, sum(amt) over (partition by doc_id order by pay_date) s from pay),
  st as (select o.id order_id, max(v.last_delivery_date, coalesce((select min(c.pay_date) from cum c where c.doc_id = o.id
      and c.s >= v.order_total - v.returned_value - 0.5), v.last_delivery_date)) settle
    from sales_orders o join v_order_values v on v.order_id = o.id
    where o.book_id = ?1 and o.status = 'xac_nhan' and v.delivered_qty > 0 and v.remaining_qty <= 0 and v.paid_net >= v.order_total - v.returned_value - 0.5),
  it as (select d.order_id, x.product_id, x.qty, x.revenue, x.cogs, d.delivery_date own, d.delivery_date origin
      from delivery_lines x join deliveries d on d.id = x.delivery_id where d.book_id = ?1 and d.delivery_date <= ?3
    union all select r.order_id, x.product_id, -x.qty, -x.revenue, -x.cogs, r.return_date, d.delivery_date
      from sales_return_lines x join sales_returns r on r.id = x.return_id join delivery_lines dl on dl.id = x.delivery_line_id
      join deliveries d on d.id = dl.delivery_id where r.book_id = ?1 and r.return_date <= ?3)
  select it.*, case when it.origin < ?4 then it.own when st.settle is not null then max(st.settle, it.own) end d
  from it left join st on st.order_id = it.order_id`;
const revSql = (sel, where = '', tail = {}) => `select ${sel} from (${REV_ITEMS}) m join sales_orders o on o.id = m.order_id ${tail.join ?? ''}
  where m.d between ?2 and ?3 ${where} ${tail.rest ?? ''}`;
const revAll = (sql, b, from, to, ...more) => all(sql, b, from, to, PAID_FROM, ...more);
export function revenueParts(b, from, to) {
  const sales = rnd(revAll(revSql('coalesce(sum(m.revenue), 0) v', 'and o.no_bonus = 0'), b, from, to)[0].v);
  const manual = rnd(one(`select coalesce(sum(amount), 0) v from team_revenues where book_id = ? and rev_date between ? and ?`, b, from, to).v);
  return { sales, manual, total: rnd(sales + manual) };
}
export const teamRevenue = (b, from, to) => revenueParts(b, from, to).total;
// Từng đơn có doanh thu trong kỳ, kèm cờ không tính thưởng (để người quản lý lương chọn bỏ)
export const revenueOrders = (b, from, to) => revAll(revSql(`o.id, o.code, o.staff, o.no_bonus, c.name as customer, min(m.d) as first_date,
  max(m.d) as last_date, sum(m.revenue) as revenue`, '', { join: 'left join customers c on c.id = o.customer_id', rest: 'group by o.id order by min(m.d) desc, o.code desc' }), b, from, to)
  .map((r) => ({ ...r, no_bonus: !!r.no_bonus, revenue: rnd(r.revenue) }));

// Đánh dấu một đơn không tính (hoặc tính lại) vào doanh thu chung chia thưởng. Đơn có lần giao / trả hàng nằm trong bảng lương đã chốt thì khóa.
export function set_order_bonus(p) {
  const b = p.book_id;
  requirePerm(b, 'quan_ly_luong');
  const o = one(`select id, code from sales_orders where id = ? and book_id = ?`, p.order_id, b);
  if (!o) fail('Không tìm thấy đơn hàng');
  const dates = revAll(revSql('distinct m.d', 'and o.id = ?5'), b, '0000-01-01', '9999-12-31', o.id);
  if (dates.some((x) => revenueLocked(b, x.d))) fail(`Đơn ${o.code} có doanh thu nằm trong bảng lương đã chốt — không đổi được`);
  const off = p.exclude === true;
  run(`update sales_orders set no_bonus = ? where id = ?`, off ? 1 : 0, o.id);
  return { no_bonus: off };
}

// Đặt nhanh tỷ trọng hoa hồng của một nhân viên (không phải mở cả hồ sơ)
export function set_commission_share(p) {
  const b = p.book_id;
  requirePerm(b, 'quan_ly_luong');
  const e = one(`select id, pay from employees where id = ? and book_id = ?`, p.employee_id, b);
  if (!e) fail('Không tìm thấy nhân viên');
  const pay = cleanPay({ ...json(e.pay), share: p.share });
  run(`update employees set pay = ? where id = ?`, JSON.stringify(pay), e.id);
  return { share: pay.share };
}

// Quỹ hoa hồng của kỳ trên doanh thu chung: bậc thang, giới hạn bởi trần % lãi đóng góp
export function commissionFund(c, revenue) {
  const rev = Math.max(0, revenue || 0);
  const parts = c.tiers.map((t, i) => {
    const to = c.tiers[i + 1]?.from ?? null;
    const base = Math.max(0, Math.min(rev, to ?? rev) - t.from);
    return { from: t.from, to, rate: t.rate, base: rnd(base), amount: rnd(base * t.rate / 100) };
  });
  const fund = c.tiers.reduce((s, t, i) => s + parts[i].base * t.rate / 100, 0);
  const margin = Math.max(0, rev * (100 - c.cogs_pct - c.ads_pct - c.damage_pct - c.other_pct) / 100);
  const cap = c.cap_pct / 100 * margin;
  return { revenue: rnd(rev), parts, fund: rnd(fund), margin: rnd(margin), cap: rnd(cap), paid: Math.min(fund, cap), capped: fund > cap + 0.5 };
}
export const commissionOf = (b, from, to) => commissionFund(staffSettings(b).comm, teamRevenue(b, from, to));

// Doanh số của người bán (sales_orders.staff khớp tên hoặc mã nhân viên): dòng giao trừ dòng trả, tính theo ngày thu đủ như doanh thu chung
function salesLines(b, emp, from, to) {
  const keys = [emp.name, emp.code].filter(Boolean).map((x) => x.trim().toLowerCase());
  return revAll(revSql('m.product_id, m.qty, m.revenue, m.cogs', `and lower(trim(coalesce(o.staff, ''))) in (${keys.map((_, i) => '?' + (i + 5)).join(', ')})`), b, from, to, ...keys);
}

// ---------- TÍNH LƯƠNG ----------
// Lương theo giờ: giờ ca chính × lương giờ; live: phần trùng ca chính chỉ trả chênh lệch (giá live − lương giờ), phần ngoài ca trả đủ giá live;
// phụ cấp fanpage = mức tháng + ngày nghỉ ca vẫn trực page cả ngày (trừ CN) được cộng số giờ từ đầu khung CN đến đầu khung ngày đó
// × đơn giá page (= mức tháng ÷ tổng giờ trực page của kỳ; T7 tính từ lúc ra ca).
const mainOf = (t) => (t?.check_in && t.check_out && mins(t.check_out) > mins(t.check_in) ? [mins(t.check_in), mins(t.check_out)] : null);
function hourPay(st, pay, ts, from, to) {
  const R = { hours: 0, work_days: 0, open: 0, live_day_hours: 0, live_night_hours: 0, live_day: 0, live_night: 0 };
  for (const t of ts) {
    const main = mainOf(t);
    if (t.check_in && !t.check_out) R.open++;
    if (main) { R.hours += (main[1] - main[0]) / 60; R.work_days++; }
    for (const s of json(t.live, [])) {
      if (!s?.in || !s?.out) continue;
      const a = mins(s.in); const z = mins(s.out); if (z <= a) continue;
      const ov = main ? Math.max(0, Math.min(z, main[1]) - Math.max(a, main[0])) : 0;
      const rate = s.t === 'N' ? st.live_night_rate : st.live_day_rate;
      const x = ov / 60 * Math.max(0, rate - pay.hourly) + (z - a - ov) / 60 * rate;
      if (s.t === 'N') { R.live_night_hours += (z - a) / 60; R.live_night += x; } else { R.live_day_hours += (z - a) / 60; R.live_day += x; }
    }
  }
  R.base = rnd(R.hours * pay.hourly); R.live_day = rnd(R.live_day); R.live_night = rnd(R.live_night);
  R.page_base = rnd(pay.page || 0); R.page_off = 0;
  if (pay.page) {
    const W = pay.page_win; const win = (w) => (w === 0 ? W.sun : w === 6 ? W.sat : W.wd);
    const byDate = new Map(ts.map((t) => [t.work_date, t]));
    let h = 0; let offD = 0; let offH = 0;
    for (let d = from; d <= to; d = addDays(d, 1)) {
      const w = dow(d); const wn = win(w); const t = byDate.get(d); const main = mainOf(t);
      h += (w === 6 && main ? Math.max(0, mins(wn[1]) - main[1]) : mins(wn[1]) - mins(wn[0])) / 60;
      if (t?.page_duty && !main && w !== 0) { offD++; offH += Math.max(0, mins(wn[0]) - mins(W.sun[0])) / 60; }
    }
    const rate = h ? pay.page / h : 0;
    Object.assign(R, { page_hours: rnd(h, 2), page_rate: rnd(rate, 2), page_off_days: offD, page_off_hours: rnd(offH, 2), page_off: rnd(offH * rate) });
  }
  R.page = R.page_base + R.page_off;
  R.hours = rnd(R.hours, 4); R.live_day_hours = rnd(R.live_day_hours, 2); R.live_night_hours = rnd(R.live_night_hours, 2);
  return R;
}

// Cột của dòng bảng lương: base = lương chính (theo công hoặc theo giờ), ot = tiền live, commission = hoa hồng,
// allowance = ăn trưa + phụ cấp fanpage, deduction = ứng trước + khoản trừ ghi trong kỳ (từng lần ở detail.deductions);
// bonus luôn 0; cộng / trừ tay khi duyệt bảng lương ghi ở adjust.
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
  // Ăn trưa: mỗi ngày T2–T6 có đi làm và có tick ăn trưa
  const lunchRate = pay.lunch ? (pay.lunch_rate ?? st.lunch_rate ?? 0) : 0;
  const lunchDays = new Set(work.filter((t) => !t.no_lunch && dow(t.work_date) >= 1 && dow(t.work_date) <= 5).map((t) => t.work_date)).size;
  const lunch = rnd(lunchRate * lunchDays);
  const cm = commissionOf(b, from, to);
  const commission = rnd(cm.paid * pay.share / 100);
  const detail = { type: pay.type, rate: pay.rate, std_days: stdDays, days, paid_days: paidDays, half_days: halfDays, leave_days: leaveDays, absent_days: absentDays,
    revenue: cm.revenue, share: pay.share, fund: cm.fund, cap: cm.cap, fund_paid: rnd(cm.paid), capped: cm.capped,
    lunch_days: lunchDays, lunch_rate: lunchRate, lunch_amount: lunch };
  let base = rnd(pay.rate / stdDays * paidDays); let live = 0; let page = 0;
  if (pay.type === 'gio') {
    const h = hourPay(st, pay, ts, from, to);
    base = h.base; live = h.live_day + h.live_night; page = h.page;
    Object.assign(detail, { hourly: pay.hourly, ...h, base: undefined });
  }
  const deductions = deductionsOf(emp.id, from, to);
  detail.deductions = deductions;
  const r = { base, ot: live, bonus: 0, commission, allowance: lunch + page, deduction: rnd(deductions.reduce((s, x) => s + x.amount, 0)) };
  return { ...r, total: r.base + r.ot + r.commission + r.allowance - r.deduction, detail };
}

// ---------- ỨNG TRƯỚC / KHOẢN TRỪ LƯƠNG ----------
// Mỗi lần ứng (hoặc mỗi khoản trừ) một dòng, trừ vào lương của kỳ chứa ngày ghi; bảng lương hiện từng dòng.
export const DED_KINDS = { ung_truoc: 'Ứng trước', khau_tru: 'Khoản trừ' };
const deductionsOf = (employeeId, from, to) => all(`select id, ded_date, kind, amount, note from pay_deductions
  where employee_id = ? and ded_date between ? and ? order by ded_date, created_at`, employeeId, from, to);

// Bảng lương tạm tính đang chứa ngày này: cập nhật luôn phần ứng / trừ của người đó (không phải bấm "Tính lại")
function syncOpenSheets(b, employeeId, dates) {
  const sheets = all(`select s.period_from, s.period_to, l.id, l.deduction from paysheet_lines l join paysheets s on s.id = l.paysheet_id
    where s.book_id = ? and s.status = 'tam' and l.employee_id = ?`, b, employeeId).filter((s) => dates.some((d) => d >= s.period_from && d <= s.period_to));
  for (const s of sheets) {
    const list = deductionsOf(employeeId, s.period_from, s.period_to);
    const ded = rnd(list.reduce((t, x) => t + x.amount, 0));
    run(`update paysheet_lines set deduction = ?, total = total + ? - ?, breakdown = json_set(breakdown, '$.deductions', json(?)) where id = ?`,
      ded, s.deduction, ded, JSON.stringify(list), s.id);
  }
}

export function save_pay_deduction(p) {
  const b = p.book_id;
  requirePerm(b, 'quan_ly_luong');
  const e = one(`select id from employees where id = ? and book_id = ?`, p.employee_id, b);
  if (!e) fail('Không tìm thấy nhân viên');
  const d = asDate(p.ded_date);
  if (!d) fail('Chọn ngày');
  const kind = DED_KINDS[p.kind] ? p.kind : 'ung_truoc';
  const amount = rnd(num(p.amount) ?? 0);
  if (!(amount > 0)) fail('Nhập số tiền');
  if (lockedDay(e.id, d)) fail('Ngày này đã nằm trong bảng lương đã chốt');
  let id = nz(p.id); const dates = [d];
  if (id) {
    const old = one(`select * from pay_deductions where id = ? and book_id = ?`, id, b);
    if (!old) fail('Không tìm thấy khoản ứng / trừ');
    if (old.employee_id !== e.id) fail('Không đổi được nhân viên của khoản ứng / trừ');
    if (lockedDay(e.id, old.ded_date)) fail('Khoản này đã nằm trong bảng lương đã chốt');
    run(`update pay_deductions set ded_date = ?, kind = ?, amount = ?, note = ? where id = ?`, d, kind, amount, trimNz(p.note), id);
    dates.push(old.ded_date);
  } else {
    id = uuid();
    insert('pay_deductions', { id, book_id: b, employee_id: e.id, ded_date: d, kind, amount, note: trimNz(p.note), created_by: ctx.uid, created_at: nowIso() });
  }
  syncOpenSheets(b, e.id, dates);
  return { id };
}

export function delete_pay_deduction(p) {
  const r = one(`select * from pay_deductions where id = ?`, p.id);
  if (!r) fail('Không tìm thấy khoản ứng / trừ');
  requirePerm(r.book_id, 'quan_ly_luong');
  if (lockedDay(r.employee_id, r.ded_date)) fail('Khoản này đã nằm trong bảng lương đã chốt');
  run(`delete from pay_deductions where id = ?`, r.id);
  syncOpenSheets(r.book_id, r.employee_id, [r.ded_date]);
  return { ok: true };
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
