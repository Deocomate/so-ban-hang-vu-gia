// Khách Messenger: người nhắn vào Page Facebook (đến từ quảng cáo nào, đã tư vấn chưa, SĐT, ghi chú, xem lại tin nhắn)
// và kịch bản trả lời tự động theo từng quảng cáo nhắn tin (lời chào, ảnh + thông tin hàng từ Hàng hóa, câu hỏi gợi ý).
import React, { useEffect, useMemo, useState } from 'react';
import { useApp, useRpcData, useAction } from '../lib/store.jsx';
import { money, dmyhm } from '../lib/format.js';
import { Btn, Field, Input, TextArea, Check, Note, Table, Modal, Pill, Tabs, usePageTab, ErrorBox, Picker, Select, Search, Icon } from '../components/ui.jsx';

const STATUS = { moi: ['Chưa tư vấn', 'warn'], da_tu_van: ['Đã tư vấn', 'info'], tiem_nang: ['Tiềm năng', 'good'], chot_don: ['Đã chốt đơn', 'good'], khong_phu_hop: ['Không phù hợp', 'neutral'] };
const MODE = { tat: 'Tắt', thu: 'Thử', bat: 'Bật' };
const leadName = (l) => l.name || `Khách …${String(l.psid).slice(-4)}`;
const adLabel = (l) => l.script_name || l.ad_title || (l.ad_id ? `Quảng cáo ${l.ad_id}` : '');

export function FbLeadsPage(nav) {
  const [tab, setTab] = usePageTab(nav, 'khach', ['khach', 'kich-ban']);
  return (
    <>
      <div className="page-head"><div className="grow"><h1 className="page-title">Khách Messenger</h1>
        <div className="page-sub">Người nhắn vào Page Facebook: đến từ quảng cáo nào, đã được tư vấn chưa. Trả lời khách vẫn làm trong hộp thư Meta; nhân viên trả lời xong, khách tự chuyển sang “Đã tư vấn”.</div></div></div>
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'khach', label: 'Khách' }, { value: 'kich-ban', label: 'Kịch bản quảng cáo' }]} />
      {tab === 'khach' ? <Leads go={nav.go} /> : <Scripts />}
    </>
  );
}

// ---------- Danh sách khách ----------
function Leads({ go }) {
  const { can } = useApp();
  const [status, setStatus] = useState(''); const [ad, setAd] = useState('');
  const [q, setQ] = useState(''); const [term, setTerm] = useState('');
  useEffect(() => { const t = setTimeout(() => setTerm(q.trim()), 300); return () => clearTimeout(t); }, [q]);
  const r = useRpcData('fb_leads', { status: status || null, ad_id: ad || null, q: term });
  const [open, setOpen] = useState(null);
  const d = r.data;
  const total = d ? Object.values(d.counts).reduce((a, b) => a + b, 0) : null;
  const adOpts = useMemo(() => [{ value: '', label: 'Mọi quảng cáo' }, ...(d?.ads || []).map((a) => ({ value: a.ad_id, label: `${a.script_name || a.ad_title || a.ad_id} (${a.n})` })),
    { value: 'none', label: 'Không qua quảng cáo' }], [d?.ads]);
  return (
    <div className="stack">
      {d && !d.page_id && <Note tone="warn">Chưa nối Page Facebook với sổ.{can('owner') ? <> Vào <b>Thiết lập → Messenger</b> để nối.</> : ' Báo quản lý sổ nối Page ở Thiết lập → Messenger.'}</Note>}
      <div className="seg">
        {[['', 'Tất cả', total], ...Object.entries(STATUS).map(([k, [l]]) => [k, l, d?.counts[k]])].map(([k, l, n]) => (
          <button key={k} className={status === k ? 'on' : ''} onClick={() => setStatus(k)}>{l}{n != null && <span className="tab-count">{n}</span>}</button>))}
      </div>
      <div className="row gap wrap">
        <div className="grow" style={{ maxWidth: 420 }}><Search value={q} onChange={setQ} placeholder="Tên, SĐT, nội dung tin, ghi chú" /></div>
        <div style={{ minWidth: 260 }}><Select value={ad} onChange={setAd} options={adOpts} /></div>
      </div>
      <ErrorBox error={r.error} />
      <Table rows={d?.rows} onRow={(x) => setOpen(x.id)} empty="Chưa có khách nào khớp" columns={[
        { key: 'n', label: 'Khách', render: (x) => <><b>{leadName(x)}</b><div className="cell-sub">{x.phone || 'Chưa có SĐT'}{x.customer_code ? ` · KH ${x.customer_code}` : ''}</div></> },
        { key: 'a', label: 'Quảng cáo', render: (x) => (x.ad_id ? <>{adLabel(x)}<div className="cell-sub">{x.ad_id}</div></> : <span className="muted">—</span>) },
        { key: 't', label: 'Tin cuối của khách', render: (x) => <><span className="small">{x.last_text ? x.last_text.slice(0, 90) : '—'}</span><div className="cell-sub">{x.last_in_at ? dmyhm(x.last_in_at) : dmyhm(x.first_at)} · {x.in_count} tin</div></> },
        { key: 's', label: 'Trạng thái', render: (x) => { const [l, t] = STATUS[x.status]; return <><Pill tone={t}>{l}</Pill>{x.last_out_at && <div className="cell-sub">Trả lời {dmyhm(x.last_out_at)}</div>}</>; } },
      ]} />
      {d && d.total > d.rows.length && <div className="muted small">Đang hiện {d.rows.length} / {d.total} khách — lọc hoặc tìm để thu hẹp.</div>}
      {open && <LeadModal id={open} pageId={d?.page_id} onClose={() => setOpen(null)} go={go} />}
    </div>
  );
}

function LeadModal({ id, pageId, onClose, go }) {
  const { can } = useApp();
  const r = useRpcData('fb_lead', { id });
  const { run, busy } = useAction();
  const l = r.data;
  const [f, setF] = useState(null);
  useEffect(() => { if (l) setF({ name: l.name || '', phone: l.phone || '', note: l.note || '' }); }, [l?.id, l?.phone, l?.name, l?.note]);
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const edit = can('messenger');
  return (
    <Modal title={l ? leadName(l) : 'Khách Messenger'} subtitle={l?.ad_id ? `Từ quảng cáo: ${adLabel(l)}` : 'Nhắn trực tiếp vào Page'} size="lg" onClose={onClose}
      footer={<>
        {pageId && <a className="btn btn-ghost" href={`https://business.facebook.com/latest/inbox/all/?asset_id=${pageId}`} target="_blank" rel="noreferrer"><Icon name="ext" size={17} /> Mở hộp thư Meta</a>}
        {l && can('owner') && <Btn icon="trash" busy={busy} onClick={async () => {
          if (window.confirm(`Xóa vĩnh viễn ${leadName(l)} và toàn bộ tin nhắn đã lưu? Dùng khi khách yêu cầu xóa dữ liệu. Không khôi phục được; khách hàng trong sổ (nếu đã tạo) vẫn giữ.`)
            && await run('fb_lead_delete', { id }, 'Đã xóa dữ liệu khách Messenger')) onClose();
        }}>Xóa dữ liệu khách</Btn>}
        <span className="grow" />
        {l?.ad_id && edit && <Btn busy={busy} icon="chat" onClick={() => run('fb_lead_send_script', { id }, 'Đã xếp gửi kịch bản quảng cáo cho khách')}>Gửi lại kịch bản</Btn>}
        <Btn onClick={onClose}>Đóng</Btn>
      </>}>
      <ErrorBox error={r.error} />
      {!l || !f ? <div className="muted">Đang tải…</div> : (
        <div className="stack">
          <div className="seg">{Object.entries(STATUS).map(([k, [lb]]) => (
            <button key={k} className={l.status === k ? 'on' : ''} disabled={!edit || busy} onClick={() => run('fb_lead_update', { id, status: k }, `Đã chuyển sang “${lb}”`)}>{lb}</button>))}</div>
          <div className="grid-2">
            <Field label="Tên khách"><Input value={f.name} onChange={set('name')} disabled={!edit} /></Field>
            <Field label="Số điện thoại" hint="Tự điền khi khách gõ SĐT trong tin nhắn"><Input value={f.phone} onChange={set('phone')} disabled={!edit} inputMode="tel" /></Field>
          </div>
          <Field label="Ghi chú"><TextArea value={f.note} onChange={set('note')} rows={2} disabled={!edit} placeholder="Ví dụ: ban thờ 2m16, hỏi cặp lộc bình lam vàng" /></Field>
          {edit && <div><Btn kind="primary" busy={busy} onClick={() => run('fb_lead_update', { id, ...f }, 'Đã lưu')}>Lưu</Btn></div>}
          <div className="row gap wrap small">
            {l.customer_id
              ? <span>Khách hàng trong sổ: <b>{l.customer_code}</b> · {l.customer_name} <Btn small onClick={() => { onClose(); go?.('khach-hang'); }}>Mở danh sách khách hàng</Btn></span>
              : <>
                {l.matches.map((c) => <Btn key={c.id} small disabled={!edit} busy={busy} onClick={() => run('fb_lead_to_customer', { id, customer_id: c.id }, `Đã gắn với ${c.code}`)}>Gắn với {c.code} · {c.name}</Btn>)}
                {edit && can('sua_khach_hang') && <Btn small icon="plus" busy={busy} onClick={() => run('fb_lead_to_customer', { id }, (x) => `Đã tạo khách hàng ${x.customer_code}`)}>Tạo khách hàng trong sổ</Btn>}
              </>}
          </div>
          <div>
            <div className="field-label">Tin nhắn ({l.messages.length} gần nhất)</div>
            <div className="chat-log">
              {l.messages.length === 0 && <div className="muted small">Chưa có tin nhắn.</div>}
              {l.messages.map((m) => (
                <div key={m.id} className={`chat-msg ${m.kind === 'tin_khach' ? 'in' : m.kind === 'tin_page' ? 'out' : 'sys'}`}>
                  <div>{m.text || '—'}</div>
                  <div className="chat-meta">{dmyhm(m.received_at)}{m.note ? ` · ${m.note}` : ''}{m.result === 'loi' ? ' · gửi trả lời lỗi' : ''}</div>
                </div>))}
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}

// ---------- Kịch bản quảng cáo ----------
function Scripts() {
  const r = useRpcData('fb_scripts', {});
  const { run } = useAction();
  const [form, setForm] = useState(null);
  const d = r.data;
  const del = (s) => { if (window.confirm(`Xóa kịch bản “${s.name}”? Khách bấm quảng cáo này sẽ không còn nhận tin tự động.`)) run('fb_script_delete', { id: s.id }, 'Đã xóa kịch bản'); };
  return (
    <div className="stack">
      <ErrorBox error={r.error} />
      {d && d.mode !== 'bat' && <Note tone="warn">Page đang ở chế độ <b>{MODE[d.mode]}</b>: kịch bản chưa tự gửi cho khách bấm quảng cáo. Bật ở <b>Thiết lập → Messenger</b>.
        {d.mode === 'thu' && <> Để thử, nhắn vào Page “<b>#thu</b> &lt;mã quảng cáo&gt;”.</>}</Note>}
      <div className="small muted">Khi khách bấm “Gửi tin nhắn” trên quảng cáo, sổ gửi lần lượt: lời chào → ảnh và thông tin từng hàng (lấy từ Hàng hóa, giá mức 1) → lời kết kèm các nút câu hỏi. Khách bấm nút nào, sổ gửi câu trả lời của nút đó. Mỗi khách nhận kịch bản của một quảng cáo tối đa mỗi ngày một lần.</div>
      {d?.can_edit && <div><Btn kind="primary" icon="plus" onClick={() => setForm({})}>Thêm kịch bản</Btn></div>}
      {d?.unscripted.length > 0 && (
        <Note>Quảng cáo khách đã bấm nhưng chưa có kịch bản:
          <div className="stack-s" style={{ marginTop: 6 }}>{d.unscripted.map((a) => (
            <div key={a.ad_id} className="row gap"><span className="grow"><b>{a.ad_title || 'Không rõ tên'}</b> · {a.ad_id} · {a.leads} khách</span>
              {d.can_edit && <Btn small onClick={() => setForm({ ad_id: a.ad_id, name: a.ad_title || '' })}>Tạo kịch bản</Btn>}</div>))}</div>
        </Note>)}
      <Table rows={d?.scripts} onRow={d?.can_edit ? (s) => setForm(s) : undefined} empty="Chưa có kịch bản nào" columns={[
        { key: 'n', label: 'Kịch bản', render: (s) => <><b>{s.name}</b><div className="cell-sub">Quảng cáo {s.ad_id}</div></> },
        { key: 'p', label: 'Hàng gửi kèm', render: (s) => <span className="small">{s.products.join(', ') || '—'}</span> },
        { key: 'q', label: 'Câu hỏi gợi ý', render: (s) => <span className="small">{s.replies.map((x) => x.q).join(' · ') || '—'}</span> },
        { key: 'k', label: 'Khách', align: 'right', render: (s) => s.leads },
        { key: 's', label: 'Trạng thái', render: (s) => <Pill tone={s.active ? 'good' : 'neutral'}>{s.active ? 'Đang bật' : 'Tắt'}</Pill> },
        ...(d?.can_edit ? [{ key: 'x', label: '', render: (s) => <Btn small icon="trash" aria-label="Xóa kịch bản" onClick={(e) => { e.stopPropagation(); del(s); }} /> }] : []),
      ]} />
      {form && d && <ScriptForm script={form} products={d.products} onClose={() => setForm(null)} />}
    </div>
  );
}

const blankReply = () => ({ q: '', a: '' });
function ScriptForm({ script, products, onClose }) {
  const { run, busy } = useAction();
  const [f, setF] = useState(() => ({ id: script.id || null, ad_id: script.ad_id || '', name: script.name || '', active: script.active !== false,
    greeting: script.greeting || 'Dạ Gốm Vũ Gia xin chào anh/chị ạ. Em gửi anh/chị thông tin mẫu anh/chị đang xem:', products: script.products || [],
    show_price: script.show_price !== false, closing: script.closing || '', replies: script.replies?.length ? script.replies : [blankReply()] }));
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const items = useMemo(() => products.map((p) => ({ ...p, id: p.sku, code: p.sku })), [products]);
  const bySku = useMemo(() => new Map(items.map((p) => [p.sku.toLowerCase(), p])), [items]);
  const setReply = (i, k, v) => setF((x) => ({ ...x, replies: x.replies.map((r, j) => (j === i ? { ...r, [k]: v } : r)) }));
  const save = async () => { if (await run('fb_script_save', f, 'Đã lưu kịch bản')) onClose(); };
  const replies = f.replies.filter((r) => r.q || r.a);
  return (
    <Modal title={f.id ? 'Sửa kịch bản quảng cáo' : 'Thêm kịch bản quảng cáo'} size="xl" onClose={onClose}
      footer={<><Check checked={f.active} onChange={set('active')}>Đang bật</Check><span className="grow" /><Btn onClick={onClose}>Hủy</Btn><Btn kind="primary" busy={busy} onClick={save}>Lưu kịch bản</Btn></>}>
      <div className="grid-2" style={{ alignItems: 'start' }}>
        <div className="stack">
          <div className="grid-2">
            <Field label="Mã quảng cáo (Ad ID)" required hint="Trình quản lý quảng cáo → cột ID quảng cáo, hoặc lấy ở mục quảng cáo chưa có kịch bản"><Input value={f.ad_id} onChange={set('ad_id')} inputMode="numeric" /></Field>
            <Field label="Tên kịch bản" required><Input value={f.name} onChange={set('name')} placeholder="Ví dụ: Bộ lộc bình lam vàng" /></Field>
          </div>
          <Field label="Lời chào" required><TextArea value={f.greeting} onChange={set('greeting')} rows={3} /></Field>
          <Field label={`Hàng hóa gửi kèm ảnh (${f.products.length}/5)`} hint="Ảnh đầu tiên của hàng hóa, tên, kích thước, men và giá mức 1">
            <div className="stack-s">
              {f.products.map((sku) => { const p = bySku.get(sku.toLowerCase()); return (
                <div key={sku} className="row gap"><span className="grow small"><b>{sku}</b> · {p?.name || 'Không còn trong Hàng hóa'}{p && !p.has_image ? ' · chưa có ảnh' : ''}</span>
                  <Btn small icon="x" aria-label={`Bỏ ${sku}`} onClick={() => set('products')(f.products.filter((x) => x !== sku))} /></div>); })}
              {f.products.length < 5 && <Picker items={items} value={null} placeholder="Thêm hàng hóa…" getLabel={(p) => `${p.sku} · ${p.name}`} getSub={(p) => [p.size, p.color, p.price1 ? `${money(p.price1)}đ` : ''].filter(Boolean).join(' · ')}
                onChange={(sku) => !f.products.includes(sku) && set('products')([...f.products, sku])} />}
            </div>
          </Field>
          <Check checked={f.show_price} onChange={set('show_price')}>Gửi kèm giá</Check>
          <Field label="Lời kết" hint="Gửi sau ảnh, kèm các nút câu hỏi. Để trống: “Anh/chị bấm câu hỏi bên dưới hoặc nhắn cho em nhé ạ.”"><TextArea value={f.closing} onChange={set('closing')} rows={2} placeholder="Ví dụ: Anh/chị cho em xin chiều rộng ban thờ để em tư vấn bộ vừa nhất ạ." /></Field>
          <Field label="Câu hỏi gợi ý (nút bấm, tối đa 10)">
            <div className="stack-s">
              {f.replies.map((r, i) => (
                <div key={i} className="stack-s" style={{ borderLeft: '3px solid var(--line)', paddingLeft: 8 }}>
                  <div className="row gap"><div className="grow"><Input value={r.q} onChange={(v) => setReply(i, 'q', v)} maxLength={20} placeholder="Nút (≤ 20 ký tự), ví dụ: Giá bao nhiêu ạ?" /></div>
                    <Btn small icon="x" aria-label="Bỏ câu hỏi" onClick={() => set('replies')(f.replies.filter((_, j) => j !== i))} /></div>
                  <TextArea value={r.a} onChange={(v) => setReply(i, 'a', v)} rows={2} placeholder="Câu trả lời khi khách bấm nút" />
                </div>))}
              {f.replies.length < 10 && <div><Btn small icon="plus" onClick={() => set('replies')([...f.replies, blankReply()])}>Thêm câu hỏi</Btn></div>}
            </div>
          </Field>
        </div>
        <div>
          <div className="field-label">Khách sẽ nhận</div>
          <div className="chat-log">
            <div className="chat-msg out">{f.greeting || '—'}</div>
            {f.products.map((sku) => { const p = bySku.get(sku.toLowerCase()); return p ? (
              <React.Fragment key={sku}>
                {p.has_image ? <div className="chat-msg out chat-img"><Icon name="image" size={18} /> Ảnh {p.sku}</div> : null}
                <div className="chat-msg out" style={{ whiteSpace: 'pre-line' }}>{[p.name, p.size && `Kích thước: ${p.size}`, p.color && `Men: ${p.color}`, f.show_price && p.price1 > 0 && `Giá: ${money(p.price1)}đ / ${p.unit}`].filter(Boolean).join('\n')}</div>
              </React.Fragment>) : null; })}
            {(f.closing || replies.length > 0) && <div className="chat-msg out">{f.closing || 'Anh/chị bấm câu hỏi bên dưới hoặc nhắn cho em nhé ạ.'}</div>}
            {replies.length > 0 && <div className="chat-chips">{replies.map((r, i) => <span key={i} className="chat-chip">{r.q || '…'}</span>)}</div>}
          </div>
        </div>
      </div>
    </Modal>
  );
}
