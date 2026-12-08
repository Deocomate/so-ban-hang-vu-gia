// Kiểm thử: nhân viên, chấm công theo ngày, lương tháng chia theo công, hoa hồng theo tỷ trọng, ăn trưa, bảng lương, báo cáo,
// lương theo giờ + live + phụ cấp fanpage và hoa hồng bậc thang có trần (dựng lại bảng lương tháng 11/2026 của sổ lương cũ)
import { freshDb, makeApi, suite, finish, rid, TODAY, daysAgo } from './harness.js';
import { commissionFund, COMM_DEFAULTS } from '../src/domain/staff.js';

const { G, C, E } = suite();
freshDb();
const api = makeApi();
const owner = await api.user('chu@gomsu.vn');
api.as(owner);
const books = await api.call('bootstrap');
const TH = books.find((b) => b.short_name === 'TH').id;
const d0 = daysAgo(6); const d1 = daysAgo(5); const today = TODAY();
const fund = (await api.q('funds', TH))[0].id;
const line = async (ps, code) => (await api.q('paysheet_lines', TH, [['paysheet_id', 'eq', ps]])).find((l) => l.employee_code === code);

G('Thiết lập');
// Hoa hồng dạng đơn giản để dễ kiểm: quỹ = 100% doanh thu chung, không trần → mỗi người nhận tỷ trọng % × doanh thu chung
await api.call('save_staff_settings', { book_id: TH, settings: { std_days: 26, lunch_rate: 30000, comm: { tiers: [{ from: 0, rate: 100 }], cap_pct: 100, cogs_pct: 0, ads_pct: 0, damage_pct: 0, other_pct: 0 } } });

G('Hồ sơ và cách tính lương');
const P = (await api.call('save_product', { book_id: TH, name: 'Bình hút lộc', price1: 150000 })).id;
const Q = (await api.call('save_product', { book_id: TH, name: 'Đĩa sứ', price1: 100000 })).id;
await api.call('adjust_stock', { book_id: TH, date: d0, reason: 'dau_ky', lines: [{ product_id: P, qty_delta: 100, unit_cost: 80000 }, { product_id: Q, qty_delta: 100, unit_cost: 50000 }] });
const A = await api.call('save_employee', { book_id: TH, name: 'Trần A', email: 'a@nv.vn', pay: { rate: 6500000 } });
const B = await api.call('save_employee', { book_id: TH, name: 'Lê B', email: 'b@nv.vn', pay: { type: 'ca', rate: 5200000, revenue_pct: 5, lunch: false } });
const Cc = await api.call('save_employee', { book_id: TH, name: 'Phạm C', email: 'c@nv.vn', pay: { rate: 2600000, lunch: false } });
const D = await api.call('save_employee', { book_id: TH, name: 'Nguyễn D', email: 'd@nv.vn', title: 'Bán hàng', pay: { rate: 2600000, revenue_pct: 2, lunch: false } });
C('Mã nhân viên là email', [A.code, D.code], ['a@nv.vn', 'd@nv.vn']);
C('Loại lương lạ về lương tháng theo công; % cũ thành tỷ trọng hoa hồng', (await api.one('employees', TH, [['id', 'eq', B.id]])).pay,
  { type: 'ngay_cong', rate: 5200000, std_days: null, share: 5, lunch: false, lunch_rate: null });
await E('Tỷ trọng hoa hồng quá 100 bị chặn', () => api.call('save_employee', { book_id: TH, name: 'X', email: 'x@nv.vn', pay: { rate: 1, share: 120 } }), 'Tỷ trọng hoa hồng');
await E('Thiếu email bị chặn', () => api.call('save_employee', { book_id: TH, name: 'Không email', pay: { rate: 1 } }), 'Nhập email');

G('Chấm công theo ngày');
await api.call('save_timesheet', { book_id: TH, employee_id: A.id, work_date: d0, status: 'nghi_phep' });
await api.call('save_timesheet', { book_id: TH, employee_id: A.id, work_date: d1, status: 'di_lam', lunch: false, shift_id: 'khong-co', check_in: '08:20', ot_hours: 2 });
const t1 = await api.one('timesheets', TH, [['employee_id', 'eq', A.id], ['work_date', 'eq', d1]]);
C('Bỏ qua ca, giờ vào / ra và làm thêm', [t1.shift_id, t1.check_in, t1.ot_hours, t1.status_label], [null, null, 0, 'Đủ công']);
await api.call('save_timesheet', { book_id: TH, employee_id: A.id, work_date: d1, status: 'di_lam', lunch: false });
C('Mỗi người một dòng mỗi ngày', (await api.q('timesheets', TH, [['employee_id', 'eq', A.id], ['work_date', 'eq', d1]])).length, 1);
await api.call('save_timesheet', { book_id: TH, employee_id: A.id, work_date: daysAgo(4), status: 'nghi_khong_phep' });
for (const d of [daysAgo(3), daysAgo(2)]) await api.call('save_timesheet', { book_id: TH, employee_id: A.id, work_date: d, status: 'di_lam', lunch: true });
await api.call('save_timesheet', { book_id: TH, employee_id: A.id, work_date: daysAgo(1), status: 'nua_ngay', lunch: true });
for (const d of [d0, d1]) await api.call('save_timesheet', { book_id: TH, employee_id: B.id, work_date: d, status: 'di_lam' });
await api.call('save_timesheet', { book_id: TH, employee_id: B.id, work_date: daysAgo(4), status: 'nghi_phep' });
await api.call('save_timesheet', { book_id: TH, employee_id: Cc.id, work_date: d0, status: 'nua_ngay' });
await E('Không chấm công ngày tương lai', () => api.call('save_timesheet', { book_id: TH, employee_id: B.id, work_date: '2099-01-01' }), 'chưa tới');

G('Doanh số người bán (báo cáo) và doanh thu chung của nhóm (lương)');
const kh = (await api.call('save_party', { book_id: TH, type: 'kh', name: 'Khách lẻ D' })).id;
await api.call('save_sales_order', { book_id: TH, request_id: rid(), customer_id: kh, order_date: today, staff: 'nguyễn d ', deliver_now: true,
  lines: [{ product_id: P, qty: 10, unit_price: 150000 }, { product_id: Q, qty: 2, unit_price: 100000 }] });
const rv = await api.call('save_team_revenue', { book_id: TH, rev_date: d1, amount: 3000000, note: 'Doanh thu tuần đầu' });
await api.call('save_team_revenue', { book_id: TH, rev_date: today, amount: 2000000 });
await api.call('save_team_revenue', { book_id: TH, id: rv.id, rev_date: d1, amount: 3500000, note: 'Doanh thu tuần đầu' });
await E('Không nhập doanh thu ngày chưa tới', () => api.call('save_team_revenue', { book_id: TH, rev_date: '2099-01-01', amount: 1 }), 'chưa tới');
await E('Doanh thu phải có số tiền', () => api.call('save_team_revenue', { book_id: TH, rev_date: today, amount: 0 }), 'số tiền');
const tmp = await api.call('save_team_revenue', { book_id: TH, rev_date: today, amount: 999 });
await api.call('delete_team_revenue', { book_id: TH, id: tmp.id });
C('Đơn đã giao nhưng chưa thu tiền: chưa tính doanh thu cho nhân viên', (await api.call('att_month', { book_id: TH, month: today.slice(0, 7) })).revenue_parts.sales, 0);
await api.call('create_payment', { book_id: TH, request_id: rid(), kind: 'thu_khach', fund_id: fund, party_id: kh, amount: 1000000, date: today, auto_allocate: true });
C('Thu một phần: vẫn chưa tính', (await api.call('att_month', { book_id: TH, month: today.slice(0, 7) })).revenue_parts.sales, 0);
await api.call('create_payment', { book_id: TH, request_id: rid(), kind: 'thu_khach', fund_id: fund, party_id: kh, amount: 700000, date: today, auto_allocate: true });
C('Đặt nhanh tỷ trọng hoa hồng', (await api.call('set_commission_share', { book_id: TH, employee_id: D.id, share: 3 })).share, 3);
const month = await api.call('att_month', { book_id: TH, month: today.slice(0, 7) });
const ord = month.orders.find((o) => o.staff === 'nguyễn d ');
C('Doanh thu chung tự lấy doanh thu đơn đã giao (tiền hàng, không phí ship) cộng phần nhập tay',
  [month.revenue_parts.sales, month.revenue_parts.total, ord.revenue, ord.no_bonus], [1700000, 1700000 + month.revenue_parts.manual, 1700000, false]);
C('Bỏ đơn khỏi doanh thu chia thưởng', (await api.call('set_order_bonus', { book_id: TH, order_id: ord.id, exclude: true })).no_bonus, true);
const month2 = await api.call('att_month', { book_id: TH, month: today.slice(0, 7) });
C('Đơn bị bỏ vẫn hiện trong danh sách, không cộng vào doanh thu chung', [month2.revenue_parts.sales, month2.orders.find((o) => o.id === ord.id).no_bonus], [0, true]);
await api.call('set_order_bonus', { book_id: TH, order_id: ord.id, exclude: false });
C('Tính lại đơn vào doanh thu chung', (await api.call('att_month', { book_id: TH, month: today.slice(0, 7) })).revenue_parts.sales, 1700000);
await api.call('set_order_bonus', { book_id: TH, order_id: ord.id, exclude: true });

G('Bảng lương');
const ps = await api.call('create_paysheet', { book_id: TH, name: 'Lương tuần thử', from: d0, to: today });
C('Bảng lương có 4 người', ps.lines, 4);
const la = await line(ps.id, A.code);
// Ăn trưa chỉ tính ngày T2–T6: A đi làm có tick 3 ngày gần nhất (d1 bỏ tick)
const lunchA = [daysAgo(3), daysAgo(2), daysAgo(1)].filter((d) => { const w = new Date(d + 'T00:00:00Z').getUTCDay(); return w >= 1 && w <= 5; }).length * 30000;
C('Lương ÷ 26 × 4,5 công (3,5 ngày đi làm + 1 ngày nghỉ có lương; nghỉ không lương không tính)', la.base, 1125000);
C('Không còn làm thêm / thưởng / giảm trừ', [la.ot, la.bonus, la.deduction], [0, 0, 0]);
C('Ăn trưa: ngày T2–T6 đi làm có tick × 30.000', la.allowance, lunchA);
C('Tổng lương A', la.total, 1125000 + lunchA);
const lb = await line(ps.id, B.code);
C('B: 3 công + tỷ trọng 5% quỹ hoa hồng (= doanh thu chung 5.500.000)', [lb.base, lb.commission, lb.total], [600000, 275000, 875000]);
C('C: nửa công', (await line(ps.id, Cc.code)).total, 50000);
const ld = await line(ps.id, D.code);
C('D: chưa có công, chỉ có hoa hồng tỷ trọng 3%', [ld.base, ld.commission, ld.total], [0, 165000, 165000]);
C('Chi tiết ghi doanh thu chung, quỹ và tỷ trọng', [ld.breakdown.revenue, ld.breakdown.fund_paid, ld.breakdown.share], [5500000, 5500000, 3]);
await api.call('adjust_paysheet_line', { book_id: TH, id: la.id, adjust: 875000 - lunchA, note: 'Thưởng chuyên cần' });
await api.call('recalc_paysheet', { book_id: TH, id: ps.id });
const la2 = await line(ps.id, A.code);
C('Tính lại giữ khoản cộng tay', [la2.adjust, la2.total, la2.breakdown.adjust_note], [875000 - lunchA, 2000000, 'Thưởng chuyên cần']);
// Ứng trước / khoản trừ: từng lần một dòng, tự cập nhật bảng lương tạm tính, hiện chi tiết
const u1 = await api.call('save_pay_deduction', { book_id: TH, employee_id: A.id, ded_date: d1, kind: 'ung_truoc', amount: 300000, note: 'Ứng tiền mặt' });
await api.call('save_pay_deduction', { book_id: TH, employee_id: A.id, ded_date: daysAgo(2), kind: 'khau_tru', amount: 100000, note: 'Mua dép' });
const laD = await line(ps.id, A.code);
C('Ứng / trừ tự trừ vào bảng lương tạm tính, giữ từng dòng', [laD.deduction, laD.total, laD.breakdown.deductions.map((x) => [x.kind, x.amount, x.note])],
  [400000, 1600000, [['ung_truoc', 300000, 'Ứng tiền mặt'], ['khau_tru', 100000, 'Mua dép']]]);
await api.call('save_pay_deduction', { book_id: TH, id: u1.id, employee_id: A.id, ded_date: d1, kind: 'ung_truoc', amount: 500000 });
C('Sửa số tiền ứng', [(await line(ps.id, A.code)).deduction, (await line(ps.id, A.code)).total], [600000, 1400000]);
await api.call('recalc_paysheet', { book_id: TH, id: ps.id });
C('Tính lại vẫn trừ ứng / trừ và giữ cộng tay', [(await line(ps.id, A.code)).deduction, (await line(ps.id, A.code)).total], [600000, 1400000]);
await E('Ứng phải có số tiền', () => api.call('save_pay_deduction', { book_id: TH, employee_id: A.id, ded_date: d1, amount: 0 }), 'số tiền');
for (const x of (await line(ps.id, A.code)).breakdown.deductions) await api.call('delete_pay_deduction', { book_id: TH, id: x.id });
C('Xóa ứng / trừ: lương về như cũ', [(await line(ps.id, A.code)).deduction, (await line(ps.id, A.code)).total], [0, 2000000]);
await api.call('close_paysheet', { book_id: TH, id: ps.id });
const sheet = await api.one('paysheets', TH, [['id', 'eq', ps.id]]);
C('Chốt: tổng và còn phải trả', [sheet.status_label, sheet.total, sheet.unpaid], ['Đã chốt', 3090000, 3090000]);
const exA = await api.one('expenses', TH, [['id', 'eq', (await line(ps.id, A.code)).expense_id]]);
C('Chốt sinh chi phí Lương nhóm Nhân sự', [exA.category, exA.expense_group, exA.amount], ['Lương', 'Nhân sự', 2000000]);
await E('Không sửa chấm công trong kỳ đã chốt', () => api.call('save_timesheet', { book_id: TH, employee_id: A.id, work_date: d1, status: 'nghi_phep' }), 'đã chốt');
await E('Không sửa doanh thu trong kỳ đã chốt', () => api.call('delete_team_revenue', { book_id: TH, id: rv.id }), 'đã chốt');
await E('Không ghi ứng trước vào kỳ đã chốt', () => api.call('save_pay_deduction', { book_id: TH, employee_id: A.id, ded_date: d1, amount: 100000 }), 'đã chốt');
await E('Không đổi tính thưởng của đơn trong kỳ đã chốt', () => api.call('set_order_bonus', { book_id: TH, order_id: ord.id, exclude: false }), 'đã chốt');
await api.call('create_payment', { book_id: TH, request_id: rid(), kind: 'chi_phi', fund_id: fund, amount: 2000000, date: today, allocations: [{ doc_type: 'chi_phi', doc_id: exA.id, amount: 2000000 }] });
const la3 = await line(ps.id, A.code);
C('Trả lương A', [la3.paid, la3.unpaid], [2000000, 0]);
await E('Đã trả lương thì không hủy được', () => api.call('cancel_paysheet', { book_id: TH, id: ps.id }), 'hủy phiếu chi');
const pl = await api.call('rpt_overview', { book_id: TH, from: d0, to: today });
C('Lương vào chi phí vận hành', pl.expenses, 3090000);

const thang = await api.call('create_paysheet', { book_id: TH, name: 'Lương cả tháng', from: d0, to: '2099-12-31', employee_ids: [B.id] });
await api.call('close_paysheet', { book_id: TH, id: thang.id });
const exT = await api.one('expenses', TH, [['id', 'eq', (await line(thang.id, B.code)).expense_id]]);
C('Chốt trước hết kỳ: chi phí ghi ngày không quá hôm nay', exT.exp_date <= today, true);
await api.call('cancel_paysheet', { book_id: TH, id: thang.id });
C('Hủy bảng lương chưa trả: chi phí bị hủy', (await api.one('expenses', TH, [['id', 'eq', exT.id]])).voided, true);

G('Báo cáo');
const rs = await api.call('rpt_staff', { book_id: TH, from: d0, to: today });
C('Báo cáo nhân viên: doanh số, lãi gộp của D', (({ orders, revenue, gross_profit }) => [orders, revenue, gross_profit])(rs.find((x) => x.code === D.code)), [1, 1700000, 800000]);
const eod = await api.call('rpt_end_of_day', { book_id: TH, date: today });
C('Cuối ngày: doanh thu, số lần giao, chi lương', [eod.summary.revenue, eod.summary.deliveries, eod.summary.cash_out], [1700000, 1, 2000000]);
C('Cuối ngày: hàng bán theo mặt hàng', eod.products.map((x) => [x.name, x.qty]), [['Bình hút lộc', 10], ['Đĩa sứ', 2]]);

G('Lương theo giờ, live, fanpage, hoa hồng bậc thang (bảng lương 11/2026 của sổ lương cũ)');
const VG = books.find((b) => b.short_name === 'VG').id;
await api.call('save_staff_settings', { book_id: VG, settings: { std_days: 24, lunch_rate: 25000, live_day_rate: 80000, live_night_rate: 120000,
  comm: { tiers: [{ from: 0, rate: 2 }, { from: 100000000, rate: 2.5 }, { from: 150000000, rate: 3 }], cap_pct: 15, cogs_pct: 50, ads_pct: 15, damage_pct: 10, other_pct: 15 } } });
await api.call('save_staff_settings', { book_id: VG, settings: { lunch_rate: 25000 } });
C('Lưu một phần thiết lập giữ nguyên hoa hồng và giá live', (await api.call('save_staff_settings', { book_id: VG, settings: { std_days: 24 } })).staff_settings.comm.tiers[1].rate, 2.5);
await E('Mốc sau không lớn hơn mốc trước bị chặn', () => api.call('save_staff_settings', { book_id: VG, settings: { comm: { tiers: [{ from: 0, rate: 2 }, { from: 5e7, rate: 3 }, { from: 5e7, rate: 4 }] } } }), 'Mốc 3 phải lớn hơn mốc 2');
await E('Không có mốc nào bị chặn', () => api.call('save_staff_settings', { book_id: VG, settings: { comm: { tiers: [] } } }), 'ít nhất một mốc');
C('Mốc hoa hồng tùy chỉnh: 4 mốc, doanh thu 200 triệu', (await api.call('save_staff_settings', { book_id: VG, settings: { comm: { tiers: [{ from: 0, rate: 1 }, { from: 5e7, rate: 2 }, { from: 1e8, rate: 3 }, { from: 15e7, rate: 4 }] } } })).staff_settings.comm.tiers.length, 4);
C('Quỹ theo 4 mốc', commissionFund({ ...COMM_DEFAULTS, tiers: [{ from: 0, rate: 1 }, { from: 5e7, rate: 2 }, { from: 1e8, rate: 3 }, { from: 15e7, rate: 4 }] }, 2e8).fund, 500000 + 1000000 + 1500000 + 2000000);
await api.call('save_staff_settings', { book_id: VG, settings: { comm: { tiers: COMM_DEFAULTS.tiers } } });
const TG = await api.call('save_employee', { book_id: VG, name: 'NV theo giờ', email: 'gio@nv.vn',
  pay: { type: 'gio', hourly: 60000, live: true, page: 2000000, share: 40, lunch: false } });
const TM = await api.call('save_employee', { book_id: VG, name: 'NV theo tháng', email: 'thang@nv.vn', pay: { type: 'ngay_cong', rate: 12000000, share: 30 } });
C('Hồ sơ lương giờ lưu khung trực page mặc định', (await api.one('employees', VG, [['id', 'eq', TG.id]])).pay,
  { type: 'gio', rate: 0, std_days: null, share: 40, lunch: false, lunch_rate: null, hourly: 60000, live: true, page: 2000000,
    page_win: { wd: ['16:00', '23:00'], sat: ['12:30', '23:00'], sun: ['09:00', '23:00'] } });
await E('Giờ ra trước giờ vào bị chặn', () => api.call('save_timesheet', { book_id: VG, employee_id: TG.id, work_date: '2026-11-03', check_in: '17:00', check_out: '09:00' }), 'Giờ ra');
await E('Ngày lương giờ phải có giờ, live hoặc trực page', () => api.call('save_timesheet', { book_id: VG, employee_id: TG.id, work_date: '2026-11-03' }), 'Nhập giờ vào ca');
const HOURS = { '03': '09:30-17:00', '04': '09:36-16:10', '05': '09:47-16:30', '06': '09:47-16:20', '07': '09:40-16:12', 10: '10:07-16:27', 11: '09:39-16:45',
  12: '10:03-16:23', 13: '09:35-16:32', 14: '09:38-16:31', 16: '09:45-16:44', 17: '09:10-17:20', 18: '10:40-16:50', 19: '09:47-16:42', 20: '09:45-16:39',
  21: '09:45-13:01', 23: '09:30-09:31', 24: '09:37-16:05', 25: '09:13-16:14', 26: '09:20-16:01', 27: '09:20-10:05', 28: '09:20-16:15', 30: '09:10-16:20' };
for (const [d, t] of Object.entries(HOURS)) {
  const [a, z] = t.split('-');
  await api.call('save_timesheet', { book_id: VG, employee_id: TG.id, work_date: `2026-11-${d}`, check_in: a, check_out: z, page_duty: ['23', '27'].includes(d) });
}
// Ngày nghỉ ca vẫn trực page cả ngày (hai thứ Hai)
for (const d of ['02', '09']) await api.call('save_timesheet', { book_id: VG, employee_id: TG.id, work_date: `2026-11-${d}`, page_duty: true });
const pg = await api.one('timesheets', VG, [['employee_id', 'eq', TG.id], ['work_date', 'eq', '2026-11-02']]);
C('Ngày chỉ trực page: không tính công, có cờ trực page', [pg.status, pg.page_duty, pg.hours], ['nghi_khong_phep', 1, 0]);
// Lương tháng: 18 ngày đủ công + 4 nửa ngày = 20 công; 12 ngày có tick ăn trưa
const FULL = ['02', '03', '04', '05', '06', '09', 10, 11, 12, 13, 14, 16, 17, 20, 23, 24, 25, 26]; const HALF = ['07', 18, 19, 21];
const LUNCH = ['05', '09', 10, 11, 12, 16, 17, 20, 23, 24, 25, 26];
for (const d of FULL) await api.call('save_timesheet', { book_id: VG, employee_id: TM.id, work_date: `2026-11-${d}`, status: 'di_lam', lunch: LUNCH.includes(d) });
for (const d of HALF) await api.call('save_timesheet', { book_id: VG, employee_id: TM.id, work_date: `2026-11-${d}`, status: 'nua_ngay', lunch: false });
for (const d of [27, 28, 30]) await api.call('save_timesheet', { book_id: VG, employee_id: TM.id, work_date: `2026-11-${d}`, status: 'nghi_khong_phep' });
await api.call('save_team_revenue', { book_id: VG, rev_date: '2026-11-30', amount: 73535000, note: 'Doanh thu tháng 11' });
const nov = await api.call('create_paysheet', { book_id: VG, from: '2026-11-01', to: '2026-11-30' });
const lg = (await api.q('paysheet_lines', VG, [['paysheet_id', 'eq', nov.id]])).find((l) => l.employee_id === TG.id);
C('Giờ ca chính × 60.000', [lg.breakdown.hours, lg.base], [140.8833, 8453000]);
C('Phụ cấp fanpage 2.000.000 + 2 ngày nghỉ trực page (14 giờ × đơn giá page)', [lg.breakdown.page_off_days, lg.breakdown.page_off_hours, lg.breakdown.page_off, lg.allowance], [2, 14, 113353, 2113353]);
C('Quỹ hoa hồng bậc 1 bị trần 15% lãi đóng góp, tỷ trọng 40%', [lg.breakdown.fund, lg.breakdown.cap, lg.breakdown.capped, lg.commission], [1470700, 1103025, true, 441210]);
C('Thực nhận lương giờ như sổ cũ', lg.total, 11007563);
const lm = (await api.q('paysheet_lines', VG, [['paysheet_id', 'eq', nov.id]])).find((l) => l.employee_id === TM.id);
C('Lương tháng: 20/24 công, 12 ngày ăn trưa × 25.000, hoa hồng 30%', [lm.base, lm.allowance, lm.commission], [10000000, 300000, 330908]);
await api.call('cancel_paysheet', { book_id: VG, id: nov.id });
await api.call('save_timesheet', { book_id: VG, employee_id: TG.id, work_date: '2026-11-30', check_in: '09:10', check_out: '16:20',
  live: [{ t: 'D', in: '12:00', out: '14:00' }, { t: 'N', in: '19:00', out: '21:00' }] });
const lv = await api.call('att_month', { book_id: VG, month: '2026-11' });
const tgRow = lv.employees.find((e) => e.id === TG.id);
C('Live trùng ca chính chỉ trả chênh lệch; live ngoài ca trả đủ giá', [tgRow.summary.live_day, tgRow.summary.live_night, tgRow.pay.live], [40000, 240000, 280000]);
C('Bảng công trả giờ vào / ra và live', lv.entries.find((t) => t.employee_id === TG.id && t.work_date === '2026-11-30').live.length, 2);

G('Quyền');
const nv = await api.user('nv@gomsu.vn');
await api.call('upsert_member', { book_id: TH, email: 'nv@gomsu.vn', role: 'staff', perms: { cham_cong: true } });
const F = await api.call('save_employee', { book_id: TH, name: 'Võ F', email: 'f@nv.vn', pay: { rate: 4680000 } });
api.as(nv);
await E('Quyền chấm công của mình không chấm cho người khác', () => api.call('save_timesheet', { book_id: TH, employee_id: F.id, work_date: today, status: 'di_lam' }), 'Quản lý lương');
await E('Nhân viên không xem được hồ sơ, cách tính lương', () => api.q('employees', TH), 'chưa được cấp quyền xem');
await E('Nhân viên không lập bảng lương', () => api.call('create_paysheet', { book_id: TH, from: d0, to: today }), 'Quản lý lương');
await E('Nhân viên không xem bảng lương', () => api.q('paysheets', TH), 'Quản lý lương');
await E('Nhân viên không nhập doanh thu', () => api.call('save_team_revenue', { book_id: TH, rev_date: today, amount: 1 }), 'Quản lý lương');
await E('Nhân viên không bỏ đơn khỏi doanh thu chia thưởng', () => api.call('set_order_bonus', { book_id: TH, order_id: ord.id, exclude: false }), 'Quản lý lương');

finish('Nhân viên · chấm công · bảng lương');
