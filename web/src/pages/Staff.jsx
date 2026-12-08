// Nhân viên: danh sách nhân viên (lương tháng chia theo công hoặc lương theo giờ + live + phụ cấp fanpage; hoa hồng theo tỷ trọng; ăn trưa),
// bảng lương, thiết lập (công chuẩn, ăn trưa, giá live, quỹ hoa hồng bậc thang có trần).
import React, { useState } from 'react';
import { useApp, useQ, useAction, useRpcData } from '../lib/store.jsx';
import { money, qty as fq, dmy, todayVN, monthStart, monthEnd, match } from '../lib/format.js';
import { exportXlsx } from '../lib/excel.js';
import { PeriodPicker, usePeriod } from '../components/Period.jsx';
import {
  Btn, Pill, Field, Input, TextArea, Select, DateInput, NumInput, Check, Tabs, Search, ErrorBox, Note, Table, Modal, ConfirmBtn, Section, ListPage, FilterBox, RadioList, MonthInput,
} from '../components/ui.jsx';

const shareOf = (p) => p?.share ?? p?.revenue_pct ?? 0;
const payText = (p) => {
  if (!p || p.rate == null) return '—';
  const main = p.type === 'gio' ? `${money(p.hourly)} đ / giờ${p.live ? ' + live' : ''}${p.page ? ` + fanpage ${money(p.page)} đ` : ''}` : `${money(p.rate)} đ / tháng`;
  return `${main}${shareOf(p) ? ` + ${fq(shareOf(p))}% quỹ hoa hồng` : ''}`;
};
const PAGE_WIN = { wd: ['16:00', '23:00'], sat: ['12:30', '23:00'], sun: ['09:00', '23:00'] };
const useEmployees = (all) => useQ('employees', all ? [] : [['active', 'eq', 'true']], 'code', 2000);

// ---------- DANH SÁCH NHÂN VIÊN ----------
export function EmployeesPage() {
  const { open, can } = useApp();
  const [st, setSt] = useState('1'); const [search, setSearch] = useState('');
  const q = useEmployees(true);
  const all = q.data || [];
  const rows = all.filter((e) => String(e.active ? 1 : 0) === st && match(`${e.code} ${e.name} ${e.phone || ''} ${e.title || ''}`, search));
  return (
    <ListPage title="Danh sách nhân viên"
      filters={<FilterBox title="Trạng thái"><RadioList value={st} onChange={setSt} options={[{ value: '1', label: 'Đang làm việc', count: all.filter((e) => e.active).length },
        { value: '0', label: 'Đã nghỉ', count: all.filter((e) => !e.active).length }]} /></FilterBox>}
      search={<Search value={search} onChange={setSearch} placeholder="Tìm theo mã, tên nhân viên" />}
      actions={<>
        <Btn icon="dl" onClick={() => exportXlsx('nhan-vien.xlsx', [{ name: 'Nhân viên', rows: rows.map((e) => ({ ...e, pay_text: payText(e.pay) })), columns: [{ key: 'code', label: 'Mã' },
          { key: 'name', label: 'Tên' }, { key: 'phone', label: 'Điện thoại' }, { key: 'id_no', label: 'CMND/CCCD' }, { key: 'title', label: 'Chức danh' }, { key: 'dept', label: 'Phòng ban' },
          { key: 'start_date', label: 'Ngày vào làm', type: 'date' }, { key: 'pay_text', label: 'Lương' }] }])}>Xuất Excel</Btn>
        {can('quan_ly_luong') && <Btn kind="primary" icon="plus" onClick={() => open('employee', {})}>Nhân viên</Btn>}
      </>}>
      <ErrorBox error={q.error} />
      <Table rows={q.data ? rows : null} empty="Chưa có nhân viên" expand={can('quan_ly_luong') ? (e, close) => <EmployeeForm id={e.id} onClose={close} /> : undefined} columns={[
        { key: 'c', label: 'Mã nhân viên', render: (e) => <><b>{e.code}</b>{!e.user_id && <div className="cell-sub">chưa có tài khoản</div>}</> },
        { key: 'n', label: 'Tên nhân viên', render: (e) => <><div className="cell-main">{e.name}</div><div className="cell-sub">{[e.title, e.dept].filter(Boolean).join(' · ')}</div></> },
        { key: 'p', label: 'Số điện thoại', render: (e) => e.phone || '—' },
        { key: 'i', label: 'Số CMND/CCCD', render: (e) => e.id_no || '—' },
        ...(can('quan_ly_luong') ? [{ key: 'l', label: 'Lương', render: (e) => <span className="small">{payText(e.pay)}</span> }] : []),
      ]} />
    </ListPage>
  );
}

export function EmployeeForm({ id, onClose }) {
  const { rpc, can, settings } = useApp();
  const { run, busy } = useAction();
  const members = useQ('members', [], 'display_name', 200);
  const [tab, setTab] = useState('info');
  const [f, setF] = useState({ code: '', name: '', phone: '', id_no: '', title: '', dept: '', address: '', start_date: todayVN(), user_id: '', email: '', note: '', active: true,
    pay: { type: 'ngay_cong', rate: null, std_days: null, share: null, lunch: true, lunch_rate: null, hourly: null, live: false, page: null, page_win: PAGE_WIN } });
  const [loaded, setLoaded] = useState(!id);
  React.useEffect(() => {
    if (id) rpc('q', { view: 'employees', filters: [['id', 'eq', id]] }).then(([e]) => {
      setF((s) => ({ ...s, ...e, phone: e.phone || '', id_no: e.id_no || '', title: e.title || '', dept: e.dept || '', address: e.address || '', note: e.note || '',
        user_id: e.user_id || '', loaded_user: e.user_id || '', payroll_admin: !!e.payroll_admin, active: !!e.active,
        pay: { ...s.pay, ...(e.pay || {}), share: shareOf(e.pay), page_win: e.pay?.page_win || PAGE_WIN } }));
      setLoaded(true);
    });
  }, [id]);
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));
  const setPay = (k, v) => setF((s) => ({ ...s, pay: { ...s.pay, [k]: v } }));
  return (
    <Modal title={id ? `Nhân viên ${f.code}` : 'Thêm nhân viên'} onClose={onClose} size="lg"
      footer={<><Btn onClick={onClose}>Thôi</Btn><Btn kind="primary" busy={busy} disabled={!loaded} onClick={async () => {
        if (await run('save_employee', { id: id || null, ...f, user_id: f.user_id || null, email: f.user_id ? null : f.email.trim() || null,
          payroll_admin: can('owner') && (f.user_id || f.email.trim()) ? !!f.payroll_admin : undefined, pay: f.pay },
          (x) => (x.invited ? `Đã lưu và gửi link đặt mật khẩu tới ${f.email.trim()}` : 'Đã lưu nhân viên'))) onClose();
      }}>Lưu</Btn></>}>
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'info', label: 'Thông tin' }, { value: 'pay', label: 'Thiết lập lương' }]} />
      {tab === 'info' ? (
        <div className="grid">
          <Field label="Tên nhân viên" required><Input value={f.name} onChange={(v) => set('name', v)} autoFocus={!id} /></Field>
          <Field label="Số điện thoại"><Input value={f.phone} onChange={(v) => set('phone', v)} /></Field>
          <Field label="Số CMND/CCCD"><Input value={f.id_no} onChange={(v) => set('id_no', v)} /></Field>
          <Field label="Chức danh"><Input value={f.title} onChange={(v) => set('title', v)} placeholder="vd. Bán hàng" /></Field>
          <Field label="Phòng ban"><Input value={f.dept} onChange={(v) => set('dept', v)} placeholder="vd. Cửa hàng" /></Field>
          <Field label="Ngày vào làm"><DateInput value={f.start_date} onChange={(v) => set('start_date', v)} /></Field>
          <Field label="Tài khoản đăng nhập" hint="Gắn tài khoản để nhân viên tự chấm công và xem lương của mình"><Select value={f.user_id} onChange={(v) => set('user_id', v)}
            placeholder={f.user_id ? '(không có)' : '(chưa có — nhập email bên dưới)'}
            options={(members.data || []).map((m) => ({ value: m.user_id, label: `${m.display_name || m.email}${m.email ? ` · ${m.email}` : ''}` }))} /></Field>
          {!f.user_id ? (
            <Field label="Email nhân viên" required hint="Nhập email: khi lưu, hệ thống tạo tài khoản và gửi link để nhân viên tự đặt mật khẩu rồi bắt đầu chấm công">
              <Input type="email" value={f.email} onChange={(v) => set('email', v)} placeholder="vd. lan@gmail.com" autoComplete="off" />
            </Field>
          ) : f.user_status === 'invited' && f.user_id === f.loaded_user ? (
            <div className="field"><span className="field-label">Trạng thái tài khoản</span>
              <div className="row gap-s"><Pill tone="warn">Chờ đặt mật khẩu</Pill><span className="small muted">{f.user_email}</span>
                <Btn small icon="refresh" busy={busy} onClick={() => run('resend_employee_invite', { id }, `Đã gửi lại thư mời tới ${f.user_email}`)}>Gửi lại thư mời</Btn></div>
            </div>
          ) : null}
          {can('owner') && (f.user_id || f.email.trim()) && (
            <div className="field field-wide"><Check checked={!!f.payroll_admin} onChange={(v) => set('payroll_admin', v)}>
              <b>Cho quản lý module lương</b> <span className="muted small">— thiết lập lương, ca làm, chấm công, doanh thu nhân viên, bảng lương và xem lương của mọi người (không thấy hàng hóa, đơn hàng, sổ quỹ nếu không có quyền khác)</span>
            </Check></div>
          )}
          <Field label="Địa chỉ" wide><Input value={f.address} onChange={(v) => set('address', v)} /></Field>
          <Field label="Ghi chú" wide><TextArea value={f.note} onChange={(v) => set('note', v)} /></Field>
          {id && <Check checked={f.active} onChange={(v) => set('active', v)}>Đang làm việc</Check>}
        </div>
      ) : (
        <PayForm pay={f.pay} setPay={setPay} lunchDefault={settings?.staff_settings?.lunch_rate || 0} stdDays={settings?.staff_settings?.std_days || 26} />
      )}
    </Modal>
  );
}

// Thiết lập lương: lương tháng chia theo công, hoặc lương theo giờ + live + phụ cấp fanpage; tỷ trọng hoa hồng; ăn trưa.
// Dòng dưới cùng diễn giải bằng số.
function PayForm({ pay, setPay, lunchDefault, stdDays }) {
  const hourly = pay.type === 'gio';
  const days = pay.std_days || stdDays;
  const lunch = pay.lunch !== false ? (pay.lunch_rate ?? lunchDefault) : 0;
  const win = pay.page_win || PAGE_WIN;
  const setWin = (k, i, v) => setPay('page_win', { ...win, [k]: i === 0 ? [v, win[k][1]] : [win[k][0], v] });
  const W = (k, label) => (
    <Field label={label}><div className="row gap-s">
      <Input type="time" value={win[k][0]} onChange={(v) => setWin(k, 0, v)} /><span className="muted">→</span><Input type="time" value={win[k][1]} onChange={(v) => setWin(k, 1, v)} />
    </div></Field>
  );
  return (
    <div className="stack">
      <div className="grid">
        <Field label="Hình thức lương"><Select value={pay.type || 'ngay_cong'} onChange={(v) => setPay('type', v)}
          options={[{ value: 'ngay_cong', label: 'Lương tháng theo công' }, { value: 'gio', label: 'Lương theo giờ + live' }]} /></Field>
        {hourly ? <Field label="Lương giờ (đ / giờ ca chính)" required><NumInput value={pay.hourly} onChange={(v) => setPay('hourly', v)} /></Field> : <>
          <Field label="Lương tháng (đã thỏa thuận)" required><NumInput value={pay.rate} onChange={(v) => setPay('rate', v)} /></Field>
          <Field label="Ngày công chuẩn" hint={`Để trống: theo thiết lập chung (${stdDays})`}><NumInput money={false} min={1} max={31} value={pay.std_days} onChange={(v) => setPay('std_days', v)} /></Field>
        </>}
        <Field label="Tỷ trọng hoa hồng" hint="Phần trăm của quỹ hoa hồng tháng (quỹ bậc thang trên doanh thu chung). 0 = không hưởng">
          <NumInput money={false} suffix="%" min={0} max={100} value={pay.share} onChange={(v) => setPay('share', v)} /></Field>
        {hourly && <Field label="Phụ cấp trực fanpage (đ / tháng)" hint="0 = không trực page"><NumInput min={0} value={pay.page} onChange={(v) => setPay('page', v)} /></Field>}
      </div>
      {hourly && <Check checked={!!pay.live} onChange={(v) => setPay('live', v)}>Có livestream <span className="muted small">— chấm giờ live trưa / tối, giá live đặt ở Thiết lập nhân viên</span></Check>}
      {hourly && pay.page > 0 && <div className="grid">{W('wd', 'Trực page T2–T6')}{W('sat', 'Trực page T7 (tính từ lúc ra ca)')}{W('sun', 'Trực page CN')}</div>}
      <div className="row gap"><Check checked={pay.lunch !== false} onChange={(v) => setPay('lunch', v)}>Hưởng hỗ trợ ăn trưa</Check>
        {pay.lunch !== false && <Field label="Mức ăn trưa mỗi ngày" hint={`Để trống: theo mức chung ${money(lunchDefault)} đ`}>
          <NumInput value={pay.lunch_rate} onChange={(v) => setPay('lunch_rate', v)} style={{ maxWidth: 160 }} /></Field>}</div>
      {hourly
        ? <Note>Lương = <b>{money(pay.hourly)} đ × giờ ca chính</b> (giờ vào → giờ ra){pay.live ? ' + giờ live × giá live (live trùng ca chính chỉ trả phần chênh lệch)' : ''}{pay.page ? ` + phụ cấp fanpage ${money(pay.page)} đ (ngày nghỉ ca vẫn trực page cả ngày được cộng thêm giờ trực từ sáng)` : ''}{shareOf(pay) ? ` + ${fq(shareOf(pay))}% quỹ hoa hồng` : ''}{lunch ? ` + ${money(lunch)} đ ăn trưa mỗi ngày T2–T6 đi làm` : ''}.</Note>
        : <Note>Lương = {money(pay.rate)} ÷ {days} công = <b>{money(pay.rate ? pay.rate / days : 0)} đ mỗi công</b> × số công{shareOf(pay) ? ` + ${fq(shareOf(pay))}% quỹ hoa hồng` : ''}{lunch ? ` + ${money(lunch)} đ ăn trưa mỗi ngày T2–T6 đi làm` : ''}. Nửa ngày = ½ công; nghỉ có phép có lương vẫn tính công.</Note>}
    </div>
  );
}

// ---------- BẢNG LƯƠNG ----------
export function PaysheetsPage() {
  const { open } = useApp();
  const [st, setSt] = useState('');
  const q = useQ('paysheets', [], 'created_at desc', 500);
  const all = q.data || [];
  const rows = all.filter((s) => (st ? s.status === st : s.status !== 'huy'));
  return (
    <ListPage title="Bảng lương"
      filters={<FilterBox title="Trạng thái"><RadioList value={st} onChange={setSt} options={[{ value: '', label: 'Tất cả', count: all.filter((s) => s.status !== 'huy').length },
        ...[['tam', 'Tạm tính'], ['chot', 'Đã chốt'], ['huy', 'Đã hủy']].map(([v, l]) => ({ value: v, label: l, count: all.filter((s) => s.status === v).length }))]} /></FilterBox>}
      actions={<Btn kind="primary" icon="plus" onClick={() => open('paysheet-new', {})}>Bảng tính lương</Btn>}>
      <ErrorBox error={q.error} />
      <Table rows={q.data ? rows : null} empty="Chưa có bảng lương" expand={(s, close) => <PaysheetDetail id={s.id} onClose={close} />} columns={[
        { key: 'c', label: 'Mã', render: (s) => <><div className="cell-main">{s.code}</div><div className="cell-sub">{s.name}</div></> },
        { key: 'k', label: 'Kỳ làm việc', render: (s) => `${dmy(s.period_from)} – ${dmy(s.period_to)}` },
        { key: 'n', label: 'Nhân viên', align: 'right', render: (s) => s.employees },
        { key: 't', label: 'Tổng lương', align: 'right', render: (s) => money(s.total) },
        { key: 'p', label: 'Đã trả', align: 'right', render: (s) => money(s.paid) },
        { key: 'u', label: 'Còn cần trả', align: 'right', render: (s) => money(s.unpaid) },
        { key: 's', label: 'Trạng thái', render: (s) => <Pill tone={s.status === 'chot' ? 'good' : s.status === 'tam' ? 'warn' : 'mute'}>{s.status_label}</Pill> },
      ]} />
    </ListPage>
  );
}

export function PaysheetNewForm({ onClose }) {
  const { open } = useApp();
  const { run, busy } = useAction();
  const [m, setM] = useState(todayVN().slice(0, 7));
  const [r, setR] = useState({ from: monthStart(todayVN()), to: monthEnd(todayVN()) });
  const [name, setName] = useState('');
  const pick = (v) => { setM(v); setR({ from: v + '-01', to: monthEnd(v + '-01') }); };
  return (
    <Modal title="Bảng tính lương" onClose={onClose}
      footer={<><Btn onClick={onClose}>Thôi</Btn><Btn kind="primary" busy={busy} onClick={async () => {
        const x = await run('create_paysheet', { name: name || null, ...r }, (y) => `Đã lập ${y.code} cho ${y.lines} nhân viên`);
        if (x) { onClose(); open('paysheet', { id: x.id }); }
      }}>Tạo bảng lương</Btn></>}>
      <div className="grid">
        <Field label="Tháng"><MonthInput value={m} onChange={pick} /></Field>
        <Field label="Tên bảng lương" hint={`Để trống: Bảng lương ${m.slice(5)}/${m.slice(0, 4)}`}><Input value={name} onChange={setName} /></Field>
        <Field label="Từ ngày"><DateInput value={r.from} onChange={(v) => setR((s) => ({ ...s, from: v }))} /></Field>
        <Field label="Đến ngày"><DateInput value={r.to} onChange={(v) => setR((s) => ({ ...s, to: v }))} /></Field>
      </div>
      <Note>Lương tính cho tất cả nhân viên đang làm việc: lương theo công hoặc theo giờ (+ live, phụ cấp fanpage) + hoa hồng theo tỷ trọng trên quỹ của kỳ + ăn trưa − ứng trước / khoản trừ trong kỳ. Bảng lương tạm tính có thể tính lại khi bổ sung chấm công hoặc doanh thu.</Note>
    </Modal>
  );
}

const breakdownText = (b) => [
  ...(b.type === 'gio'
    ? [`${fq(b.hours ?? 0)} giờ × ${money(b.hourly)}`, b.live_day_hours || b.live_night_hours ? `live trưa ${fq(b.live_day_hours)} giờ, tối ${fq(b.live_night_hours)} giờ` : '',
      b.page_base ? `fanpage ${money(b.page_base)}${b.page_off ? ` + ${b.page_off_days} ngày nghỉ trực page ${money(b.page_off)}` : ''}` : '']
    : [`${fq(b.days ?? 0)} ngày công${b.half_days ? ` (${b.half_days} nửa ngày)` : ''} / ${b.std_days}`,
      b.leave_days ? `${b.leave_days} ngày nghỉ có lương` : '', b.absent_days ? `${b.absent_days} ngày nghỉ không lương` : '']),
  (b.share ?? b.revenue_pct) ? `hoa hồng ${fq(b.share ?? b.revenue_pct)}% × quỹ ${money(b.fund_paid ?? b.revenue)} (doanh thu chung ${money(b.revenue)})` : '',
  b.lunch_amount ? `ăn trưa ${b.lunch_days} ngày` : '', b.adjust_note ? `ghi chú: ${b.adjust_note}` : '',
].filter(Boolean).join(' · ');

// Ứng trước / khoản trừ của dòng bảng lương: từng lần một (thêm ở Bảng chấm công › tên nhân viên)
const DED_LABEL = { ung_truoc: 'Ứng trước', khau_tru: 'Khoản trừ' };
const dedText = (list) => (list || []).map((d) => `${DED_LABEL[d.kind]} ${dmy(d.ded_date)}: ${money(d.amount)}${d.note ? ` (${d.note})` : ''}`).join('; ');

export function PaysheetDetail({ id, onClose }) {
  const { open, can } = useApp();
  const s = useQ('paysheets', [['id', 'eq', id]]);
  const lines = useQ('paysheet_lines', [['paysheet_id', 'eq', id]], 'employee_code', 2000);
  const { run, busy } = useAction();
  const [edit, setEdit] = useState(null);
  const ps = s.data?.[0];
  const tam = ps?.status === 'tam';
  const cols = [{ key: 'employee_code', label: 'Mã NV' }, { key: 'employee_name', label: 'Tên' }, { key: 'base', label: 'Lương chính' }, { key: 'ot', label: 'Live' },
    { key: 'commission', label: 'Hoa hồng' }, { key: 'allowance', label: 'Phụ cấp (ăn trưa, fanpage)' }, { key: 'deduction', label: 'Ứng trước / khoản trừ' }, { key: 'deduction_detail', label: 'Chi tiết ứng / trừ' }, { key: 'adjust', label: 'Cộng/trừ thêm' }, { key: 'total', label: 'Tổng lương' }, { key: 'paid', label: 'Đã trả' }, { key: 'unpaid', label: 'Còn cần trả' }];
  return (
    <Modal title={ps ? `${ps.code} · ${ps.name}` : 'Bảng lương'} subtitle={ps ? `Kỳ ${dmy(ps.period_from)} – ${dmy(ps.period_to)} · ${ps.status_label}` : ''} onClose={onClose} size="xl"
      footer={ps && <>
        {ps.status !== 'huy' && <ConfirmBtn kind="danger" icon="x" busy={busy} onConfirm={() => run('cancel_paysheet', { id }, 'Đã hủy bảng lương')}>Hủy bảng lương</ConfirmBtn>}
        <span className="grow" />
        <Btn icon="dl" onClick={() => exportXlsx(`${ps.code}.xlsx`, [{ name: ps.code, rows: (lines.data || []).map((l) => ({ ...l, deduction_detail: dedText(l.breakdown?.deductions) })), columns: cols }])}>Xuất Excel</Btn>
        {tam && <Btn icon="refresh" busy={busy} onClick={() => run('recalc_paysheet', { id }, 'Đã tính lại')}>Tính lại</Btn>}
        {tam && <ConfirmBtn kind="primary" busy={busy} onConfirm={() => run('close_paysheet', { id }, 'Đã chốt bảng lương')}>Chốt bảng lương</ConfirmBtn>}
      </>}>
      {ps && <div className="kpis kpis-3">
        <div className="kpi"><span className="kpi-label">Tổng lương</span><span className="kpi-value">{money(ps.total)}</span></div>
        <div className="kpi"><span className="kpi-label">Đã trả</span><span className="kpi-value">{money(ps.paid)}</span></div>
        <div className="kpi"><span className="kpi-label">Còn cần trả</span><span className="kpi-value">{money(ps.unpaid)}</span></div>
      </div>}
      {tam && <Note>Tạm tính: bổ sung chấm công rồi bấm “Tính lại”. Ứng trước / khoản trừ thêm ở Bảng chấm công › tên nhân viên, tự cập nhật vào đây. Chốt bảng lương sẽ ghi chi phí “Lương” cho từng người (nhóm Nhân sự) và khóa chấm công trong kỳ.</Note>}
      <ErrorBox error={lines.error} />
      <Table rows={lines.data} empty="Không có nhân viên" foot={lines.data ? { t: money(lines.data.reduce((x, l) => x + l.total, 0)) } : null} columns={[
        { key: 'n', label: 'Nhân viên', render: (l) => <><div className="cell-main">{l.employee_name}</div><div className="cell-sub">{breakdownText(l.breakdown || {})}</div></> },
        { key: 'b', label: 'Lương chính', align: 'right', render: (l) => money(l.base) },
        { key: 'o', label: 'Live', align: 'right', render: (l) => money(l.ot) },
        { key: 'h', label: 'Hoa hồng', align: 'right', render: (l) => money(l.commission + l.bonus) },
        { key: 'a', label: 'Phụ cấp', align: 'right', render: (l) => money(l.allowance) },
        { key: 'd', label: 'Ứng / trừ', align: 'right', render: (l) => (l.deduction ? <><span className="bad">{money(-l.deduction)}</span>
          {(l.breakdown?.deductions || []).map((d) => <div key={d.id} className="cell-sub">{DED_LABEL[d.kind]} {dmy(d.ded_date)}: {money(d.amount)}{d.note ? ` · ${d.note}` : ''}</div>)}</> : '—') },
        { key: 'j', label: 'Cộng/trừ thêm', align: 'right', render: (l) => (edit?.id === l.id
          ? <div className="row gap-s" style={{ justifyContent: 'flex-end' }}><NumInput value={edit.adjust} onChange={(v) => setEdit((e) => ({ ...e, adjust: v }))} style={{ maxWidth: 120 }} />
            <Input value={edit.note} onChange={(v) => setEdit((e) => ({ ...e, note: v }))} placeholder="Lý do" style={{ maxWidth: 120 }} />
            <Btn small kind="primary" busy={busy} onClick={async () => { if (await run('adjust_paysheet_line', { id: l.id, adjust: edit.adjust || 0, note: edit.note }, 'Đã cập nhật')) setEdit(null); }}>Lưu</Btn></div>
          : <>{money(l.adjust)}{tam && <button type="button" className="link-btn small" style={{ marginLeft: 6 }} onClick={() => setEdit({ id: l.id, adjust: l.adjust, note: l.breakdown?.adjust_note || '' })}>sửa</button>}</>) },
        { key: 't', label: 'Tổng lương', align: 'right', render: (l) => <b>{money(l.total)}</b> },
        { key: 'u', label: 'Còn cần trả', align: 'right', render: (l) => (ps?.status === 'chot' ? (l.unpaid > 0 ? money(l.unpaid) : <Pill tone="good">Đã trả</Pill>) : '—') },
        { key: 'x', label: '', render: (l) => ps?.status === 'chot' && l.unpaid > 0 && can('thu_chi') && l.expense_id
          && <Btn small onClick={() => open('payment', { kind: 'chi_phi', alloc: { doc_type: 'chi_phi', doc_id: l.expense_id, code: `${ps.code} · ${l.employee_name}`, amount: l.unpaid } })}>Trả lương</Btn> },
      ]} />
    </Modal>
  );
}

// ---------- THIẾT LẬP NHÂN VIÊN ----------
// Mặc định trùng với máy chủ (staff.js: STAFF_DEFAULTS, COMM_DEFAULTS) khi sổ chưa lưu thiết lập
const DEF = { std_days: 26, lunch_rate: 0, live_day_rate: 0, live_night_rate: 0 };
const COMM_DEF = { cap_pct: 15, cogs_pct: 50, ads_pct: 15, damage_pct: 10, other_pct: 15 };
export function StaffSettingsPage({ go }) {
  const { settings, loadBooks, can } = useApp();
  const { run, busy } = useAction();
  const cur = settings.staff_settings || {};
  const [f, setF] = useState({ ...DEF, ...cur, comm: { ...COMM_DEF, ...(cur.comm || {}) } });
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));
  const setC = (k, v) => setF((s) => ({ ...s, comm: { ...s.comm, [k]: v } }));
  const P = (k, label, hint) => <Field label={label} hint={hint}><NumInput money={false} suffix="%" min={0} max={100} value={f.comm[k]} onChange={(v) => setC(k, v)} /></Field>;
  const c = f.comm; const margin = 100 - (+c.cogs_pct || 0) - (+c.ads_pct || 0) - (+c.damage_pct || 0) - (+c.other_pct || 0);
  return (
    <>
      <div className="page-head"><div className="grow"><h1 className="page-title">Thiết lập nhân viên</h1></div>
        {can('owner') && <Btn icon="users" onClick={() => go('cai-dat', 'users')}>Tài khoản đăng nhập & quyền</Btn>}</div>
      <Section title="Tính công và lương">
        <div className="grid">
          <Field label="Ngày công chuẩn mỗi tháng"><NumInput money={false} min={1} max={31} value={f.std_days} onChange={(v) => set('std_days', v)} /></Field>
          <Field label="Hỗ trợ ăn trưa (đ / ngày đi làm T2–T6)" hint="0 = không hỗ trợ. Từng nhân viên đặt mức riêng hoặc tắt ở Thiết lập lương"><NumInput min={0} value={f.lunch_rate} onChange={(v) => set('lunch_rate', v)} /></Field>
          <Field label="Live trưa (đ / giờ)" hint="Cho nhân viên lương theo giờ có livestream"><NumInput min={0} value={f.live_day_rate} onChange={(v) => set('live_day_rate', v)} /></Field>
          <Field label="Live tối (đ / giờ)"><NumInput min={0} value={f.live_night_rate} onChange={(v) => set('live_night_rate', v)} /></Field>
        </div>
        <div className="small muted">Ngày nghỉ có phép có lương luôn tính công; nghỉ có phép không lương không tính.</div>
      </Section>
      <Section title="Quỹ hoa hồng">
        <div className="grid">
          {P('cap_pct', 'Trần (% lãi đóng góp)', 'Quỹ không vượt quá % này của lãi đóng góp')}
          {P('cogs_pct', 'Giá vốn (% doanh thu)')}{P('ads_pct', 'Quảng cáo (% doanh thu)')}{P('damage_pct', 'Hỏng/hủy (% doanh thu)')}{P('other_pct', 'Biến phí khác (% doanh thu)')}
        </div>
        <div className="small muted">Lãi đóng góp = doanh thu chung × {fq(margin)}%. Quỹ tháng = tổng theo các mốc doanh thu (sửa ở Bảng chấm công › Doanh thu & hoa hồng), tối đa {fq(c.cap_pct)}% lãi đóng góp; mỗi nhân viên nhận tỷ trọng % của quỹ (đặt ở hồ sơ hoặc Bảng chấm công › Doanh thu & hoa hồng).</div>
      </Section>
      <div><Btn kind="primary" busy={busy} onClick={async () => {
        const n = (v) => Number(v) || 0;
        if (await run('save_staff_settings', { settings: { std_days: n(f.std_days) || 26, lunch_rate: n(f.lunch_rate), live_day_rate: n(f.live_day_rate), live_night_rate: n(f.live_night_rate),
          comm: Object.fromEntries(Object.entries(c).filter(([k]) => k !== 'tiers').map(([k, v]) => [k, n(v)])) } }, 'Đã lưu thiết lập')) loadBooks();
      }}>Lưu thiết lập</Btn></div>
    </>
  );
}

// Báo cáo nhân viên (trang Báo cáo): doanh số, lãi gộp, số đơn theo kỳ
export function StaffReport() {
  const { can } = useApp();
  const [period, setPeriod] = usePeriod('month');
  const q = useRpcData('rpt_staff', { from: period.from, to: period.to });
  const rows = q.data; const err = q.error;
  const cost = can('xem_gia_von');
  return (
    <div className="stack">
      <div className="row gap"><PeriodPicker value={period} onChange={setPeriod} /><span className="grow" />
        <Btn icon="dl" disabled={!rows} onClick={() => exportXlsx('bao-cao-nhan-vien.xlsx', [{ name: 'Nhân viên', rows, columns: [{ key: 'code', label: 'Mã' }, { key: 'name', label: 'Tên' },
          { key: 'orders', label: 'Số đơn' }, { key: 'revenue', label: 'Doanh số' }, ...(cost ? [{ key: 'gross_profit', label: 'Lãi gộp' }] : [])] }])}>Xuất Excel</Btn></div>
      <ErrorBox error={err} />
      <Note>Doanh số chỉ tính đơn đã giao đủ và khách đã trả đủ tiền, vào ngày thu đủ (hàng giao trước 01/12/2026 tính theo ngày giao), trừ hàng trả lại, cho người bán ghi trên đơn trùng tên hoặc mã nhân viên.</Note>
      <Table rows={rows} empty="Chưa có nhân viên" foot={rows ? { r: money(rows.reduce((s, x) => s + x.revenue, 0)) } : null} columns={[
        { key: 'n', label: 'Nhân viên', render: (x) => <><div className="cell-main">{x.name}</div><div className="cell-sub">{x.code}{!x.active ? ' · đã nghỉ' : ''}</div></> },
        { key: 'o', label: 'Số đơn', align: 'right', render: (x) => x.orders },
        { key: 'r', label: 'Doanh số', align: 'right', render: (x) => money(x.revenue) },
        ...(cost ? [{ key: 'g', label: 'Lãi gộp', align: 'right', render: (x) => money(x.gross_profit) }] : []),
      ]} />
    </div>
  );
}
