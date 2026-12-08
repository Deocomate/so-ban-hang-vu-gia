// Kiểm thử: nhân viên tự chấm công theo ngày (đủ công, nửa ngày, nghỉ), hoa hồng trong lương tạm tính, quyền xem công và lương theo tháng
import { freshDb, makeApi, suite, finish, TODAY, daysAgo } from './harness.js';
import { addDays } from '../src/lib/context.js';

const { G, C, E } = suite();
freshDb();
const api = makeApi();
const owner = await api.user('chu@gomsu.vn');
api.as(owner);
const books = await api.call('bootstrap');
const TH = books.find((b) => b.short_name === 'TH').id;
const VG = books.find((b) => b.short_name === 'VG').id;
const today = TODAY();
const month = today.slice(0, 7);
// Ngày đã qua trong cùng tháng (đầu tháng thì dùng chính hôm nay)
const past = today.slice(8) === '01' ? today : daysAgo(1);

const lan = await api.user('lan@gomsu.vn');
const hoa = await api.user('hoa@gomsu.vn');
const hr = await api.user('nhansu@gomsu.vn');
for (const e of ['lan@gomsu.vn', 'hoa@gomsu.vn']) await api.call('upsert_member', { book_id: TH, email: e, role: 'staff', perms: {} });
await api.call('upsert_member', { book_id: TH, email: 'nhansu@gomsu.vn', role: 'staff', perms: { cham_cong: true } });
const L = await api.call('save_employee', { book_id: TH, name: 'Lan', user_id: lan, pay: { type: 'ngay_cong', rate: 2600000, std_days: 26 } });
const H = await api.call('save_employee', { book_id: TH, name: 'Hoa', user_id: hoa, pay: { type: 'co_dinh', rate: 5000000 } });

G('Sổ cho biết tài khoản có hồ sơ nhân viên');
api.as(lan);
C('Lan có employee_id ở sổ TH', (await api.call('my_books')).find((b) => b.id === TH).employee_id, L.id);
api.as(hr);
C('Nhân sự chưa gắn hồ sơ', (await api.call('my_books')).find((b) => b.id === TH).employee_id, null);

G('Nhân viên tự chấm hôm nay');
api.as(lan);
await E('Chưa được tick quyền chấm công thì không tự chấm được', () => api.call('att_save_day', { book_id: TH, employee_id: L.id, work_date: today, status: 'di_lam' }), 'chưa được cấp quyền chấm công');
await E('Chưa được tick quyền chấm công thì không xem bảng công', () => api.call('att_month', { book_id: TH, month }), 'chưa được cấp quyền chấm công');
api.as(owner);
for (const e of ['lan@gomsu.vn', 'hoa@gomsu.vn']) await api.call('upsert_member', { book_id: TH, email: e, role: 'staff', perms: { cham_cong: true } });
api.as(lan);
await api.call('att_save_day', { book_id: TH, employee_id: L.id, work_date: today, status: 'di_lam', check_in: '08:00' });
const m1 = await api.call('att_month', { book_id: TH, month });
const t1 = m1.entries.find((t) => t.work_date === today);
C('Dòng tự chấm: đủ công, lương tháng không lưu giờ vào', [t1.status, t1.check_in, t1.self_marked], ['di_lam', null, 1]);
C('Ngày mới chấm mặc định không tính ăn trưa', t1.no_lunch, 1);
await api.call('att_save_day', { book_id: TH, employee_id: L.id, work_date: today, status: 'di_lam', lunch: true });
C('Nhân viên không tự bật ăn trưa', (await api.call('att_month', { book_id: TH, month })).entries.find((t) => t.work_date === today).no_lunch, 1);
await E('Không tự chấm ở sổ không phải thành viên', () => api.call('att_save_day', { book_id: VG, employee_id: L.id, work_date: today, status: 'di_lam' }), 'không có quyền');

G('Nhân viên chỉ xem và chấm của mình');
C('Lan chỉ thấy chính mình, thấy lương của mình', [m1.employees.map((e) => e.name), m1.can_manage, m1.can_pay, !!m1.employees[0].pay], [['Lan'], false, false, true]);
await api.call('att_save_day', { book_id: TH, employee_id: L.id, work_date: past, status: 'nua_ngay', ot_hours: 5, note: 'Chiều đi khám' });
const half = (await api.call('att_month', { book_id: TH, month })).entries.find((t) => t.work_date === past && t.status === 'nua_ngay');
C('Nửa ngày, giữ ghi chú', [half.status, half.note], ['nua_ngay', 'Chiều đi khám']);
await E('Không chấm cho người khác', () => api.call('att_save_day', { book_id: TH, employee_id: H.id, work_date: past, status: 'di_lam' }), 'chính mình');
await E('Không chấm ngày tương lai', () => api.call('att_save_day', { book_id: TH, employee_id: L.id, work_date: '2099-01-01', status: 'di_lam' }), 'chưa tới');
await E('Nhân viên không xem bảng công qua truy vấn chung', () => api.q('timesheets', TH), 'Quản lý lương');

G('Quyền chấm công chỉ cho chính mình: không xem, không chấm cho cả nhóm');
api.as(hr);
const m2 = await api.call('att_month', { book_id: TH, month });
C('Chưa gắn hồ sơ: không thấy ai, không quản lý', [m2.employees.length, m2.can_manage], [0, false]);
await E('Không chấm cho người khác', () => api.call('att_save_day', { book_id: TH, employee_id: H.id, work_date: past, status: 'di_lam' }), 'chưa gắn');
api.as(owner);
await api.call('att_save_day', { book_id: TH, employee_id: H.id, work_date: past, status: 'di_lam' });
const hRow = (await api.call('att_month', { book_id: TH, month })).entries.filter((t) => t.employee_id === H.id).find((t) => t.work_date === past);
C('Quản lý chấm: không đánh dấu tự chấm', [hRow.self_marked, hRow.status], [0, 'di_lam']);
C('Người chỉ có quyền chấm công không thấy doanh thu', m2.revenues.length, 0);

G('Chủ cửa hàng xem công và lương cả nhóm');
api.as(owner);
const m3 = await api.call('att_month', { book_id: TH, month });
const lanRow = m3.employees.find((e) => e.name === 'Lan');
const sameDay = past === today;
C('Công của Lan: 1 ngày + nửa ngày (chỉ nửa ngày nếu cùng ngày)', lanRow.summary.days, sameDay ? 0.5 : 1.5);
C('Lương tạm tính theo công', lanRow.pay.base, (sameDay ? 0.5 : 1.5) * 100000);
C('Đếm số lần tự chấm', lanRow.summary.self_count, sameDay ? 1 : 2);
C('Chủ thấy lương theo công của Hoa', m3.employees.find((e) => e.name === 'Hoa').pay.base, Math.round(5000000 / 26));
await api.call('att_save_day', { book_id: TH, employee_id: H.id, work_date: past, status: 'xoa' });
C('Bỏ chấm (về Chưa chấm) xoá dòng', (await api.call('att_month', { book_id: TH, month })).entries.filter((t) => t.employee_id === H.id && t.work_date === past).length, 0);

G('Hoa hồng trong lương tạm tính');
// Quỹ hoa hồng = 100% doanh thu chung, không trần → tỷ trọng 5% = 5% doanh thu chung
await api.call('save_staff_settings', { book_id: TH, settings: { comm: { tiers: [{ from: 0, rate: 100 }], cap_pct: 100, cogs_pct: 0, ads_pct: 0, damage_pct: 0, other_pct: 0 } } });
await api.call('set_commission_share', { book_id: TH, employee_id: L.id, share: 5 });
await api.call('save_team_revenue', { book_id: TH, rev_date: today, amount: 4000000, note: 'Doanh thu cửa hàng' });
await api.call('save_team_revenue', { book_id: TH, rev_date: past, amount: 1000000 });
const m5 = await api.call('att_month', { book_id: TH, month });
const lanRev = m5.employees.find((e) => e.name === 'Lan');
C('Lương tạm tính cộng hoa hồng tỷ trọng 5% đến hiện tại', [lanRev.summary.revenue, lanRev.summary.share, lanRev.pay.commission, lanRev.pay.total], [5000000, 5, 250000, lanRev.pay.base + 250000 + lanRev.pay.lunch]);
C('Chủ thấy quỹ hoa hồng của kỳ', m5.commission.paid, 5000000);
C('Chủ thấy các lần nhập doanh thu chung', [m5.revenues.length, m5.team_revenue], [2, 5000000]);
api.as(lan);
const m6 = await api.call('att_month', { book_id: TH, month });
C('Nhân viên thấy tổng doanh thu chung và hoa hồng của mình, không thấy chi tiết', [m6.revenues.length, m6.team_revenue, m6.employees[0].pay.commission, m6.commission], [0, 5000000, 250000, null]);
api.as(owner);

G('Khoá kỳ đã chốt');
const ps = await api.call('create_paysheet', { book_id: TH, from: `${month}-01`, to: today });
await api.call('close_paysheet', { id: ps.id });
api.as(lan);
const m4 = await api.call('att_month', { book_id: TH, month });
C('Lưới tháng biết kỳ đã chốt', m4.locks.length, 1);
C('Nhân viên thấy phiếu lương của mình', [m4.payslips.length, m4.payslips[0].code], [1, ps.code || m4.payslips[0].code]);
await E('Kỳ đã chốt không tự chấm lại được', () => api.call('att_save_day', { book_id: TH, employee_id: L.id, work_date: today, status: 'nghi_phep' }), 'đã chốt');

G('Thêm nhân viên kèm email: mời đặt mật khẩu để chấm công');
api.as(owner);
const N = await api.call('save_employee', { book_id: TH, name: 'Ngọc Mới', email: 'Ngoc.Moi@gomsu.vn', pay: { type: 'ngay_cong', rate: 5200000 } });
const nu = (await api.sql(`select id, status from users where email = 'ngoc.moi@gomsu.vn'`))[0];
C('Tạo tài khoản chờ kích hoạt và gắn vào hồ sơ', [N.invited, N.user_id, nu.status], [true, nu.id, 'invited']);
C('Mã nhân viên lấy từ email (không nhập tay)', [N.code, L.code], ['ngoc.moi@gomsu.vn', 'lan@gomsu.vn']);
C('Sửa hồ sơ không đổi được mã tay', (await api.call('save_employee', { book_id: TH, id: N.id, code: 'X1', name: 'Ngọc Mới', user_id: N.user_id })).code, 'ngoc.moi@gomsu.vn');
const mem = (await api.sql(`select role, perms from book_members where book_id = ? and user_id = ?`, [TH, nu.id]))[0];
C('Vào sổ là nhân viên, không có quyền nghiệp vụ', [mem.role, mem.perms], ['staff', '{}']);
const mail = (await api.sql(`select subject, body from mail_outbox where to_email = 'ngoc.moi@gomsu.vn' order by id desc limit 1`))[0];
C('Thư mời có link đặt mật khẩu và link chấm công', [mail.subject, /#tai-khoan\/nhan-loi-moi\//.test(mail.body), /#cham-cong-cua-toi/.test(mail.body)], ['Lời mời chấm công trên Sổ bán hàng gốm', true, true]);
C('Danh sách nhân viên biết tài khoản đang chờ kích hoạt', (await api.one('employees', TH, [['id', 'eq', N.id]])).user_status, 'invited');
await api.call('resend_employee_invite', { book_id: TH, id: N.id });
C('Gửi lại thư mời', (await api.sql(`select count(*) n from mail_outbox where to_email = 'ngoc.moi@gomsu.vn'`))[0].n, 2);
await E('Một tài khoản không gắn cho 2 nhân viên', () => api.call('save_employee', { book_id: TH, name: 'Ngọc trùng', email: 'ngoc.moi@gomsu.vn' }), 'đã gắn với nhân viên');
await E('Email sai bị chặn', () => api.call('save_employee', { book_id: TH, name: 'X', email: 'khong-phai-email' }), 'Email không hợp lệ');
const outsider = await api.user('ngoai@gomsu.vn');
const O = await api.call('save_employee', { book_id: TH, name: 'Người có sẵn', email: 'ngoai@gomsu.vn' });
C('Email đã có tài khoản: gắn luôn, không gửi thư mời', [O.user_id, O.invited], [outsider, false]);
await E('Nhân viên đã kích hoạt thì không gửi lại thư mời', () => api.call('resend_employee_invite', { book_id: TH, id: O.id }), 'đã kích hoạt');
api.as(hr);
await E('Chỉ người quản lý lương thêm nhân viên kèm email', () => api.call('save_employee', { book_id: TH, name: 'Y', email: 'y@gomsu.vn' }), 'Quản lý lương');

G('Tài khoản chỉ chấm công không xem module khác');
api.as(lan);
await E('Nhân viên chấm công không xem hàng hóa', () => api.q('products', TH), 'chưa được cấp quyền xem');
await E('Nhân viên chấm công không xem khách hàng', () => api.q('customers', TH), 'chưa được cấp quyền xem');
await E('Nhân viên chấm công không xem nhà cung cấp', () => api.q('suppliers', TH), 'chưa được cấp quyền xem');
api.as(hr);
await E('Người chỉ có quyền chấm công không xem hàng hóa', () => api.q('products', TH), 'chưa được cấp quyền xem');
await E('Người chỉ chấm công của mình không xem danh sách nhân viên', () => api.q('employees', TH), 'chưa được cấp quyền xem');

G('Cấp nhanh quyền quản lý lương');
api.as(owner);
await api.call('save_employee', { book_id: TH, id: H.id, name: 'Hoa', user_id: hoa, pay: { type: 'co_dinh', rate: 5000000 }, payroll_admin: true });
C('Hồ sơ ghi nhận người quản lý lương', (await api.one('employees', TH, [['id', 'eq', H.id]])).payroll_admin, 1);
api.as(hoa);
C('Người quản lý lương xem được bảng lương', Array.isArray(await api.q('paysheets', TH)), true);
C('Người quản lý lương thấy lương của mọi người', (await api.call('att_month', { book_id: TH, month })).employees.every((e) => e.pay), true);
await E('Người quản lý lương vẫn không xem hàng hóa', () => api.q('products', TH), 'chưa được cấp quyền xem');
await E('Người quản lý lương không tự cấp quyền cho người khác', () => api.call('save_employee', { book_id: TH, id: L.id, name: 'Lan', user_id: lan, pay: { type: 'ngay_cong', rate: 2600000 }, payroll_admin: true }), 'Chỉ chủ cửa hàng');
api.as(owner);
await api.call('save_employee', { book_id: TH, id: H.id, name: 'Hoa', user_id: hoa, pay: { type: 'co_dinh', rate: 5000000 }, payroll_admin: false });
api.as(hoa);
await E('Bỏ quyền thì không xem bảng lương nữa', () => api.q('paysheets', TH), 'Quản lý lương');

G('Hỗ trợ ăn trưa');
api.as(owner);
await api.call('save_staff_settings', { book_id: TH, settings: { std_days: 26, lunch_rate: 30000 } });
const pmFrom = (() => { const d = new Date(`${month}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 10); })();
const pm = pmFrom.slice(0, 7);
const K = await api.call('save_employee', { book_id: TH, name: 'Khánh', email: 'khanh@nv.vn', pay: { type: 'ngay_cong', rate: 2600000 } });
const R = await api.call('save_employee', { book_id: TH, name: 'Riêng', email: 'rieng@nv.vn', pay: { type: 'ngay_cong', rate: 2600000, lunch_rate: 25000 } });
const X = await api.call('save_employee', { book_id: TH, name: 'Không ăn', email: 'khongan@nv.vn', pay: { type: 'ngay_cong', rate: 2600000, lunch: false } });
// Ăn trưa chỉ tính T2–T6: dùng 4 ngày T2–T6 đầu tiên của tháng trước
const wdays = []; for (let i = 1; wdays.length < 4; i++) { const d = `${pm}-${String(i).padStart(2, '0')}`; const w = new Date(d + 'T00:00:00Z').getUTCDay(); if (w >= 1 && w <= 5) wdays.push(d); }
for (const [i, st] of [[1, 'di_lam'], [2, 'nua_ngay'], [3, 'di_lam'], [4, 'nghi_phep']]) {
  const d = wdays[i - 1];
  for (const e of [K, R, X]) await api.call('att_save_day', { book_id: TH, employee_id: e.id, work_date: d, status: st, lunch: i !== 3 });
}
const lm = await api.call('att_month', { book_id: TH, month: pm });
const lunchOf = (e) => lm.employees.find((x) => x.id === e.id);
C('Mức chung: 2 ngày có ăn trưa × 30.000 (ngày bỏ tick và ngày phép không tính)', [lunchOf(K).summary.lunch_days, lunchOf(K).summary.lunch_amount], [2, 60000]);
C('Mức riêng của nhân viên', lunchOf(R).summary.lunch_amount, 50000);
C('Nhân viên không hưởng ăn trưa', lunchOf(X).summary.lunch_amount, 0);
C('Ăn trưa cộng vào lương tạm tính', lunchOf(K).pay.lunch, 60000);
C('Bảng công trả mức ăn trưa chung', lm.settings.lunch_rate, 30000);

G('Ứng trước và phiếu lương theo tháng đang xem');
await api.call('save_pay_deduction', { book_id: TH, employee_id: L.id, ded_date: wdays[0], kind: 'ung_truoc', amount: 200000, note: 'Ứng lần 1' });
await api.call('save_pay_deduction', { book_id: TH, employee_id: L.id, ded_date: wdays[1], kind: 'ung_truoc', amount: 150000 });
await api.call('create_paysheet', { book_id: TH, name: 'Lương tháng trước', from: `${pm}-01`, to: addDays(`${month}-01`, -1) });
api.as(lan);
await E('Nhân viên không tự ghi ứng trước', () => api.call('save_pay_deduction', { book_id: TH, employee_id: L.id, ded_date: wdays[0], amount: 1 }), 'Quản lý lương');
const lp = await api.call('att_month', { book_id: TH, month: pm });
const me = lp.employees.find((e) => e.id === L.id);
C('Nhân viên thấy từng lần ứng của mình, trừ vào lương tạm tính', [me.pay.deductions.map((x) => x.amount), me.pay.deduction], [[200000, 150000], 350000]);
C('Phiếu lương tháng trước hiện ở tháng trước, có chi tiết ứng', [lp.payslips.map((x) => x.name), lp.payslips[0].deduction, lp.payslips[0].breakdown.deductions.length], [['Lương tháng trước'], 350000, 2]);
C('Tháng này chỉ hiện phiếu lương của tháng này', (await api.call('att_month', { book_id: TH, month })).payslips.every((x) => x.period_from >= `${month}-01`), true);
await E('Nhân viên không đổi thiết lập lương', () => api.call('save_staff_settings', { book_id: TH, settings: { std_days: 26, lunch_rate: 99999 } }), 'Quản lý lương');

finish('Chấm công tự phục vụ · quyền xem công/lương');
