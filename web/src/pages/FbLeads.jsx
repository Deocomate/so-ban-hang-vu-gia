// Messenger của sổ: hộp thư khách nhắn vào Page (danh sách · hội thoại · hồ sơ khách), phân tích tin nhắn,
// và kịch bản trả lời tự động theo từng quảng cáo nhắn tin (lời chào, ảnh + thông tin hàng từ Hàng hóa, câu hỏi gợi ý).
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useApp, useRpcData, useAction } from '../lib/store.jsx';
import { money, dmy, dmyhm, norm, uid } from '../lib/format.js';
import { resizeImage } from '../lib/image.js';
import { Btn, Field, Input, TextArea, Check, Note, Table, Modal, Pill, Tabs, usePageTab, ErrorBox, Picker, Select, Search, Icon } from '../components/ui.jsx';

const STATUS = { moi: ['Chưa tư vấn', 'warn'], da_tu_van: ['Đã tư vấn', 'info'], tiem_nang: ['Tiềm năng', 'good'], chot_don: ['Đã chốt đơn', 'good'], khong_phu_hop: ['Không phù hợp', 'neutral'] };
const MODE = { tat: 'Tắt', thu: 'Thử', bat: 'Bật' };
const WHO = { nhan_vien: 'Nhân viên', tu_dong: 'Trả lời tự động', so: 'Sổ gửi', page: 'Page' };
const leadName = (l) => l.name || `Khách …${String(l.psid).slice(-4)}`;
const AI_STAGE = { size: 'đang hỏi kích thước', glaze: 'đang hỏi dòng men', confirm: 'đã gửi mẫu, chờ khách chọn', phone: 'khách ưng mẫu, chờ SĐT', done: 'đã có SĐT' };
const adLabel = (l) => l.ad_name || l.ad_title || l.script_name || (l.ad_id ? `Quảng cáo ${l.ad_id}` : '');
// Trạng thái hiệu lực của quảng cáo trên Meta
const AD_ST = { ACTIVE: ['Đang chạy', 'good'], PAUSED: ['Tạm dừng', ''], CAMPAIGN_PAUSED: ['Chiến dịch tạm dừng', ''], ADSET_PAUSED: ['Nhóm quảng cáo tạm dừng', ''],
  ARCHIVED: ['Đã lưu trữ', ''], DELETED: ['Đã xóa', ''], DISAPPROVED: ['Bị từ chối', 'bad'], WITH_ISSUES: ['Có vấn đề', 'warn'], PENDING_REVIEW: ['Đang duyệt', 'info'],
  IN_PROCESS: ['Đang xử lý', 'info'], PREAPPROVED: ['Đã duyệt trước', 'info'], PENDING_BILLING_INFO: ['Chờ thanh toán', 'warn'] };
const adName = (a) => a.name || a.title || a.script?.name || `Quảng cáo ${a.ad_id}`;
const cur = (v, c) => (v == null ? '—' : `${money(v)}${!c || c === 'VND' ? 'đ' : ` ${c}`}`);
const PLACEHOLDER = /^\[.*\]$/;   // "[Ảnh]", "[Video]"…: chữ thay cho đính kèm
const initials = (l) => (l.name ? l.name.trim().split(/\s+/).slice(-2).map((w) => w[0]).join('').toUpperCase() : '#');
const hue = (s) => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
const pct = (x) => (x == null ? '—' : `${Math.round(x * 100)}%`);
const isWide = () => typeof window !== 'undefined' && window.matchMedia('(min-width: 900px)').matches;

// "vừa xong", "5 phút", "3 giờ", "2 ngày", sau một tuần thì ngày/tháng
function ago(iso) {
  if (!iso) return '';
  const m = (Date.now() - Date.parse(iso)) / 60e3;
  if (m < 1) return 'vừa xong';
  if (m < 60) return `${Math.floor(m)} phút`;
  if (m < 1440) return `${Math.floor(m / 60)} giờ`;
  if (m < 10080) return `${Math.floor(m / 1440)} ngày`;
  const d = new Date(iso);
  return `${d.getDate()}/${d.getMonth() + 1}${d.getFullYear() !== new Date().getFullYear() ? `/${String(d.getFullYear()).slice(2)}` : ''}`;
}
const agoText = (iso) => { const a = ago(iso); return a === 'vừa xong' ? a : `${a} trước`; };
const dayKey = (iso) => { const d = new Date(iso); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
function dayLabel(iso) {
  const d = new Date(iso); const t = new Date(); const y = new Date(Date.now() - 864e5);
  if (dayKey(iso) === dayKey(t.toISOString())) return 'Hôm nay';
  if (dayKey(iso) === dayKey(y.toISOString())) return 'Hôm qua';
  return `${['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'][d.getDay()]}, ${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`;
}
const hm = (iso) => { const d = new Date(iso); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

function Avatar({ l, size = 40 }) {
  return <span className="mx-av" style={{ width: size, height: size, background: `hsl(${hue(l.psid)} 32% 42%)`, fontSize: size * 0.36 }} aria-hidden="true">{initials(l)}</span>;
}

export function FbLeadsPage(nav) {
  const [tab, setTab] = usePageTab(nav, 'hop-thu', ['hop-thu', 'phan-tich', 'kich-ban']);
  return (
    <>
      <div className="page-head mx-head"><h1 className="page-title">Messenger</h1>
        <Tabs value={tab} onChange={setTab} tabs={[{ value: 'hop-thu', label: 'Hộp thư' }, { value: 'phan-tich', label: 'Phân tích' }, { value: 'kich-ban', label: 'Tự động hóa' }]} /></div>
      {tab === 'hop-thu' ? <Inbox go={nav.go} /> : tab === 'phan-tich' ? <Analytics /> : <Scripts go={nav.go} />}
    </>
  );
}

// ---------- Đồng bộ tin cũ ----------
function SyncBar({ sync, onStarted, mini }) {
  const { can } = useApp();
  const { run, busy } = useAction();
  if (!sync?.ready) return null;
  if (mini) return can('messenger') ? <button type="button" className="icon-btn mx-sync-mini" disabled={busy} aria-label="Đồng bộ lại tin cũ"
    title={`Đã đồng bộ ${sync.count} hội thoại · ${agoText(sync.at)}. Bấm để đồng bộ lại`} onClick={async () => { if (await run('fb_sync_start', {}, 'Đã bắt đầu đồng bộ tin cũ')) onStarted?.(); }}>
    {busy ? <span className="mx-spin" aria-hidden="true" /> : <Icon name="refresh" size={16} />}</button> : null;
  const running = sync.status === 'cho' || sync.status === 'dang_chay';
  const text = sync.status === 'dang_chay' ? `Đang đồng bộ tin cũ… đã kéo ${sync.count} hội thoại`
    : sync.status === 'cho' ? (sync.next_at ? `Tạm dừng, tự chạy tiếp lúc ${hm(sync.next_at)} · đã kéo ${sync.count} hội thoại` : 'Đang chờ đồng bộ…')
      : sync.status === 'xong' ? `Đã đồng bộ ${sync.count} hội thoại · ${agoText(sync.at)}`
        : sync.status === 'loi' ? `Đồng bộ dừng: ${sync.note || 'lỗi'}` : 'Chưa kéo tin nhắn cũ của Page về sổ';
  return (
    <div className={`mx-sync ${sync.status === 'loi' ? 'bad' : running ? 'run' : ''}`}>
      {running ? <span className="mx-spin" aria-hidden="true" /> : <Icon name={sync.status === 'loi' ? 'alert' : sync.status === 'xong' ? 'check' : 'history'} size={16} />}
      <span className="grow small" title={sync.note || ''}>{text}</span>
      {can('messenger') && !running && <Btn small icon="refresh" busy={busy} onClick={async () => { if (await run('fb_sync_start', {}, 'Đã bắt đầu đồng bộ tin cũ')) onStarted?.(); }}>
        {sync.status === 'loi' ? 'Chạy tiếp' : sync.status === 'xong' ? 'Đồng bộ lại' : 'Đồng bộ tin cũ'}</Btn>}
    </div>
  );
}

// ---------- Hộp thư ----------
const QUIET = [['1', 'Im từ 1 ngày'], ['3', 'Im từ 3 ngày'], ['7', 'Im từ 7 ngày'], ['14', 'Im từ 14 ngày']];
// Khung hộp thư cao vừa tới đáy màn hình: danh sách, hội thoại, hồ sơ khách tự cuộn bên trong, trang không phải cuộn
function useFill(ref, min = 400) {
  const [h, setH] = useState(null);
  useLayoutEffect(() => {
    const go = () => { const el = ref.current; if (el && window.innerWidth >= 900) setH(Math.max(min, Math.floor(window.innerHeight - (el.getBoundingClientRect().top + window.scrollY) - 12))); else setH(null); };
    go(); window.addEventListener('resize', go);
    return () => window.removeEventListener('resize', go);
  }, [ref, min]);
  return h ? { height: h } : undefined;
}
const FILTERS = [['', 'Tất cả'], ['cho_tra_loi', 'Chờ trả lời'], ['cua_toi', 'Khách của tôi'], ['cham_soc', 'Cần chăm sóc lại'], ...Object.entries(STATUS).map(([k, [l]]) => [k, l])];

function Inbox({ go }) {
  const { can } = useApp();
  const [filter, setFilter] = useState(''); const [ad, setAd] = useState(''); const [quiet, setQuiet] = useState('1');
  const [q, setQ] = useState(''); const [term, setTerm] = useState('');
  const [tick, setTick] = useState(0); const [sel, setSel] = useState(null); const [side, setSide] = useState(false);
  useEffect(() => { const t = setTimeout(() => setTerm(q.trim()), 300); return () => clearTimeout(t); }, [q]);
  const r = useRpcData('fb_leads', { status: filter && filter !== 'cua_toi' ? filter : null, mine: filter === 'cua_toi', ad_id: ad || null, q: term, quiet: Number(quiet), t: tick });
  const d = r.data;
  const syncing = d?.sync?.status === 'cho' || d?.sync?.status === 'dang_chay';
  useEffect(() => { const id = setInterval(() => setTick((x) => x + 1), syncing ? 4000 : 30000); return () => clearInterval(id); }, [syncing]);
  useEffect(() => { if (!sel && d?.rows?.length && isWide()) setSel(d.rows[0].id); }, [d, sel]);
  const box = useRef(null); const fit = useFill(box);
  const synced = d?.sync?.status === 'xong';
  const count = (k) => (!d ? null : k === '' ? d.all : k === 'cho_tra_loi' ? d.waiting : k === 'cua_toi' ? d.mine : k === 'cham_soc' ? d.care : d.counts[k]);
  const adOpts = useMemo(() => [{ value: '', label: 'Mọi nguồn' }, ...(d?.ads || []).map((a) => ({ value: a.ad_id, label: `${a.ad_name || a.ad_title || a.script_name || a.ad_id} (${a.n})` })),
    { value: 'none', label: 'Nhắn trực tiếp (không qua quảng cáo)' }], [d?.ads]);
  return (
    <div className="stack">
      {d && !d.page_id && <Note tone="warn">Chưa nối Page Facebook với sổ.{can('owner') ? <> Vào <b>Thiết lập → Messenger</b> để nối.</> : ' Báo quản lý sổ nối Page ở Thiết lập → Messenger.'}</Note>}
      {!synced && <SyncBar sync={d?.sync} onStarted={() => setTick((x) => x + 1)} />}
      <ErrorBox error={r.error} />
      <div ref={box} style={fit} className={`mx${sel ? ' has-sel' : ''}${side ? ' show-side' : ''}`}>
        <aside className="mx-list" aria-label="Danh sách hội thoại">
          <div className="mx-list-head">
            <div className="mx-search"><Search value={q} onChange={setQ} placeholder="Tìm tên, SĐT, nội dung, ghi chú" />{synced && <SyncBar mini sync={d.sync} onStarted={() => setTick((x) => x + 1)} />}</div>
            <div className="mx-fsel">
              <Select value={filter} onChange={setFilter} options={FILTERS.map(([k, l]) => ({ value: k, label: count(k) != null ? `${l} (${count(k)})` : l }))} />
              {filter === 'cham_soc' ? <Select value={quiet} onChange={setQuiet} options={QUIET.map(([v, lb]) => ({ value: v, label: lb }))} />
                : (d?.ads?.length > 0) && <Select value={ad} onChange={setAd} options={adOpts} />}
            </div>
          </div>
          <div className="mx-items">
            {!d && !r.error && <div className="mx-empty muted">Đang tải…</div>}
            {d && d.rows.length === 0 && <div className="mx-empty"><Icon name="chat" size={28} /><div>{d.all ? 'Không có hội thoại khớp bộ lọc' : 'Chưa có khách nhắn vào Page'}</div>
              {!d.all && d.sync?.ready && <div className="small muted">Bấm “Đồng bộ tin cũ” để kéo các hội thoại trước đây về sổ.</div>}</div>}
            {d?.rows.map((l) => {
              const [sl, tone] = STATUS[l.status]; const p = l.preview;
              return (
                <button key={l.id} className={`mx-item${sel === l.id ? ' on' : ''}${l.waiting ? ' wait' : ''}`} onClick={() => { setSel(l.id); setSide(false); }}>
                  <Avatar l={l} />
                  <span className="mx-item-main">
                    <span className="mx-item-top"><b className="mx-name">{leadName(l)}</b><span className="mx-time">{ago(l.last_at)}</span></span>
                    <span className="mx-snip">{p?.dir === 'out' && <span className="muted">{p.who === 'nhan_vien' || p.who === 'page' ? 'Page' : WHO[p.who] || 'Page'}: </span>}{p?.text || '—'}</span>
                    <span className="mx-tags"><span className={`mx-st ${tone}`}>{sl}</span>{l.ad_id && <span className="mx-tag" title={adLabel(l)}>QC · {adLabel(l)}</span>}
                      {l.customer_code && <span className="mx-tag">KH {l.customer_code}</span>}
                      {l.care && <span className="mx-tag care" title="Page nhắn cuối, khách chưa trả lời">Khách im {ago(l.quiet_at)}</span>}</span>
                  </span>
                  {l.waiting && <span className="mx-badge" title="Khách đang chờ trả lời" />}
                </button>);
            })}
            {d && d.total > d.rows.length && <div className="mx-empty small muted">Đang hiện {d.rows.length}/{d.total} hội thoại. Tìm hoặc lọc để thu hẹp.</div>}
          </div>
        </aside>
        {sel ? <Thread key={sel} id={sel} tick={tick} go={go} onBack={() => setSel(null)} onSide={() => setSide((x) => !x)} onDeleted={() => { setSel(null); setTick((x) => x + 1); }} />
          : <section className="mx-conv mx-pick"><Icon name="chat" size={34} /><div>Chọn một hội thoại để xem tin nhắn</div></section>}
      </div>
    </div>
  );
}

// Ảnh, video, ghi âm, tệp, nhãn dán, liên kết trong tin
function Atts({ m, loading, onBroken, onRetry }) {
  if (!m.atts) return loading ? <div className="mx-att-wait"><span className="mx-spin" aria-hidden="true" /> Đang tải {m.text || 'tệp'}…</div>
    : <button className="mx-att-wait" onClick={onRetry} title="Tải lại ảnh từ Meta"><Icon name="refresh" size={14} /> {m.text || 'Tệp'} · bấm để tải lại</button>;
  return (
    <div className="mx-atts">{m.atts.map((a, i) => {
      if ((a.type === 'image' || a.type === 'sticker') && a.url) return (
        <a key={i} href={a.url} target="_blank" rel="noreferrer" className={`mx-att-img${a.type === 'sticker' ? ' st' : ''}`} title="Mở ảnh cỡ lớn">
          <img src={a.preview || a.url} alt={a.type === 'sticker' ? 'Nhãn dán' : 'Ảnh khách gửi'} loading="lazy" referrerPolicy="no-referrer" onError={onBroken} /></a>);
      if (a.type === 'video' && a.url) return <video key={i} className="mx-att-video" src={a.url} poster={a.preview || undefined} controls preload="none" onError={onBroken} />;
      if (a.type === 'audio' && a.url) return <audio key={i} src={a.url} controls preload="none" onError={onBroken} />;
      return (
        <a key={i} className="mx-att-file" href={a.url || undefined} target="_blank" rel="noreferrer">
          <Icon name={a.type === 'share' ? 'link' : a.type === 'image' ? 'image' : 'file'} size={16} />
          <span>{a.name || (a.type === 'share' ? 'Liên kết' : a.type === 'image' ? 'Ảnh' : a.type === 'video' ? 'Video' : 'Tệp đính kèm')}</span></a>);
    })}</div>
  );
}

const MEDIA_POLLS = 40; const MEDIA_TRIES = 3;
function Thread({ id, tick, go, onBack, onSide, onDeleted }) {
  const { rpc, can } = useApp();
  const { run, busy } = useAction();
  const [k, setK] = useState(0);
  const r = useRpcData('fb_lead', { id, t: tick, k });
  const l = r.data;
  const end = useRef(null);
  // Tin ảnh chưa đọc (kéo về trước đây chỉ có chữ "[Ảnh]") hoặc ảnh hết hạn: nhờ máy chủ đọc lại từ Meta, tải lại hội thoại tới khi xong;
  // đọc lỗi (Meta bận) thì tự thử lại tối đa 3 lần, sau đó để nút "bấm để tải lại"
  const tries = useRef(0); const polls = useRef(0); const again = useRef(false); const busyLoad = useRef(false);
  const pend = !!l?.items.some((m) => m.pending);
  const queued = !!l?.items.some((m) => m.queued);
  const load = (all) => {
    if (busyLoad.current) return;
    busyLoad.current = true; polls.current = 0;
    rpc('fb_media_load', { id, again: all }).then((x) => { if (x?.queued) setK((v) => v + 1); }).catch(() => {}).finally(() => { busyLoad.current = false; });
  };
  useEffect(() => {
    if (pend && !queued && tries.current < MEDIA_TRIES) { tries.current += 1; load(false); }
  }, [l]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!queued || polls.current >= MEDIA_POLLS) return undefined;
    const t = setTimeout(() => { polls.current += 1; setK((v) => v + 1); }, 2500);
    return () => clearTimeout(t);
  }, [queued, k]);
  const loading = queued || (pend && tries.current < MEDIA_TRIES);
  const broken = () => { if (!again.current) { again.current = true; load(true); } };
  const retry = () => { tries.current = 0; load(false); };
  const n = l?.items.length;
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [n, id]);
  const groups = useMemo(() => {
    const out = [];
    for (const m of l?.items || []) {
      const k = dayKey(m.at);
      if (!out.length || out.at(-1).k !== k) out.push({ k, label: dayLabel(m.at), items: [] });
      out.at(-1).items.push(m);
    }
    return out;
  }, [l?.items]);
  if (!l) return <section className="mx-conv mx-pick">{r.error ? <ErrorBox error={r.error} /> : <span className="muted">Đang tải hội thoại…</span>}</section>;
  const [sl, tone] = STATUS[l.status];
  return (
    <>
      <section className="mx-conv" aria-label={`Hội thoại với ${leadName(l)}`}>
        <header className="mx-conv-head">
          <button className="mx-back" onClick={onBack} aria-label="Quay lại danh sách"><Icon name="back" size={20} /></button>
          <Avatar l={l} size={36} />
          <div className="grow mx-conv-title"><b>{leadName(l)}</b>
            <div className="small muted">{[l.phone, l.ad_id ? `QC: ${adLabel(l)}` : 'Nhắn trực tiếp', `${l.in_count} tin của khách`].filter(Boolean).join(' · ')}</div></div>
          <Pill tone={tone}>{sl}</Pill>
          {l.page_id && <a className="btn btn-ghost btn-sm" href={`https://business.facebook.com/latest/inbox/all/?asset_id=${l.page_id}`} target="_blank" rel="noreferrer" title="Trả lời khách trong hộp thư Meta"><Icon name="ext" size={16} /><span className="mx-hide-s"> Trả lời trên Meta</span></a>}
          <button className="btn btn-ghost btn-sm mx-side-btn" onClick={onSide} aria-label="Thông tin khách"><Icon name="info" size={18} /></button>
        </header>
        {l.waiting && <div className={`mx-banner ${l.window_open ? 'warn' : 'bad'}`}>
          <Icon name="clock" size={16} /> Khách đang chờ trả lời từ {ago(l.last_in_at)} trước.
          {!l.window_open && ' Đã quá 24 giờ: Meta chỉ cho Page nhắn lại khi khách nhắn tiếp.'}</div>}
        {l.care && <div className="mx-banner info">
          <Icon name="bell" size={16} /><span className="grow">Page nhắn cuối {ago(l.quiet_at)} trước, khách chưa trả lời: nên hỏi lại để tư vấn thêm.
            {l.agent_open ? ` Nhân viên còn nhắn được trong hộp thư Meta tới ${dmyhm(l.agent_until)}.` : ` Đã quá 7 ngày từ tin cuối của khách nên Meta không cho nhắn lại${l.phone ? `: gọi ${l.phone}` : ''}.`}</span>
          {can('messenger') && <Btn small busy={busy} onClick={async () => { if (await run('fb_lead_care', { id }, 'Đã ghi nhận chăm sóc lại')) setK((x) => x + 1); }}>Đã chăm sóc</Btn>}</div>}
        <div className="mx-msgs">
          {l.total_msgs > l.items.filter((m) => m.dir !== 'sys').length && <div className="mx-sys small">Đang hiện các tin gần nhất · tổng {l.total_msgs} tin</div>}
          {groups.length === 0 && <div className="mx-sys">Chưa có tin nhắn nào được lưu.</div>}
          {groups.map((g) => (
            <div key={g.k} className="mx-day">
              <div className="mx-day-label"><span>{g.label}</span></div>
              {g.items.map((m, i) => {
                if (m.dir === 'sys') return <div key={m.k} className={`mx-sys${m.err ? ' err' : ''}`}>{m.err && <Icon name="alert" size={14} />} {m.text} · {hm(m.at)}</div>;
                const next = g.items[i + 1]; const prev = g.items[i - 1];
                const lastOfRun = !next || next.dir !== m.dir || next.who !== m.who || Date.parse(next.at) - Date.parse(m.at) > 5 * 60e3;
                const firstOfRun = !prev || prev.dir !== m.dir || prev.who !== m.who;
                const media = !!(m.atts || m.pending);
                const showText = !!m.text && !(media && PLACEHOLDER.test(m.text));
                return (
                  <div key={m.k} className={`mx-msg ${m.dir}${lastOfRun ? ' tail' : ''}`}>
                    {m.dir === 'out' && firstOfRun && m.who !== 'page' && <div className="mx-who">{WHO[m.who] || 'Page'}</div>}
                    {media && <Atts m={m} loading={loading} onBroken={broken} onRetry={retry} />}
                    {(showText || !media) && <div className={`mx-bub${m.who === 'so' || m.who === 'tu_dong' ? ' auto' : ''}`}>{m.text || '—'}</div>}
                    {lastOfRun && <div className="mx-meta">{hm(m.at)}</div>}
                  </div>);
              })}
            </div>))}
          <div ref={end} />
        </div>
      </section>
      <LeadSide l={l} go={go} onDeleted={onDeleted} />
    </>
  );
}

function LeadSide({ l, go, onDeleted }) {
  const { can } = useApp();
  const { run, busy } = useAction();
  const id = l.id;
  const [f, setF] = useState({ name: l.name || '', phone: l.phone || '', note: l.note || '' });
  useEffect(() => { setF({ name: l.name || '', phone: l.phone || '', note: l.note || '' }); }, [l.id, l.name, l.phone, l.note]);
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const edit = can('messenger');
  const dirty = f.name !== (l.name || '') || f.phone !== (l.phone || '') || f.note !== (l.note || '');
  return (
    <aside className="mx-side" aria-label="Thông tin khách">
      <div className="mx-side-sec">
        <Select value={l.status} disabled={!edit || busy} aria-label="Trạng thái khách" options={Object.entries(STATUS).map(([k, [lb]]) => ({ value: k, label: lb }))}
          onChange={(k) => k !== l.status && run('fb_lead_update', { id, status: k }, `Đã chuyển sang “${STATUS[k][0]}”`)} />
        {l.members?.length > 0 && <Select value={l.assignee || ''} disabled={!edit || busy} aria-label="Người phụ trách"
          options={[{ value: '', label: 'Chưa có người phụ trách' }, ...l.members.map((m) => ({ value: m.id, label: `Phụ trách: ${m.name}` }))]}
          onChange={(v) => v !== (l.assignee || '') && run('fb_lead_update', { id, assignee: v || null }, v ? 'Đã giao người phụ trách' : 'Đã bỏ người phụ trách')} />}
        <div className="mx-side-2">
          <Input value={f.name} onChange={set('name')} disabled={!edit} placeholder="Tên khách" aria-label="Tên khách" />
          <Input value={f.phone} onChange={set('phone')} disabled={!edit} inputMode="tel" placeholder="Số điện thoại" aria-label="Số điện thoại" title="Tự điền khi khách gõ SĐT trong tin" />
        </div>
        <TextArea value={f.note} onChange={set('note')} rows={2} disabled={!edit} placeholder="Ghi chú, ví dụ: ban thờ 2m16, hỏi cặp lộc bình lam vàng" aria-label="Ghi chú" />
        {edit && dirty && <Btn kind="primary" small busy={busy} onClick={() => run('fb_lead_update', { id, ...f }, 'Đã lưu')}>Lưu thông tin</Btn>}
        <div className="small">{l.customer_id
          ? <><span className="muted">Khách hàng: </span><b>{l.customer_code}</b> · {l.customer_name} <button type="button" className="kb-crumb-a" onClick={() => go?.('khach-hang')}>Mở</button></>
          : <span className="mx-side-acts"><span className="muted">Chưa gắn khách hàng trong sổ</span>
            {l.matches.map((c) => <Btn key={c.id} small disabled={!edit} busy={busy} onClick={() => run('fb_lead_to_customer', { id, customer_id: c.id }, `Đã gắn với ${c.code}`)}>Gắn {c.code} · {c.name}</Btn>)}
            {edit && can('sua_khach_hang') && <Btn small icon="plus" busy={busy} onClick={() => run('fb_lead_to_customer', { id }, (x) => `Đã tạo khách hàng ${x.customer_code}`)}>Tạo khách hàng</Btn>}</span>}</div>
      </div>
      <div className="mx-side-sec">
        {l.ad_id ? <AdCard ad={l.ad || { ad_id: l.ad_id, title: l.ad_title }} /> : <div className="small"><span className="muted">Nguồn: </span>nhắn trực tiếp vào Page</div>}
        {l.script_name && <div className="small">Kịch bản: <b>{l.script_name}</b>{l.script_sent_at ? ` · đã gửi ${dmyhm(l.script_sent_at)}` : ''}</div>}
        {l.choices?.length > 0 && <div className="small"><span className="muted">Khách đã chọn: </span>{l.choices.map((c) => c.q).join(' › ')}</div>}
        {l.ad_id && l.script_name && edit && <Btn small icon="chat" busy={busy} onClick={() => run('fb_lead_send_script', { id }, 'Đã xếp gửi kịch bản quảng cáo cho khách')}>Gửi lại kịch bản</Btn>}
        {(l.ai || edit) && <div className="small mx-side-acts">
          <span><span className="muted">Bot tư vấn: </span>{!l.ai ? 'chưa tư vấn khách này'
            : l.ai.paused_until ? (l.ai.handoff_at ? <b className="warn">chuyển nhân viên{l.ai.handoff_note ? ` · ${l.ai.handoff_note}` : ''}</b>
              : l.ai.paused_until >= '9999' ? 'đã tắt với khách này' : `tạm dừng tới ${dmyhm(l.ai.paused_until)} (nhân viên đang trả lời)`)
            : AI_STAGE[l.ai.stage] || l.ai.stage}
            {l.ai && [l.ai.size && `ban ${l.ai.size}`, l.ai.glaze, l.ai.shown > 0 && `đã gửi ${l.ai.shown} mẫu`, l.ai.cost > 0 && `$${l.ai.cost.toFixed(4)}`].filter(Boolean).map((x) => ` · ${x}`).join('')}</span>
          {edit && (l.ai?.paused_until
            ? <Btn small busy={busy} onClick={() => run('ai_lead_set', { id, action: 'resume' }, 'Bot tiếp tục tư vấn khách này')}>Cho bot tiếp tục</Btn>
            : <Btn small busy={busy} onClick={() => run('ai_lead_set', { id, action: 'pause' }, 'Đã tắt bot với khách này')}>Tắt bot với khách này</Btn>)}
        </div>}
        <dl className="mx-kv small">
          <dt>Nhắn lần đầu</dt><dd>{dmyhm(l.first_at)}</dd>
          <dt>Khách nhắn cuối</dt><dd>{l.last_in_at ? dmyhm(l.last_in_at) : '—'}</dd>
          <dt>Page trả lời cuối</dt><dd>{l.last_out_at ? dmyhm(l.last_out_at) : 'Chưa'}</dd>
        </dl>
      </div>
      {can('owner') && <div className="mx-side-sec mx-side-end">
        <Btn small kind="ghost" icon="trash" busy={busy} onClick={async () => {
          if (window.confirm(`Xóa vĩnh viễn ${leadName(l)} và toàn bộ tin nhắn đã lưu? Dùng khi khách yêu cầu xóa dữ liệu. Không khôi phục được; khách hàng trong sổ (nếu đã tạo) vẫn giữ.`)
            && await run('fb_lead_delete', { id }, 'Đã xóa dữ liệu khách Messenger')) onDeleted();
        }}>Xóa dữ liệu khách</Btn></div>}
    </aside>
  );
}

// ---------- Phân tích ----------
const PERIODS = [[7, '7 ngày'], [30, '30 ngày'], [90, '90 ngày'], [365, '12 tháng']];
const rtText = (m) => (m == null ? '—' : m < 1 ? '< 1 phút' : m < 60 ? `${Math.round(m)} phút` : m < 1440 ? `${(m / 60).toFixed(1).replace('.', ',')} giờ` : `${(m / 1440).toFixed(1).replace('.', ',')} ngày`);

function Analytics() {
  const [days, setDays] = useState(30);
  const r = useRpcData('fb_stats', { days });
  const s = r.data; const k = s?.kpi;
  return (
    <div className="stack">
      <div className="row gap wrap">
        <div className="seg">{PERIODS.map(([v, l]) => <button key={v} className={days === v ? 'on' : ''} onClick={() => setDays(v)}>{l}</button>)}</div>
        <span className="small muted">Tính theo giờ Việt Nam. Tin trả lời tự động không tính vào thời gian trả lời.</span>
      </div>
      <ErrorBox error={r.error} />
      {!s ? <div className="muted">Đang tính…</div> : <>
        <div className="kpis">
          <Kpi label="Khách mới" value={k.new_leads} sub={`${k.active} khách có nhắn trong kỳ`} />
          <Kpi label="Đang chờ trả lời" value={k.waiting} sub={`${k.waiting_24h} khách còn trong 24 giờ`} alert={k.waiting > 0} />
          <Kpi label="Tỉ lệ được trả lời" value={pct(k.reply_rate)} sub="Khách có nhắn được Page trả lời" />
          <Kpi label="Thời gian trả lời (trung vị)" value={rtText(k.median_rt)} sub={`${pct(k.within_15)} trả lời trong 15 phút · ${k.responses} lượt`} />
          <Kpi label="Tin nhắn" value={(k.msgs_in + k.msgs_out).toLocaleString('vi-VN')} sub={`${k.msgs_in.toLocaleString('vi-VN')} của khách · ${k.msgs_out.toLocaleString('vi-VN')} của Page`} />
          <Kpi label="Đã chốt đơn" value={k.chot_don} sub={k.new_leads ? `${pct(k.chot_don / k.new_leads)} khách mới · đánh dấu ở hộp thư` : 'Đánh dấu ở hộp thư'} />
        </div>
        <div className="card stack-s">
          <div className="row gap"><b className="grow">Tin nhắn theo ngày</b>
            <span className="legend"><span><i style={{ background: 'var(--accent)' }} />Khách nhắn</span><span><i style={{ background: 'var(--celadon)' }} />Page trả lời</span><span><i className="ln" />Khách mới</span></span></div>
          <DailyChart series={s.series} />
        </div>
        <div className="grid-2 mx-ana-2">
          <div className="card stack-s"><b>Giờ khách hay nhắn</b><div className="small muted">Ô đậm là khung giờ nhiều tin của khách: nên có người trực.</div><Heatmap heat={s.heat} /></div>
          <div className="card stack-s"><b>Khách mới theo trạng thái</b><StatusBars status={s.status} total={k.new_leads} /></div>
        </div>
        <div className="card stack-s"><b>Hiệu quả theo nguồn</b>
          <Table rows={s.ads.map((a) => ({ ...a, k: a.ad_id || 'none' }))} rowKey="k" empty="Chưa có khách mới trong kỳ" columns={[
            { key: 't', label: 'Nguồn', render: (a) => (
              <div className="mx-src">{a.ad_id && <AdThumb url={a.image_url} size={36} />}
                <div>{a.title}{a.ad_id && <div className="cell-sub">{[a.campaign_name, `ID ${a.ad_id}`].filter(Boolean).join(' · ')}</div>}</div></div>) },
            { key: 'n', label: 'Khách mới', align: 'right', render: (a) => a.n },
            { key: 'p', label: 'Tiềm năng', align: 'right', render: (a) => a.tiem_nang },
            { key: 'c', label: 'Chốt đơn', align: 'right', render: (a) => a.chot_don },
            { key: 'r', label: 'Tỉ lệ chốt', align: 'right', render: (a) => pct(a.n ? a.chot_don / a.n : null) },
          ]} />
        </div>
      </>}
    </div>
  );
}

function Kpi({ label, value, sub, alert, good }) {
  return <div className={`kpi mx-kpi${alert ? ' alertk' : ''}${good ? ' key' : ''}`}><span className="kpi-label">{label}</span><span className="kpi-value">{value}</span><span className="kpi-sub">{sub}</span></div>;
}

function DailyChart({ series }) {
  const W = 1100; const H = 200; const P = 24;
  const top = Math.max(4, ...series.map((x) => Math.max(x.in, x.out)));
  const topNew = Math.max(2, ...series.map((x) => x.new));
  const bw = (W - P) / series.length;
  const y = (v) => H - P - (v / top) * (H - P - 8);
  const yn = (v) => H - P - (v / topNew) * (H - P - 8);
  const every = Math.ceil(series.length / 8);
  const [hover, setHover] = useState(null);
  const h = hover != null ? series[hover] : null;
  return (
    <div className="mx-chart">
      <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label="Số tin nhắn của khách và của Page theo ngày" onMouseLeave={() => setHover(null)}>
        {[0.5, 1].map((f) => <line key={f} x1={P} x2={W} y1={y(top * f)} y2={y(top * f)} stroke="var(--line)" />)}
        <text x={0} y={y(top) + 4} className="mx-axis">{top}</text>
        {series.map((x, i) => {
          const x0 = P + i * bw; const w = Math.max(1, bw / 2 - 1);
          return (
            <g key={x.d} onMouseEnter={() => setHover(i)}>
              <rect x={x0} y={0} width={bw} height={H - P} fill={hover === i ? 'var(--surface-2)' : 'transparent'} />
              <rect x={x0 + 1} y={y(x.in)} width={w} height={H - P - y(x.in)} fill="var(--accent)" rx="1.5" />
              <rect x={x0 + 1 + w} y={y(x.out)} width={w} height={H - P - y(x.out)} fill="var(--celadon)" rx="1.5" />
              {i % every === 0 && <text x={x0 + bw / 2} y={H - 6} textAnchor="middle" className="mx-axis">{x.d.slice(8)}/{x.d.slice(5, 7)}</text>}
            </g>);
        })}
        <polyline fill="none" stroke="var(--gold, #c9892b)" strokeWidth="2" points={series.map((x, i) => `${P + i * bw + bw / 2},${yn(x.new)}`).join(' ')} />
      </svg>
      <div className="small muted mx-chart-tip">{h ? `${h.d.slice(8)}/${h.d.slice(5, 7)}: ${h.in} tin khách · ${h.out} tin Page · ${h.new} khách mới` : 'Rê chuột vào cột để xem số của từng ngày'}</div>
    </div>
  );
}

const WEEK = [[1, 'T2'], [2, 'T3'], [3, 'T4'], [4, 'T5'], [5, 'T6'], [6, 'T7'], [0, 'CN']];
function Heatmap({ heat }) {
  const max = Math.max(1, ...heat.flat());
  return (
    <div className="mx-heat" role="table" aria-label="Số tin khách theo thứ và giờ">
      <span />{Array.from({ length: 24 }, (_, h) => <span key={h} className="mx-heat-h">{h % 3 === 0 ? h : ''}</span>)}
      {WEEK.map(([d, lb]) => (
        <React.Fragment key={d}>
          <span className="mx-heat-d">{lb}</span>
          {heat[d].map((v, h) => <span key={h} className="mx-heat-c" title={`${lb} ${h}:00–${h + 1}:00 · ${v} tin`}
            style={{ background: v ? `color-mix(in srgb, var(--accent) ${Math.round(12 + (v / max) * 88)}%, var(--surface))` : 'var(--surface-2)' }} />)}
        </React.Fragment>))}
    </div>
  );
}

function StatusBars({ status, total }) {
  return (
    <div className="mx-bars">{Object.entries(STATUS).map(([k, [lb, tone]]) => {
      const v = status[k] || 0;
      return (
        <div key={k} className="mx-bar-row"><span className="small">{lb}</span>
          <span className="mx-bar"><i className={tone} style={{ width: `${total ? (v / total) * 100 : 0}%` }} /></span>
          <b className="num small">{v}</b></div>);
    })}</div>
  );
}

// ---------- Quảng cáo ----------
function AdThumb({ url, size = 56 }) {
  const [bad, setBad] = useState(false);
  return url && !bad
    ? <img className="mx-ad-img" src={url} style={{ width: size, height: size }} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBad(true)} />
    : <span className="mx-ad-img none" style={{ width: size, height: size }} aria-hidden="true"><Icon name="image" size={Math.max(14, Math.round(size / 3))} /></span>;
}
function AdStatus({ s }) {
  if (!s) return null;
  const [lb, tone] = AD_ST[s] || [s, ''];
  return <span className={`mx-st ${tone}`}>{lb}</span>;
}
function AdStats({ ad }) {
  const rows = [
    ad.spend != null && ['Đã chi (từ khi chạy)', cur(ad.spend, ad.currency)],
    ad.msg_starts != null && ['Lượt bắt đầu nhắn tin', ad.msg_starts.toLocaleString('vi-VN')],
    ad.spend > 0 && ad.msg_starts > 0 && ['Chi phí / lượt nhắn', cur(ad.spend / ad.msg_starts, ad.currency)],
    ad.impressions != null && ['Lượt hiển thị', ad.impressions.toLocaleString('vi-VN')],
    ad.leads != null && ['Khách trong sổ', ad.leads],
    ad.spend > 0 && ad.leads > 0 && ['Chi phí / khách trong sổ', cur(ad.spend / ad.leads, ad.currency)],
  ].filter(Boolean);
  if (!rows.length) return null;
  return <dl className="mx-kv small">{rows.map(([k, v]) => <React.Fragment key={k}><dt>{k}</dt><dd>{v}</dd></React.Fragment>)}</dl>;
}
// Thẻ quảng cáo: ảnh, tên, chiến dịch › nhóm quảng cáo, trạng thái, nội dung, số liệu, liên kết mở trên Facebook
// Liên kết mở bài quảng cáo trên Facebook và quảng cáo trong Trình quản lý quảng cáo
function AdLinks({ ad }) {
  return (
    <div className="row gap wrap small">
      {ad.post_id && <a href={`https://www.facebook.com/${ad.post_id}`} target="_blank" rel="noreferrer"><Icon name="ext" size={13} /> Bài quảng cáo</a>}
      <a href={`https://adsmanager.facebook.com/adsmanager/manage/ads?selected_ad_ids=${ad.ad_id}`} target="_blank" rel="noreferrer"><Icon name="ext" size={13} /> Trình quản lý quảng cáo</a>
      <span className="muted">ID {ad.ad_id}</span>
    </div>
  );
}

function AdCard({ ad, full }) {
  return (
    <div className="mx-ad">
      <div className="mx-ad-top">
        <AdThumb url={ad.image_url} size={full ? 96 : 56} />
        <div className="mx-ad-main">
          <b className="mx-ad-name">{adName(ad)}</b>
          {(ad.campaign_name || ad.adset_name) && <span className="small muted">{[ad.campaign_name, ad.adset_name].filter(Boolean).join(' › ')}</span>}
          <span className="mx-tags"><AdStatus s={ad.status} />{ad.created_time && <span className="mx-tag">Tạo {dmy(ad.created_time)}</span>}
            {ad.account_name && <span className="mx-tag" title="Tài khoản quảng cáo">{ad.account_name}</span>}</span>
        </div>
      </div>
      {ad.name && ad.title && ad.title !== ad.name && <div className="small"><span className="muted">Khách thấy: </span>{ad.title}</div>}
      {ad.body && <div className={`small mx-ad-body${full ? '' : ' clamp'}`}>{ad.body}</div>}
      <AdStats ad={ad} />
      <AdLinks ad={ad} />
      {!ad.from_meta && <div className="small muted">Chưa có chi tiết từ Trình quản lý quảng cáo (cần mã đọc quảng cáo ở Thiết lập → Messenger).</div>}
    </div>
  );
}

// Trạng thái kéo quảng cáo từ Facebook
function AdsBar({ s, canSync, owner, onRun, mini }) {
  const { run, busy } = useAction();
  if (mini) return (
    <span className="mx-ads-mini small muted">Đã kéo {s.count} quảng cáo · {agoText(s.at)}
      {canSync && <button type="button" className="icon-btn" disabled={busy} aria-label="Cập nhật quảng cáo từ Facebook" title="Cập nhật quảng cáo từ Facebook"
        onClick={async () => { if (await run('fb_ads_sync', {}, 'Đang kéo quảng cáo từ Facebook')) onRun(); }}>{busy ? <span className="mx-spin" aria-hidden="true" /> : <Icon name="refresh" size={15} />}</button>}</span>);
  if (!s.ready) return (
    <Note>Đang hiện các quảng cáo khách đã bấm nhắn tin. Để thấy <b>mọi quảng cáo</b> của Page kèm tên, chiến dịch, nội dung, ảnh, chi tiêu và lượt nhắn, cần <b>mã đọc quảng cáo</b> của người quản lý tài khoản quảng cáo:
      {owner ? <> dán ở <b>Thiết lập → Messenger → Kéo quảng cáo từ Facebook</b>.</> : ' báo quản lý sổ dán ở Thiết lập → Messenger.'}</Note>);
  const running = s.status === 'cho' || s.status === 'dang_chay';
  const text = running ? 'Đang kéo quảng cáo từ Facebook…'
    : s.status === 'loi' ? `Kéo quảng cáo không được: ${s.note || 'lỗi'}`
      : s.status === 'xong' ? `Đã kéo ${s.count} quảng cáo · ${agoText(s.at)}${s.note ? ` · ${s.note}` : ''}` : 'Chưa kéo quảng cáo';
  return (
    <div className={`mx-sync ${s.status === 'loi' ? 'bad' : running ? 'run' : ''}`}>
      {running ? <span className="mx-spin" aria-hidden="true" /> : <Icon name={s.status === 'loi' ? 'alert' : 'check'} size={16} />}
      <span className="grow small">{text}</span>
      {canSync && !running && <Btn small icon="refresh" busy={busy} onClick={async () => { if (await run('fb_ads_sync', {}, 'Đang kéo quảng cáo từ Facebook')) onRun(); }}>Cập nhật từ Facebook</Btn>}
    </div>
  );
}

// ---------- Kịch bản quảng cáo ----------
const AD_FILTERS = [['', 'Tất cả'], ['chay', 'Đang chạy'], ['khach', 'Có khách nhắn'], ['kb', 'Có kịch bản'], ['chua', 'Chưa có kịch bản']];
const adPass = (a, f) => (f === 'chay' ? a.status === 'ACTIVE' : f === 'khach' ? a.leads > 0 : f === 'kb' ? !!a.script : f === 'chua' ? !a.script : true);
const STALE_MS = 3 * 3600e3;   // mở tab mà quảng cáo kéo đã quá 3 giờ: tự kéo lại

// ---------- Tự động hóa: các mục của Page (thay mục Tự động hóa của Meta Business Suite) ----------
const GOAL = { chao: 'Chào mừng mọi người', tin: 'Chia sẻ thông tin', xep: 'Sắp xếp tin nhắn', hd: 'Tạo hoạt động', tv: 'Tư vấn bán hàng' };
const AI_MODE = { tat: 'Đang tắt', thu: 'Chỉ chạy thử (#thu ai)', bat: 'Đang bật' };
const ICE_SYNC = { cho: ['Đang đưa lên Messenger…', ''], dang_gui: ['Đang đưa lên Messenger…', ''], xong: ['Đã hiện trên Messenger', 'on'], loi: ['Chưa đưa lên Messenger được', 'bad'] };
const MAP_LINK = 'https://www.google.com/maps/search/?api=1&query=18+Cao+Giang+B%C3%A1t+Tr%C3%A0ng+H%C3%A0+N%E1%BB%99i';
const PLACEHOLDER_TEXT = /\[[^\]]{3,}\]/;   // "[điền số của cửa hàng]": phần mẫu chưa thay
// Mẫu điền sẵn cho các mục từ khóa (giống các gợi ý Giờ hoạt động / Thông tin liên hệ / Vị trí của Meta)
function kwPresets(hours) {
  const h = (hours || '08:00-21:00').replace('-', ' đến ');
  return {
    custom: { icon: 'tag', title: 'Từ khóa tùy chỉnh', desc: 'Trả lời tin nhắn chứa từ khóa cụ thể.', name: '', keywords: [], text: '' },
    hours: { icon: 'clock', title: 'Giờ hoạt động', desc: 'Trả lời tin nhắn hỏi về giờ mở cửa.', name: 'Giờ hoạt động',
      keywords: ['giờ mở cửa', 'mấy giờ mở cửa', 'mấy giờ đóng cửa', 'giờ làm việc', 'mở cửa đến mấy giờ', 'có mở cửa không'],
      text: `Dạ Gốm Vũ Gia mở cửa từ ${h} hằng ngày ạ. Anh/chị cứ qua cửa hàng xem hàng trực tiếp, hoặc nhắn em tư vấn ngay tại đây nhé.` },
    contact: { icon: 'phone', title: 'Thông tin liên hệ', desc: 'Trả lời tin nhắn hỏi số điện thoại, Zalo của cửa hàng.', name: 'Thông tin liên hệ',
      keywords: ['số điện thoại shop', 'sđt shop', 'hotline', 'zalo shop', 'số zalo', 'liên hệ thế nào', 'xin số điện thoại'],
      text: 'Dạ anh/chị liên hệ Gốm Vũ Gia qua số điện thoại / Zalo [điền số của cửa hàng], hoặc nhắn ngay tại đây, em luôn sẵn sàng tư vấn cho mình ạ.' },
    place: { icon: 'route', title: 'Vị trí', desc: 'Trả lời tin nhắn hỏi địa chỉ cửa hàng.', name: 'Vị trí cửa hàng',
      keywords: ['địa chỉ', 'ở đâu', 'cửa hàng ở', 'shop ở', 'chỉ đường', 'vị trí cửa hàng'],
      text: `Dạ cửa hàng Gốm Vũ Gia ở 18 Cao Giang, Bát Tràng, Hà Nội ạ. Anh/chị qua xem hàng trực tiếp nhé, bản đồ đây ạ: ${MAP_LINK}` },
  };
}
const kwNodes = (text) => [{ ...newNode('Bắt đầu'), id: 'start', steps: [say(text, 0)] }];

function AutoSwitch({ on, disabled, onChange, label }) {
  return (
    <button type="button" role="switch" aria-checked={!!on} aria-label={label} title={on ? 'Đang bật · bấm để tắt' : 'Đang tắt · bấm để bật'}
      className={`au-sw${on ? ' on' : ''}`} disabled={disabled} onClick={() => onChange(!on)}><span /></button>
  );
}
// Một dòng trong danh sách: trạng thái (công tắc / nhãn), tên + mô tả, mục tiêu, số lần chạy 7 ngày, nút sửa
function AutoRow({ icon, name, sub, goal, state, runs, last, action, children }) {
  return (
    <div className="au-row">
      <div className="au-state">{state}</div>
      <span className="au-ico"><Icon name={icon} size={17} /></span>
      <div className="au-main"><b>{name}</b>{sub && <span className="small muted">{sub}</span>}{children}</div>
      <span className="au-goal small">{goal}</span>
      <span className="au-runs small muted">{runs == null ? '' : runs ? <><b>{runs}</b> lần / 7 ngày{last ? <><br />gần nhất {agoText(last)}</> : null}</> : 'Chưa chạy trong 7 ngày'}</span>
      <div className="au-act">{action}</div>
    </div>
  );
}
const Fixed = ({ children = 'Luôn bật', tone = '' }) => <span className={`au-fixed ${tone}`}>{children}</span>;

function Automations({ d, go, onForm, onIce, onAds, reload }) {
  const { can } = useApp();
  const { run, busy } = useAction();
  const [q, setQ] = useState('');
  const ed = d.can_edit;
  const P = kwPresets(d.away_script?.hours);
  const full = (sc) => sc && d.scripts.find((x) => x.id === sc.id);
  const toggle = (sc, name) => (active) => run('fb_script_active', { id: sc.id, active }, `${active ? 'Đã bật' : 'Đã tắt'} “${name}”`).then((x) => x && reload());
  const sw = (sc, name) => (sc ? <AutoSwitch on={sc.active} disabled={!ed || busy} onChange={toggle(sc, name)} label={`Bật/tắt ${name}`} /> : <Fixed tone="muted">Chưa thiết lập</Fixed>);
  const editBtn = (sc, onOpen) => (ed || sc ? <Btn small onClick={onOpen}>{!sc ? 'Thiết lập' : ed ? 'Chỉnh sửa' : 'Xem'}</Btn> : null);
  const newKw = (k) => onForm({ ad_id: 'kw:new', name: P[k].name, keywords: P[k].keywords, nodes: kwNodes(P[k].text) });
  const ice = d.ice_script; const sync = ICE_SYNC[d.ice_sync?.status];
  const adOn = d.scripts.filter((s) => /^\d+$/.test(s.ad_id) && s.active).length;
  const members = [{ value: '', label: 'Không giao' }, ...d.members.map((m) => ({ value: m.id, label: m.name }))];
  const rows = [
    { k: 'ai', name: 'Bot tư vấn AI', goal: GOAL.tv, el: <AutoRow icon="chat" name="Bot tư vấn AI" goal={GOAL.tv}
      sub="Hỏi cỡ ban thờ, dòng men, gửi mẫu kèm ảnh rồi xin SĐT. Trả lời các tin không khớp mục từ khóa nào."
      state={<Fixed tone={d.ai.mode === 'bat' ? 'on' : 'muted'}>{AI_MODE[d.ai.mode] || 'Đang tắt'}</Fixed>}
      action={can('owner') ? <Btn small onClick={() => go?.('cai-dat', 'ai-bot')}>Thiết lập</Btn> : null} /> },
    { k: 'page', name: 'Tin trả lời tự động', goal: GOAL.chao, el: <AutoRow icon="chat" name="Tin trả lời tự động" goal={GOAL.chao} state={sw(d.page_script, 'Tin trả lời tự động')}
      sub="Gửi khi khách nhắn vào Page lần đầu (không qua quảng cáo) mà bot tư vấn không trả lời khách đó."
      runs={d.page_script?.runs} last={d.page_script?.last_run} action={editBtn(d.page_script, () => onForm(full(d.page_script) || { ad_id: 'page' }))} /> },
    { k: 'away', name: 'Tin nhắn vắng mặt', goal: GOAL.chao, el: <AutoRow icon="clock" name="Tin nhắn vắng mặt" goal={GOAL.chao} state={sw(d.away_script, 'Tin nhắn vắng mặt')}
      sub={d.away_script ? `Gửi khi khách nhắn ngoài giờ ${d.away_script.hours.replace('-', '–')}, mỗi khách tối đa 12 giờ một lần.` : 'Gửi khi khách nhắn ngoài giờ làm việc.'}
      runs={d.away_script?.runs} last={d.away_script?.last_run} action={editBtn(d.away_script, () => onForm(full(d.away_script) || { ad_id: 'away' }))} /> },
    { k: 'ice', name: 'Câu hỏi thường gặp', goal: GOAL.tin, el: <AutoRow icon="info" name="Câu hỏi thường gặp" goal={GOAL.tin} state={sw(ice, 'Câu hỏi thường gặp')}
      sub={ice?.questions?.length ? ice.questions.join(' · ') : 'Tối đa 4 câu hỏi hiện sẵn khi khách mở hộp thư lần đầu, khách bấm là nhận câu trả lời.'}
      runs={ice?.runs} last={ice?.last_run} action={editBtn(ice, () => onIce(ice ? { id: ice.id } : {}))}>
      {ice && sync && <span className={`au-sync small ${sync[1]}`} title={d.ice_sync.note || ''}>{ice.active ? sync[0] : 'Đang tắt: đã gỡ khỏi Messenger'}{ice.active && d.ice_sync.note ? `: ${d.ice_sync.note}` : ''}</span>}
    </AutoRow> },
    ...d.keyword_scripts.map((s) => ({ k: s.id, name: s.name, goal: GOAL.tin, el: <AutoRow icon="tag" name={s.name} goal={GOAL.tin} state={sw(s, s.name)}
      sub={<>Từ khóa: {s.keywords.join(', ')}</>} runs={s.runs} last={s.last_run} action={editBtn(s, () => onForm(full(s)))} /> })),
    { k: 'assign', name: 'Chỉ định người phụ trách', goal: GOAL.xep, el: <AutoRow icon="users" name="Chỉ định người phụ trách" goal={GOAL.xep}
      state={<Fixed tone={d.assign_to ? 'on' : 'muted'}>{d.assign_to ? 'Đang bật' : 'Đang tắt'}</Fixed>}
      sub="Khách mới nhắn vào Page tự giao cho người này. Hộp thư có lọc “Khách của tôi”, đổi người phụ trách từng khách ở cột bên phải hội thoại.">
      <div className="au-inline"><Select value={d.assign_to || ''} disabled={!ed || busy} options={members} aria-label="Người phụ trách khách mới"
        onChange={(v) => run('fb_assign_save', { user_id: v || null }, v ? 'Đã chọn người phụ trách khách mới' : 'Đã thôi giao khách mới').then((x) => x && reload())} /></div>
    </AutoRow> },
    { k: 'wait', name: 'Xác định tin nhắn chưa trả lời', goal: GOAL.xep, el: <AutoRow icon="bell" name="Xác định tin nhắn chưa trả lời" goal={GOAL.xep} state={<Fixed />}
      sub="Khách nhắn sau lần Page trả lời cuối hiện ở lọc “Chờ trả lời” của Hộp thư; khách im lâu hiện ở “Cần chăm sóc lại”." /> },
    { k: 'lead', name: 'Khách hàng tiềm năng', goal: GOAL.hd, el: <AutoRow icon="star" name="Khách hàng tiềm năng" goal={GOAL.hd} state={<Fixed />}
      sub="Khách để lại số điện thoại tự chuyển “Tiềm năng”; nhân viên trả lời trong hộp thư tự chuyển “Đã tư vấn”." /> },
    { k: 'ads', name: 'Kịch bản theo quảng cáo', goal: GOAL.chao, el: <AutoRow icon="chart" name="Kịch bản theo quảng cáo" goal={GOAL.chao}
      state={<Fixed tone={adOn ? 'on' : 'muted'}>{adOn ? `${adOn} đang bật` : 'Chưa bật'}</Fixed>} runs={d.ad_runs}
      sub="Khách bấm “Gửi tin nhắn” trên quảng cáo nhận kịch bản của quảng cáo đó, mỗi khách tối đa mỗi ngày một lần." action={<Btn small onClick={onAds}>Xem</Btn>} /> },
    { k: 'cmt', name: 'Bình luận để nhắn tin', goal: GOAL.tin, el: <AutoRow icon="ext" name="Bình luận để nhắn tin" goal={GOAL.tin} state={<Fixed tone="muted">Do Meta làm</Fixed>}
      sub="Khách bình luận bài viết thì Page tự nhắn riêng. Mục này để Meta Business Suite xử lý."
      action={<a className="btn btn-sm" href="https://business.facebook.com/latest/inbox/automated_responses" target="_blank" rel="noreferrer">Mở Meta</a>} /> },
  ];
  const t = norm(q.trim());
  const shown = rows.filter((r) => !t || norm(`${r.name} ${r.goal}`).includes(t));
  const hasKw = (name) => d.keyword_scripts.some((s) => norm(s.name) === norm(name));
  const tips = !ed ? [] : [
    ...Object.entries(P).filter(([k, p]) => k === 'custom' || !hasKw(p.name)).map(([k, p]) => ({ k, icon: p.icon, title: p.title, desc: p.desc, open: () => newKw(k) })),
    ...(!ice ? [{ k: 'ice', icon: 'info', title: 'Câu hỏi thường gặp', desc: 'Câu hỏi khách bấm được ngay khi mở hộp thư.', open: () => onIce({}) }] : []),
    ...(!d.page_script ? [{ k: 'page', icon: 'chat', title: 'Tin trả lời tự động', desc: 'Chào khách nhắn vào Page lần đầu.', open: () => onForm({ ad_id: 'page' }) }] : []),
    ...(!d.away_script ? [{ k: 'away', icon: 'clock', title: 'Tin nhắn vắng mặt', desc: 'Báo khách khi nhắn ngoài giờ làm việc.', open: () => onForm({ ad_id: 'away' }) }] : []),
  ];
  return (
    <div className="stack">
      <div className="au-intro small muted">Các mục ở đây thay cho <b>Hộp thư → Tự động hóa</b> của Meta Business Suite. Mục nào bật trong sổ thì tắt mục tương ứng bên Meta, để khách không nhận hai tin.
        Thứ tự trả lời một tin của khách: nút khách bấm → mục từ khóa → kịch bản quảng cáo → bot tư vấn AI → tin trả lời tự động / vắng mặt.</div>
      {tips.length > 0 && <div className="au-tips-wrap"><b>Gợi ý cho bạn</b>
        <div className="au-tips">{tips.map((x) => (
          <div key={x.k} className="au-tip"><span className="au-ico"><Icon name={x.icon} size={17} /></span><b>{x.title}</b><span className="small muted grow">{x.desc}</span>
            <Btn small onClick={x.open}>Dùng thử</Btn></div>))}</div></div>}
      <div className="au-list">
        <div className="au-list-head"><b>Tự động hóa của bạn</b><span className="grow" /><div style={{ flex: '0 1 300px' }}><Search value={q} onChange={setQ} placeholder="Tìm theo tên hoặc mục tiêu" /></div>
          {ed && <Btn kind="primary" small icon="plus" onClick={() => newKw('custom')}>Thêm mục từ khóa</Btn>}</div>
        <div className="au-cols small muted"><span>Trạng thái</span><span /><span>Tên</span><span>Mục tiêu</span><span>Đã chạy</span><span /></div>
        {shown.map((r) => <React.Fragment key={r.k}>{r.el}</React.Fragment>)}
        {shown.length === 0 && <div className="mx-empty muted">Không có mục nào khớp “{q}”</div>}
      </div>
    </div>
  );
}

// Từ khóa: gõ rồi Enter hoặc dấu phẩy để thêm; dán danh sách cách nhau bằng dấu phẩy
function KeywordInput({ value, onChange }) {
  const [t, setT] = useState('');
  const add = (s) => {
    const list = s.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean);
    const seen = new Set(value.map((x) => norm(x)));
    const fresh = list.filter((x) => { const k = norm(x); if (seen.has(k)) return false; seen.add(k); return true; });
    if (fresh.length) onChange([...value, ...fresh].slice(0, 30));
    setT('');
  };
  return (
    <div className="au-kw">
      {value.map((k) => <span key={k} className="au-chip">{k}<button type="button" aria-label={`Bỏ từ khóa ${k}`} onClick={() => onChange(value.filter((x) => x !== k))}><Icon name="x" size={12} /></button></span>)}
      <input className="au-kw-in" value={t} maxLength={60} placeholder={value.length ? 'Thêm từ khóa…' : 'Gõ từ khóa rồi Enter, ví dụ: địa chỉ'}
        onChange={(e) => (/[,;]/.test(e.target.value) ? add(e.target.value) : setT(e.target.value))}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(t); } else if (e.key === 'Backspace' && !t && value.length) onChange(value.slice(0, -1)); }}
        onBlur={() => t.trim() && add(t)} onPaste={(e) => { const s = e.clipboardData.getData('text'); if (/[,;\n]/.test(s)) { e.preventDefault(); add(s); } }} />
    </div>
  );
}

// Câu hỏi thường gặp: tối đa 4 câu (Meta hiện sẵn trên hộp thư trống của khách), mỗi câu kèm các tin trả lời
const MAX_ICE = 4;
const iceRow = (q = '', text = '') => ({ k: uid(), q, steps: [say(text, 0)] });
function IceForm({ script, onClose }) {
  const { rpc } = useApp();
  const { run, busy } = useAction();
  const [f, setF] = useState(() => (script.id ? null : { id: null, name: 'Câu hỏi thường gặp', active: true, natural: true, rows: [
    iceRow('Cửa hàng ở đâu ạ?', 'Dạ cửa hàng Gốm Vũ Gia ở 18 Cao Giang, Bát Tràng, Hà Nội ạ. Anh/chị qua xem hàng trực tiếp nhé.'),
    iceRow('Tư vấn bộ đồ thờ theo cỡ ban', 'Dạ anh/chị cho em xin chiều dài ban thờ nhà mình (ví dụ 1m53, 1m75) để em gửi mẫu phù hợp ạ.')] }));
  const [err, setErr] = useState(null);
  useEffect(() => {
    if (!script.id) return;
    rpc('fb_script_get', { id: script.id }).then((s) => {
      const start = s.nodes[0];
      setF({ id: s.id, name: s.name, active: s.active, natural: s.natural,
        rows: start.buttons.map((b) => ({ k: uid(), q: b.q, steps: withKeys(s.nodes.find((n) => n.id === b.to)?.steps || []) })) });
    }).catch(setErr);
  }, [script.id]);   // eslint-disable-line react-hooks/exhaustive-deps
  const upd = (k, v) => setF((x) => ({ ...x, rows: x.rows.map((r) => (r.k === k ? { ...r, ...v } : r)) }));
  const save = async () => {
    const bad = f.rows.findIndex((r) => !r.q.trim() || !r.steps.some(filled));
    if (!f.rows.length) { setErr('Thêm ít nhất một câu hỏi'); return; }
    if (bad >= 0) { setErr(`Câu hỏi ${bad + 1} cần có chữ và ít nhất một tin trả lời`); return; }
    setErr(null);
    const nodes = [{ id: 'start', title: 'Câu hỏi thường gặp', steps: [], ask: null, after: null, buttons: f.rows.map((r, i) => ({ q: r.q.trim(), to: `q${i + 1}` })) },
      ...f.rows.map((r, i) => ({ id: `q${i + 1}`, title: r.q.trim().slice(0, 60), steps: stepsOut(r.steps), buttons: [], ask: null, after: null }))];
    if (await run('fb_script_save', { id: f.id, ad_id: 'ice', name: f.name, active: f.active, natural: f.natural, nodes }, 'Đã lưu câu hỏi thường gặp')) onClose();
  };
  const del = async () => { if (window.confirm('Xóa câu hỏi thường gặp? Các câu hỏi sẽ được gỡ khỏi Messenger.') && await run('fb_script_delete', { id: f.id }, 'Đã xóa câu hỏi thường gặp')) onClose(); };
  return (
    <Modal title="Câu hỏi thường gặp" size="xl" className="kb-modal" onClose={onClose}
      footer={f && <><Check checked={f.active} onChange={(v) => setF((x) => ({ ...x, active: v }))}>Đang bật</Check>{f.id && <Btn icon="trash" busy={busy} onClick={del}>Xóa</Btn>}<span className="grow" />
        <Btn onClick={onClose}>Hủy</Btn><Btn kind="primary" busy={busy} onClick={save}>Lưu</Btn></>}>
      <ErrorBox error={err} />
      {!f && !err && <div className="muted">Đang mở…</div>}
      {f && <div className="au-ice">
        <div className="stack">
          <div className="small muted">Khách mở hộp thư với Page lần đầu sẽ thấy sẵn các câu hỏi này (tối đa {MAX_ICE} câu, mỗi câu tối đa 80 ký tự). Khách bấm câu nào, sổ gửi các tin trả lời của câu đó.
            Lưu xong sổ tự đưa câu hỏi lên Messenger; tắt hoặc xóa thì gỡ xuống.</div>
          {f.rows.map((r, i) => (
            <div key={r.k} className="au-ice-q">
              <div className="row gap"><span className="kb-num">{i + 1}</span>
                <Input value={r.q} onChange={(q) => upd(r.k, { q })} maxLength={80} placeholder="Ví dụ: Cửa hàng ở đâu ạ?" aria-label={`Câu hỏi ${i + 1}`} />
                <span className="small muted">{r.q.length}/80</span>
                <button type="button" className="icon-btn" aria-label={`Bỏ câu hỏi ${i + 1}`} title="Bỏ câu hỏi" onClick={() => setF((x) => ({ ...x, rows: x.rows.filter((y) => y.k !== r.k) }))}><Icon name="trash" size={15} /></button></div>
              <StepList steps={r.steps} onChange={(steps) => upd(r.k, { steps })} max={MAX_REPLY_STEPS} hint="Câu trả lời gửi khi khách bấm câu hỏi này" />
            </div>))}
          {f.rows.length < MAX_ICE && <div><Btn icon="plus" onClick={() => setF((x) => ({ ...x, rows: [...x.rows, iceRow()] }))}>Thêm câu hỏi</Btn></div>}
        </div>
        <div className="kb-side"><div className="field-label">Khách thấy khi mở hộp thư</div>
          <div className="au-ice-prev">{f.rows.filter((r) => r.q.trim()).map((r) => <span key={r.k} className="au-ice-pill">{r.q.trim()}</span>)}
            {!f.rows.some((r) => r.q.trim()) && <span className="small muted">Chưa có câu hỏi</span>}</div></div>
      </div>}
    </Modal>
  );
}

function Scripts({ go }) {
  const { rpc, can } = useApp();
  const [ice, setIce] = useState(null); const adsRef = useRef(null);
  const [tick, setTick] = useState(0);
  const r = useRpcData('fb_scripts', { t: tick });
  const d = r.data; const s = d?.ads_sync;
  const [q, setQ] = useState(''); const [flt, setFlt] = useState('');
  const [form, setForm] = useState(null); const [view, setView] = useState(null);
  const running = s?.status === 'cho' || s?.status === 'dang_chay';
  useEffect(() => {
    if (!running) return undefined;
    const t = setTimeout(() => setTick((x) => x + 1), 3000);
    return () => clearTimeout(t);
  }, [running, tick]);
  const auto = useRef(false);
  useEffect(() => {
    if (!d || auto.current || !d.can_sync || !s.ready || running) return;
    auto.current = true;
    if (!s.at || s.status === 'loi' || Date.now() - Date.parse(s.at) > STALE_MS) rpc('fb_ads_sync', {}).then(() => setTick((x) => x + 1)).catch(() => {});
  }, [d]);   // eslint-disable-line react-hooks/exhaustive-deps
  const t = norm(q.trim());
  const ads = d?.ads || [];
  const shown = ads.filter((a) => adPass(a, flt) && (!t || [a.name, a.title, a.body, a.campaign_name, a.adset_name, a.ad_id, a.script?.name].some((x) => norm(x).includes(t))));
  const open = (a) => {
    if (!d.can_edit) { setView(a); return; }
    setForm(d.scripts.find((x) => x.id === a.script?.id) || { ad_id: a.ad_id, name: adName(a).slice(0, 100) });
  };
  return (
    <div className="stack">
      <ErrorBox error={r.error} />
      {d && d.mode !== 'bat' && <Note tone="warn">Page đang ở chế độ <b>{MODE[d.mode]}</b>: kịch bản chưa tự gửi cho khách bấm quảng cáo. Bật ở <b>Thiết lập → Messenger</b>.
        {d.mode === 'thu' && <> Để thử, nhắn vào Page “<b>#thu</b> &lt;mã quảng cáo&gt;”.</>}</Note>}
      {s && !(s.ready && s.status === 'xong') && <AdsBar s={s} canSync={d.can_sync} owner={can('owner')} onRun={() => setTick((x) => x + 1)} />}
      {d && <Automations d={d} go={go} onForm={setForm} onIce={setIce} onAds={() => adsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })} reload={() => setTick((x) => x + 1)} />}
      <div className="kb-ads-head" ref={adsRef}><b>Kịch bản theo quảng cáo</b><span className="small muted">khách bấm “Gửi tin nhắn” trên quảng cáo · mỗi khách tối đa mỗi ngày một lần</span></div>
      <div className="row gap wrap">
        <div style={{ flex: '1 1 260px', maxWidth: 420 }}><Search value={q} onChange={setQ} placeholder="Tìm tên quảng cáo, chiến dịch, nội dung, ID" /></div>
        <div className="mx-filters">{AD_FILTERS.map(([k, l]) => (
          <button key={k} className={`chip${flt === k ? ' on' : ''}`} onClick={() => setFlt(k)}>{l}<span className="mx-n">{ads.filter((a) => adPass(a, k)).length}</span></button>))}</div>
        <span className="grow" />
        {s?.ready && s.status === 'xong' && <AdsBar mini s={s} canSync={d.can_sync} onRun={() => setTick((x) => x + 1)} />}
        {d?.can_edit && <Btn kind="primary" icon="plus" onClick={() => setForm({})}>Thêm kịch bản</Btn>}
      </div>
      {!d && !r.error && <div className="muted">Đang tải…</div>}
      {d && shown.length === 0 && <div className="mx-empty"><Icon name="chat" size={28} /><div>{ads.length ? 'Không có quảng cáo khớp bộ lọc' : 'Chưa có quảng cáo nào'}</div></div>}
      <div className="mx-ads">{shown.map((a) => (
        <button key={a.ad_id} className="mx-ad-card" onClick={() => open(a)}>
          <AdThumb url={a.image_url} size={76} />
          <span className="mx-ad-main">
            <b className="mx-ad-name">{adName(a)}</b>
            {(a.campaign_name || a.adset_name) && <span className="small muted mx-ell">{[a.campaign_name, a.adset_name].filter(Boolean).join(' › ')}</span>}
            {a.body && <span className="small mx-ad-body clamp">{a.body}</span>}
            <span className="mx-tags"><AdStatus s={a.status} /><span className="mx-tag">{a.leads} khách trong sổ</span>
              {a.msg_starts != null && <span className="mx-tag">{a.msg_starts} lượt nhắn</span>}
              {a.spend != null && <span className="mx-tag">Chi {cur(a.spend, a.currency)}</span>}</span>
            <span className={`mx-ad-script${a.script ? (a.script.active ? ' on' : ' off') : ''}`}>
              {a.script ? `Kịch bản: ${a.script.name}${a.script.active ? '' : ' (đang tắt)'}` : d.can_edit ? 'Chưa có kịch bản · bấm để soạn' : 'Chưa có kịch bản'}</span>
          </span>
        </button>))}</div>
      {view && <Modal title="Chi tiết quảng cáo" onClose={() => setView(null)}><AdCard ad={view} full />
        {view.script && <div className="small" style={{ marginTop: 8 }}>Kịch bản: <b>{view.script.name}</b> · {view.script.active ? 'đang bật' : 'đang tắt'}</div>}</Modal>}
      {form && d && <ScriptForm script={form} ads={ads} onClose={() => { setForm(null); setTick((x) => x + 1); }} />}
      {ice && <IceForm script={ice} onClose={() => { setIce(null); setTick((x) => x + 1); }} />}
    </div>
  );
}

// ---------- Soạn kịch bản: chuỗi tin (chữ, ảnh) có thời gian chờ + các nút câu hỏi, xem trước như Messenger ----------
const DELAYS = [0, 1, 2, 3, 5, 8, 10, 15, 20, 30, 45, 60];
const MAX_STEPS = 20; const MAX_REPLY_STEPS = 10; const MAX_IMAGES = 10;
const say = (text = '', delay = 2) => ({ k: uid(), type: 'text', text, delay });
const pics = (delay = 2) => ({ k: uid(), type: 'image', images: [], delay });
// Thời gian chờ như người gõ: tin dài chờ lâu hơn (khoảng 25 ký tự / giây), ảnh 2 giây
const autoDelay = (s, i) => (i === 0 ? 0 : s.type === 'image' ? 2 : Math.min(8, Math.max(1, Math.round(s.text.length / 25))));
const filled = (s) => (s.type === 'image' ? s.images.length > 0 : !!s.text.trim());
const withKeys = (steps) => steps.map((s) => ({ ...s, k: uid(), ...(s.type === 'image' ? { images: s.images.map((im) => ({ ...im, k: uid() })) } : {}) }));
const stepsOut = (steps) => steps.filter(filled).map((s) => (s.type === 'image'
  ? { type: 'image', delay: s.delay, images: s.images.map((im) => (im.id ? { id: im.id } : { src: im.src })) } : { type: 'text', delay: s.delay, text: s.text.trim() }));
const waitText = (d, natural) => (d ? `${natural ? 'khoảng ' : ''}${d} giây` : 'gửi ngay');

function DelayPick({ value, onChange }) {
  return (
    <label className="kb-delay" title="Thời gian chờ trước khi gửi tin này. Trong lúc chờ khách thấy “đang soạn tin…”">
      <Icon name="clock" size={14} />
      <select value={value} onChange={(e) => onChange(Number(e.target.value))} aria-label="Thời gian chờ trước khi gửi">
        {DELAYS.map((d) => <option key={d} value={d}>{d ? `Chờ ${d} giây` : 'Gửi ngay'}</option>)}
      </select>
    </label>
  );
}

function ImagePick({ images, onChange }) {
  const ref = useRef(null); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const add = async (files) => {
    const ok = files.filter((f) => f.type.startsWith('image/')).slice(0, MAX_IMAGES - images.length);
    if (!ok.length) return;
    setBusy(true); setErr('');
    try {
      const srcs = await Promise.all(ok.map((f) => resizeImage(f, 1280, 0.86)));
      onChange([...images, ...srcs.map((src) => ({ k: uid(), src }))]);
    } catch { setErr('Không đọc được ảnh, thử ảnh khác'); } finally { setBusy(false); }
  };
  return (
    <div className="kb-imgs" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); add([...e.dataTransfer.files]); }}>
      {images.map((im, i) => (
        <div key={im.k} className="kb-img">
          {im.src ? <img src={im.src} alt={`Ảnh ${i + 1}`} /> : <span className="small muted">Ảnh không còn</span>}
          <button type="button" className="kb-img-x" aria-label={`Bỏ ảnh ${i + 1}`} onClick={() => onChange(images.filter((x) => x.k !== im.k))}><Icon name="x" size={13} /></button>
        </div>))}
      {images.length < MAX_IMAGES && (
        <button type="button" className="kb-img-add" disabled={busy} onClick={() => ref.current.click()}>
          {busy ? <span className="mx-spin" aria-hidden="true" /> : <Icon name="plus" size={18} />}<span>{busy ? 'Đang xử lý…' : 'Thêm ảnh'}</span>
        </button>)}
      <input ref={ref} type="file" accept="image/*" multiple hidden onChange={(e) => { add([...e.target.files]); e.target.value = ''; }} />
      {err && <div className="small" style={{ color: 'var(--bad)', width: '100%' }}>{err}</div>}
      {images.length === 0 && !busy && <div className="small muted" style={{ width: '100%' }}>Chọn hoặc kéo thả tối đa {MAX_IMAGES} ảnh. Ảnh được thu nhỏ trước khi lưu.</div>}
    </div>
  );
}

function StepList({ steps, onChange, max, hint = 'Ví dụ: Dạ Gốm Vũ Gia xin chào anh/chị ạ. Em gửi anh/chị mẫu anh/chị đang xem nhé:' }) {
  const upd = (i, v) => onChange(steps.map((s, j) => (j === i ? { ...s, ...v } : s)));
  const move = (i, d) => { const a = [...steps]; [a[i], a[i + d]] = [a[i + d], a[i]]; onChange(a); };
  return (
    <div className="kb-steps">
      {steps.map((s, i) => (
        <div key={s.k} className="kb-step">
          <div className="kb-step-head">
            <span className="kb-num">{i + 1}</span>
            <Icon name={s.type === 'image' ? 'image' : 'chat'} size={15} />
            <b>{s.type === 'image' ? `Ảnh${s.images.length ? ` (${s.images.length})` : ''}` : 'Tin nhắn'}</b>
            <span className="grow" />
            <DelayPick value={s.delay} onChange={(delay) => upd(i, { delay })} />
            <button type="button" className="icon-btn" disabled={i === 0} aria-label="Đưa lên" title="Đưa lên" onClick={() => move(i, -1)}><Icon name="upc" size={15} /></button>
            <button type="button" className="icon-btn" disabled={i === steps.length - 1} aria-label="Đưa xuống" title="Đưa xuống" onClick={() => move(i, 1)}><Icon name="down" size={15} /></button>
            <button type="button" className="icon-btn" aria-label="Bỏ tin này" title="Bỏ tin này" onClick={() => onChange(steps.filter((x) => x.k !== s.k))}><Icon name="trash" size={15} /></button>
          </div>
          {s.type === 'image' ? <ImagePick images={s.images} onChange={(images) => upd(i, { images })} /> : (
            <div className="kb-text">
              <TextArea value={s.text} onChange={(text) => upd(i, { text })} rows={Math.min(8, Math.max(2, s.text.split('\n').length + Math.floor(s.text.length / 70)))} maxLength={2000}
                placeholder={i === 0 ? hint : 'Nội dung tin nhắn'} />
              {s.text.length > 1500 && <span className="kb-count">{s.text.length}/2000</span>}
            </div>)}
        </div>))}
      <div className="row gap wrap">
        {steps.length < max && <><Btn small icon="chat" onClick={() => onChange([...steps, say('', steps.length ? 2 : 0)])}>Thêm tin nhắn</Btn>
          <Btn small icon="image" onClick={() => onChange([...steps, pics(steps.length ? 2 : 0)])}>Thêm ảnh</Btn></>}
        <span className="grow" />
        {steps.length > 1 && <Btn small kind="ghost" icon="clock" onClick={() => onChange(steps.map((s, i) => ({ ...s, delay: autoDelay(s, i) })))}
          title="Tin dài chờ lâu hơn (như đang gõ), ảnh chờ 2 giây, tin đầu gửi ngay">Tự đặt thời gian chờ</Btn>}
      </div>
    </div>
  );
}

// ---------- Kịch bản rẽ nhánh: các bước, mỗi bước có nút cho khách chọn dẫn sang bước khác ----------
const MAX_NODES = 40;
const nodeId = () => `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const newNode = (title = '', text = '') => ({ id: nodeId(), title, steps: [say(text, 1)], buttons: [], ask: null, after: null });
const btn = (q = '', to = '') => ({ k: uid(), q, to });
const nodeName = (n, i) => n.title.trim() || (i === 0 ? 'Bắt đầu' : 'Bước chưa đặt tên');

// Cây các bước theo nút bấm, bắt đầu từ bước đầu: mỗi bước kèm các nút của nó (nút chưa nối hiện cảnh báo);
// parent: bước cha đầu tiên dẫn tới (đường đi ngắn để hiện "Bắt đầu › Men lam › …"); bước chưa có nút nào dẫn tới xếp riêng
function outline(nodes) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const seen = new Set(); const rows = []; const parent = new Map();
  const walk = (n, depth, via, from) => {
    if (!n) return;
    if (seen.has(n.id)) { rows.push({ n, depth, via, again: true }); return; }
    seen.add(n.id); rows.push({ n, depth, via }); parent.set(n.id, from ? { id: from, q: via } : null);
    for (const b of n.buttons) {
      if (b.to && byId.has(b.to)) walk(byId.get(b.to), depth + 1, b.q.trim() || 'Nút chưa có chữ', n.id);
      else if (b.q.trim()) rows.push({ open: true, depth: depth + 1, via: b.q.trim(), from: n.id, k: b.k });
    }
    if (n.ask === 'phone' && n.after) walk(byId.get(n.after), depth + 1, 'Khách gửi SĐT', n.id);
  };
  walk(nodes[0], 0, null, null);
  return { rows, parent, loose: nodes.filter((n) => !seen.has(n.id)) };
}

// Việc còn thiếu trước khi lưu (bấm để mở đúng bước)
function problems(nodes, loose) {
  const ids = new Set(nodes.map((n) => n.id)); const out = [];
  nodes.forEach((n, i) => {
    const name = nodeName(n, i);
    if (!n.steps.some(filled)) out.push({ id: n.id, bad: true, text: `“${name}” chưa có tin nào` });
    const open = n.buttons.filter((b) => b.q.trim() && !(b.to && ids.has(b.to))).length;
    if (open) out.push({ id: n.id, bad: true, text: `“${name}”: ${open} lựa chọn chưa chọn bước tiếp theo` });
    if (n.buttons.some((b) => b.to && !b.q.trim())) out.push({ id: n.id, bad: true, text: `“${name}”: có nút chưa có chữ` });
  });
  for (const n of loose) out.push({ id: n.id, text: `“${nodeName(n, nodes.indexOf(n))}” chưa có lựa chọn nào dẫn tới, khách sẽ không nhận được` });
  return out;
}

function FlowTree({ nodes, rows, loose, sel, onSel }) {
  const idx = new Map(nodes.map((n, i) => [n.id, i]));
  const item = (r, key) => r.open ? (
    <button type="button" key={key} className={`kb-node open${r.from === sel ? ' near' : ''}`} style={{ paddingLeft: 8 + r.depth * 14 }} onClick={() => onSel(r.from)} title="Bấm để chọn bước tiếp theo cho lựa chọn này">
      <span className="kb-via"><i>{r.via}</i></span><span className="kb-node-t">Chưa chọn bước tiếp theo</span>
    </button>) : (
    <button type="button" key={key} className={`kb-node${r.n.id === sel ? ' on' : ''}${r.again ? ' again' : ''}${r.n.steps.some(filled) ? '' : ' empty'}`} style={{ paddingLeft: 8 + r.depth * 14 }} onClick={() => onSel(r.n.id)}>
      {r.via && <span className="kb-via"><i>{r.via}</i></span>}
      <span className="kb-node-t">{r.again ? '↺ ' : ''}{nodeName(r.n, idx.get(r.n.id))}{r.n.ask === 'phone' ? ' · xin SĐT' : ''}</span>
    </button>);
  return (
    <div className="kb-tree" aria-label="Sơ đồ các bước">
      {rows.map((r, i) => item(r, `r${i}`))}
      {loose.length > 0 && <><div className="kb-tree-sep small muted">Chưa có lựa chọn nào dẫn tới</div>{loose.map((n) => item({ n, depth: 0 }, n.id))}</>}
      <div className="kb-tree-tip small muted">Thêm lựa chọn ở bước bên phải: mỗi lựa chọn tự tạo bước tiếp theo và hiện ở đây.</div>
    </div>
  );
}

// Chọn bước tiếp theo cho một nút (hoặc tạo bước mới mang tên nút)
function NextPick({ nodes, value, onChange, onNew, empty = 'Chọn bước tiếp theo…', self }) {
  return (
    <select className={`inp kb-next${value ? '' : ' unset'}`} value={value || ''} onChange={(e) => (e.target.value === '+' ? onNew() : onChange(e.target.value))}>
      <option value="">{empty}</option>
      {nodes.map((n, i) => n.id !== self && <option key={n.id} value={n.id}>{nodeName(n, i)}</option>)}
      {onNew && nodes.length < MAX_NODES && <option value="+">+ Tạo bước mới</option>}
    </select>
  );
}

// Thêm một hoặc nhiều lựa chọn cùng lúc; mặc định mỗi lựa chọn tự có bước tiếp theo mới mang tên nó
function AddChoices({ nodes, node, room, onAdd }) {
  const [draft, setDraft] = useState(''); const [to, setTo] = useState('each');
  const list = draft.split(/[,;\n]/).map((x) => x.trim().slice(0, 20)).filter(Boolean).slice(0, room);
  const add = () => { if (!list.length) return; onAdd(list, to); setDraft(''); };
  if (room <= 0) return <div className="small muted">Đã đủ 10 lựa chọn.</div>;
  return (
    <div className="kb-add">
      <Input value={draft} onChange={setDraft} maxLength={200} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }}
        placeholder={node.buttons.length ? 'Gõ thêm lựa chọn rồi Enter' : 'Ví dụ: Men lam, Men lam vẽ vàng, Men hoàng thổ'} aria-label="Lựa chọn mới" />
      <select className="inp" value={to} onChange={(e) => setTo(e.target.value)} aria-label="Lựa chọn mới dẫn tới">
        <option value="each">Mỗi lựa chọn một bước mới</option>
        <option value="one">Tất cả cùng tới một bước mới</option>
        <optgroup label="Cùng tới bước có sẵn">{nodes.map((n, i) => n.id !== node.id && <option key={n.id} value={n.id}>{nodeName(n, i)}</option>)}</optgroup>
      </select>
      <Btn small kind="primary" icon="plus" disabled={!list.length} onClick={add}>{list.length > 1 ? `Thêm ${list.length} lựa chọn` : 'Thêm lựa chọn'}</Btn>
      <div className="small muted kb-add-tip">Nhiều lựa chọn thì cách nhau dấu phẩy. Mỗi lựa chọn tối đa 20 ký tự (Messenger cắt bớt chữ dài).</div>
    </div>
  );
}

function NodeEdit({ nodes, node, index, path, from, onChange, onNew, onAddChoices, onRename, onDropBtn, onSel, onDelete }) {
  const set = (v) => onChange({ ...node, ...v });
  const setBtn = (k, v) => set({ buttons: node.buttons.map((b) => (b.k === k ? { ...b, ...v } : b)) });
  const back = path.length > 1 ? path[path.length - 2] : null;
  return (
    <div className="stack">
      {path.length > 1 && <nav className="kb-crumb small" aria-label="Đường đi tới bước này">
        <Btn small kind="ghost" icon="back" onClick={() => onSel(back.id)}>Quay lại</Btn>
        {path.map((p, i) => (
          <React.Fragment key={p.id + i}>
            {i > 0 && <span className="muted">›</span>}
            {p.q && <span className="kb-crumb-q">{p.q}</span>}
            {i < path.length - 1 ? <button type="button" className="kb-crumb-a" onClick={() => onSel(p.id)}>{p.name}</button> : <b>{p.name}</b>}
          </React.Fragment>))}
      </nav>}
      {from.length > 1 && <div className="small muted">Được dẫn tới từ {from.length} lựa chọn: {from.map((x, i) => <React.Fragment key={i}>{i > 0 && ', '}<button type="button" className="kb-crumb-a" onClick={() => onSel(x.id)}>{x.name}</button> › {x.q}</React.Fragment>)}</div>}
      <div className="row gap">
        <div className="grow"><Field label={index === 0 ? 'Tên bước (bước đầu, gửi trước tiên)' : 'Tên bước (chỉ để bạn dễ nhận ra)'}>
          <Input value={node.title} onChange={(title) => set({ title })} maxLength={60} placeholder={index === 0 ? 'Bắt đầu' : 'Ví dụ: Hỏi kích thước ban thờ'} /></Field></div>
        {index > 0 && <Btn small icon="trash" onClick={onDelete} title="Xóa bước này">Xóa bước</Btn>}
      </div>
      <div><div className="field-label">1. Tin gửi ở bước này</div>
        <StepList steps={node.steps} onChange={(steps) => set({ steps })} max={index === 0 ? MAX_STEPS : MAX_REPLY_STEPS}
          hint={index === 0 ? undefined : 'Ví dụ: Dạ bên em có 3 cỡ ban thờ chung cư ạ, anh/chị xem ảnh nhé:'} /></div>
      <div className="kb-btns">
        <div className="field-label">2. Lựa chọn cho khách <span className="muted">(nút hiện dưới tin cuối, tối đa 10)</span></div>
        {node.buttons.map((b) => (
          <div key={b.k} className={`kb-btn-row${b.q.trim() && !b.to ? ' unset' : ''}`}>
            <span className="kb-btn-q"><Input value={b.q} onChange={(q) => { if (b.to) onRename(b.to, b.q, q); setBtn(b.k, { q }); }} maxLength={20} placeholder="Chữ trên nút" aria-label="Chữ trên nút" /></span>
            <span className="kb-arrow">→</span>
            <NextPick nodes={nodes} value={b.to} self={node.id} onChange={(to) => setBtn(b.k, { to })} onNew={() => setBtn(b.k, { to: onNew(b.q).id })} />
            {b.to ? <Btn small onClick={() => onSel(b.to)} title="Soạn bước khách nhận khi bấm lựa chọn này">Soạn <Icon name="chev" size={14} /></Btn>
              : <Btn small kind="primary" icon="plus" onClick={() => setBtn(b.k, { to: onNew(b.q).id })}>Tạo bước</Btn>}
            <button type="button" className="icon-btn" title="Bỏ lựa chọn" aria-label="Bỏ lựa chọn" onClick={() => onDropBtn(node.id, b.k)}><Icon name="trash" size={15} /></button>
          </div>))}
        <AddChoices nodes={nodes} node={node} room={10 - node.buttons.length} onAdd={(qs, to) => onAddChoices(node.id, qs, to)} />
      </div>
      <div className="kb-ask">
        <Check checked={node.ask === 'phone'} onChange={(on) => set({ ask: on ? 'phone' : null, after: on ? node.after : null })}>
          3. Xin số điện thoại: thêm nút “Gửi số điện thoại” của Messenger, khách cũng có thể tự gõ số</Check>
        {node.ask === 'phone' && <div className="kb-btn-row">
          <span className="small">Khách gửi SĐT xong thì gửi</span><span className="kb-arrow">→</span>
          <NextPick nodes={nodes} value={node.after} self={node.id} empty="Không gửi gì thêm" onChange={(after) => set({ after: after || null })}
            onNew={() => set({ after: onNew('Cảm ơn khách').id })} />
          {node.after ? <Btn small onClick={() => onSel(node.after)}>Soạn <Icon name="chev" size={14} /></Btn>
            : <Btn small icon="plus" onClick={() => set({ after: onNew('Cảm ơn khách').id })}>Tạo bước cảm ơn</Btn>}
        </div>}
        {node.ask === 'phone' && <div className="small muted">Sổ tự ghi SĐT vào khách, chuyển khách sang “Tiềm năng”.</div>}
      </div>
    </div>
  );
}

// Mẫu để bắt đầu nhanh: hỏi dòng men → hỏi cỡ ban thờ → xin SĐT gửi báo giá → cảm ơn
function sampleFlow(startId) {
  const node = (title, text, x = {}) => ({ ...newNode(title, text), ...x });
  const thanks = node('Cảm ơn khách', 'Dạ em cảm ơn anh/chị ạ. Em gửi báo giá chi tiết qua Zalo số này ngay, anh/chị để ý tin nhắn giúp em nhé!');
  const sizes = ['Ban thờ lớn', 'Ban thờ chung cư', 'Ban thờ nhỏ', 'Ban thờ thần tài'].map((s) => node(s,
    `Dạ mẫu cho ${s.toLowerCase()} bên em có nhiều kích thước và mức giá ạ. Anh/chị cho em xin số điện thoại (Zalo) để em gửi báo giá chi tiết kèm ảnh thật nhé!`,
    { ask: 'phone', after: thanks.id }));
  const toSizes = () => sizes.map((s) => btn(s.title, s.id));
  const glazes = ['Men lam', 'Men lam vẽ vàng', 'Men hoàng thổ'].map((g) => node(g,
    `Dạ dòng ${g.toLowerCase()} là mẫu bán chạy của Gốm Vũ Gia ạ. Anh/chị đang cần đồ thờ cho ban thờ cỡ nào ạ?`, { buttons: toSizes() }));
  const start = { ...node('Bắt đầu', 'Dạ Gốm Vũ Gia xin chào anh/chị ạ. Anh/chị đang quan tâm dòng sản phẩm nào để em tư vấn ạ?'), id: startId, buttons: glazes.map((g) => btn(g.title, g.id)) };
  start.steps[0].delay = 0;
  return [start, ...glazes, ...sizes, thanks];
}

// Khung xem trước: đi thử kịch bản như khách, bấm nút để sang nhánh
function Phone({ nodes, natural, onAt }) {
  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const [path, setPath] = useState([]);   // [{id, said}] said: chữ khách bấm / gửi trước bước đó
  const trail = [{ id: nodes[0]?.id, said: null }, ...path].filter((x) => byId.has(x.id));
  const last = byId.get(trail[trail.length - 1]?.id);
  const go = (id, said) => { setPath((p) => [...p, { id, said }]); onAt?.(id); };
  const flow = (list) => list.filter(filled).map((s) => (
    <React.Fragment key={s.k}>
      {s.delay > 0 && <div className="kb-wait"><span className="kb-dots"><i /><i /><i /></span>{waitText(s.delay, natural)}</div>}
      {s.type === 'image'
        ? <div className={`kb-pics n${Math.min(s.images.length, 3)}`}>{s.images.map((im) => (im.src ? <img key={im.k} src={im.src} alt="" /> : <span key={im.k} className="kb-pic-miss"><Icon name="image" size={16} /></span>))}</div>
        : <div className="kb-bub">{s.text}</div>}
    </React.Fragment>));
  const chips = last && (last.buttons.some((b) => b.q.trim() && b.to) || last.ask === 'phone') && (
    <div className="kb-chips">
      {last.ask === 'phone' && <button type="button" className="kb-chip" onClick={() => (last.after ? go(last.after, '0912 345 678') : setPath((p) => [...p, { id: '__end', said: '0912 345 678' }]))}>
        <Icon name="phone" size={12} /> Gửi số điện thoại</button>}
      {last.buttons.filter((b) => b.q.trim() && b.to).map((b) => <button type="button" key={b.k} className="kb-chip" onClick={() => go(b.to, b.q)}>{b.q}</button>)}
    </div>);
  const ended = path.length > 0 && path[path.length - 1].id === '__end';
  return (
    <div className="kb-phone">
      <div className="kb-phone-head"><span className="kb-ava">VG</span><span className="grow"><b>Gốm Vũ Gia</b><span className="small muted">Bấm nút để đi thử từng nhánh</span></span>
        {path.length > 0 && <Btn small kind="ghost" icon="refresh" onClick={() => { setPath([]); onAt?.(nodes[0]?.id); }}>Làm lại</Btn>}</div>
      <div className="kb-phone-body">
        {trail.map((t, i) => (
          <React.Fragment key={i}>
            {t.said && <div className="kb-bub in">{t.said}</div>}
            {flow(byId.get(t.id).steps)}
          </React.Fragment>))}
        {ended && <div className="kb-bub in">0912 345 678</div>}
        {!ended && chips}
        {last && !nodes[0].steps.some(filled) && <div className="small muted kb-empty">Soạn tin bên trái, tin sẽ hiện ở đây.</div>}
      </div>
      <div className="kb-phone-foot small muted">Bước này khách nhận đủ sau {waitText((last?.steps || []).filter(filled).reduce((n, s) => n + s.delay, 0), natural)}</div>
    </div>
  );
}

// Mẫu tin ngoài giờ: báo đã ngoài giờ, xin SĐT để gọi lại, cảm ơn
function awayFlow() {
  const thanks = newNode('Cảm ơn khách', 'Dạ em cảm ơn anh/chị ạ. Sáng mai nhân viên bên em sẽ gọi lại tư vấn cho anh/chị sớm nhất nhé!');
  return [{ ...newNode('Báo ngoài giờ'), id: 'start', ask: 'phone', after: thanks.id,
    steps: [say('Dạ Gốm Vũ Gia cảm ơn anh/chị đã nhắn tin ạ. Hiện bên em đã ngoài giờ làm việc, nhân viên sẽ trả lời anh/chị sớm nhất có thể. Anh/chị để lại số điện thoại để bên em gọi lại tư vấn nhé!', 0)] }, thanks];
}

function ScriptForm({ script, ads = [], onClose }) {
  const { rpc } = useApp();
  const { run, busy } = useAction();
  const adItems = useMemo(() => ads.map((a) => ({ ...a, id: a.ad_id, code: a.ad_id })), [ads]);
  const away = script.ad_id === 'away';
  const kw = String(script.ad_id || '').startsWith('kw:');
  const general = script.ad_id === 'page' || away || kw;
  const init = (s) => ({ id: s.id || null, ad_id: s.ad_id || '', name: s.name || (away ? 'Tin nhắn vắng mặt' : kw ? '' : general ? 'Tin trả lời tự động' : ''), active: s.active !== false, natural: s.natural !== false,
    hours: s.hours || '08:00-21:00', keywords: s.keywords || [],
    nodes: s.nodes ? s.nodes.map((n) => ({ ...n, steps: withKeys(n.steps), buttons: (n.buttons || []).map((b) => btn(b.q, b.to)) })) : away ? awayFlow() : kw ? kwNodes('')
      : [{ ...newNode('Bắt đầu'), id: 'start', steps: [say('Dạ Gốm Vũ Gia xin chào anh/chị ạ. Anh/chị đang quan tâm dòng sản phẩm nào để em tư vấn ạ?', 0)] }] });
  const [f, setF] = useState(() => (script.id ? null : init(script)));
  const [err, setErr] = useState(null);
  const [sel, setSel] = useState(null);
  useEffect(() => {
    if (!script.id) return;
    rpc('fb_script_get', { id: script.id }).then((s) => setF(init(s))).catch(setErr);
  }, [script.id]);   // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const [tried, setTried] = useState(false);
  const cur = f && (f.nodes.find((n) => n.id === sel) || f.nodes[0]);
  const idx = f ? f.nodes.indexOf(cur) : 0;
  const tree = useMemo(() => (f ? outline(f.nodes) : null), [f]);
  const todo = useMemo(() => (f ? problems(f.nodes, tree.loose) : []), [f, tree]);
  // Đường đi từ bước đầu tới bước đang soạn, và các lựa chọn đang dẫn tới bước này
  const path = []; for (let id = cur?.id, g = 0; id && g < MAX_NODES; g++) {
    const n = f.nodes.find((x) => x.id === id); const pr = tree.parent.get(id);
    path.unshift({ id, name: nodeName(n, f.nodes.indexOf(n)), q: pr?.q || null }); id = pr?.id;
  }
  const from = !f ? [] : f.nodes.flatMap((n, i) => [...n.buttons.filter((b) => b.to === cur.id).map((b) => ({ id: n.id, name: nodeName(n, i), q: b.q.trim() || 'nút chưa có chữ' })),
    ...(n.ask === 'phone' && n.after === cur.id ? [{ id: n.id, name: nodeName(n, i), q: 'Khách gửi SĐT' }] : [])]);
  const putNode = (n) => setF((x) => ({ ...x, nodes: x.nodes.map((y) => (y.id === n.id ? n : y)) }));
  // Tạo bước mới (từ nút / bước sau SĐT): thêm vào cuối, trả về để gắn vào nút; không chuyển sang bước mới để soạn tiếp các nút còn lại
  const addNode = (title = '') => { const n = newNode(title.trim().slice(0, 60)); setF((x) => ({ ...x, nodes: [...x.nodes, n] })); return n; };
  // Thêm nhiều lựa chọn: mỗi lựa chọn một bước mới, tất cả chung một bước mới, hoặc chung một bước có sẵn
  const addChoices = (id, qs, to) => setF((x) => {
    const room = MAX_NODES - x.nodes.length;
    const made = to === 'each' ? qs.slice(0, room).map((q) => newNode(q)) : to === 'one' && room > 0 ? [newNode(`Sau khi chọn ${qs.join(' / ')}`.slice(0, 60))] : [];
    const target = (i) => (to === 'each' ? made[i]?.id : to === 'one' ? made[0]?.id : to) || '';
    return { ...x, nodes: [...x.nodes.map((n) => (n.id === id ? { ...n, buttons: [...n.buttons, ...qs.map((q, i) => btn(q, target(i)))] } : n)), ...made] };
  });
  // Đổi chữ trên nút: bước tiếp theo đang mang đúng tên cũ của nút thì đổi tên theo
  const renameTo = (to, oldQ, q) => setF((x) => ({ ...x, nodes: x.nodes.map((n) => (n.id === to && n.title === oldQ.trim() ? { ...n, title: q.trim() } : n)) }));
  // Bỏ nút: bước tiếp theo còn trống và không còn gì dẫn tới thì bỏ luôn, khỏi để lại bước thừa
  const dropBtn = (id, k) => setF((x) => {
    const to = x.nodes.find((n) => n.id === id)?.buttons.find((b) => b.k === k)?.to;
    let nodes = x.nodes.map((n) => (n.id === id ? { ...n, buttons: n.buttons.filter((b) => b.k !== k) } : n));
    const t = nodes.find((n) => n.id === to);
    const used = nodes.some((n) => n.after === to || n.buttons.some((b) => b.to === to));
    if (t && t !== nodes[0] && !used && !t.steps.some(filled) && !t.buttons.length && !t.ask) nodes = nodes.filter((n) => n !== t);
    return { ...x, nodes };
  });
  const delNode = () => {
    if (!window.confirm(`Xóa bước “${nodeName(cur, idx)}”? Các nút đang dẫn tới bước này sẽ cần chọn lại bước tiếp theo.`)) return;
    setF((x) => ({ ...x, nodes: x.nodes.filter((n) => n.id !== cur.id).map((n) => ({ ...n, after: n.after === cur.id ? null : n.after,
      buttons: n.buttons.map((b) => (b.to === cur.id ? { ...b, to: '' } : b)) })) }));
    setSel(null);
  };
  const save = async () => {
    const bad = todo.find((t) => t.bad);
    if (bad) { setTried(true); setSel(bad.id); return; }
    if (kw && !f.keywords.length) { setErr('Thêm ít nhất một từ khóa'); return; }
    const ph = f.nodes.find((n) => n.steps.some((s) => s.type === 'text' && PLACEHOLDER_TEXT.test(s.text)));
    if (ph) { setErr('Thay phần trong ngoặc vuông [ ] bằng thông tin thật của cửa hàng trước khi lưu'); setSel(ph.id); return; }
    setErr(null);
    const nodes = f.nodes.map((n) => ({ id: n.id, title: n.title, ask: n.ask, after: n.after, steps: stepsOut(n.steps),
      buttons: n.buttons.filter((b) => b.q.trim() || b.to).map((b) => ({ q: b.q.trim(), to: b.to })) }));
    if (await run('fb_script_save', { id: f.id, ad_id: f.ad_id.trim(), name: f.name, active: f.active, natural: f.natural, nodes, ...(away ? { hours: f.hours } : {}), ...(kw ? { keywords: f.keywords } : {}) },
      kw ? 'Đã lưu mục từ khóa' : 'Đã lưu kịch bản')) onClose();
  };
  const del = async () => { if (window.confirm(`Xóa kịch bản “${f.name}”? Khách sẽ không còn nhận tin tự động theo kịch bản này.`) && await run('fb_script_delete', { id: f.id }, 'Đã xóa kịch bản')) onClose(); };
  const ad = f && ads.find((a) => a.ad_id === f.ad_id.trim());
  const pickAd = (id) => setF((x) => ({ ...x, ad_id: id, name: x.name || adName(ads.find((a) => a.ad_id === id) || { ad_id: id }).slice(0, 100) }));
  return (
    <Modal title={away ? 'Tin nhắn vắng mặt (ngoài giờ làm việc)' : kw ? (script.id ? 'Sửa mục từ khóa' : 'Thêm mục từ khóa') : general ? 'Tin trả lời tự động: khách nhắn vào Page lần đầu' : script.id ? 'Sửa kịch bản quảng cáo' : 'Thêm kịch bản quảng cáo'} size="xl" className="kb-modal" onClose={onClose}
      footer={f && <><Check checked={f.active} onChange={set('active')}>Đang bật</Check>{f.id && <Btn icon="trash" busy={busy} onClick={del}>Xóa kịch bản</Btn>}<span className="grow" />
        <Btn onClick={onClose}>Hủy</Btn><Btn kind="primary" busy={busy} onClick={save}>Lưu kịch bản</Btn></>}>
      <ErrorBox error={err} />
      {!f && !err && <div className="muted">Đang mở kịch bản…</div>}
      {f && <div className="stack">
        <div className="kb-top">
          {away ? <div className="small muted">Gửi khi khách nhắn <b>ngoài giờ làm việc</b> mà không kịch bản nào khác trả lời; mỗi khách tối đa 12 giờ một lần. Thử bằng “#thu ngoai gio”.</div>
            : kw ? <div className="small muted">Tin khách <b>chứa một trong các từ khóa</b> (không phân biệt dấu, hoa thường) thì sổ gửi các tin dưới đây, trước bot tư vấn. Tin có số điện thoại không tính; cùng khách tối đa 10 phút một lần. Thử bằng “#thu &lt;câu có từ khóa&gt;”.</div>
            : general ? <div className="small muted">Gửi cho khách <b>nhắn vào Page lần đầu</b> mà không qua quảng cáo, khi bot tư vấn AI không trả lời khách đó (bot tắt hoặc đang tạm dừng). Khách bấm quảng cáo thì nhận kịch bản của quảng cáo đó. Thử bằng “#thu chung”.</div> : <>
            {ads.length > 0 && <Picker items={adItems} value={ad ? ad.ad_id : null} placeholder="Chọn quảng cáo…" getLabel={adName}
              getSub={(a) => [AD_ST[a.status]?.[0], a.campaign_name, `ID ${a.ad_id}`, a.script && a.script.id !== f.id ? 'đã có kịch bản' : ''].filter(Boolean).join(' · ')} onChange={pickAd} />}
            {ad && <div className="kb-ad"><AdThumb url={ad.image_url} size={48} /><span><b className="mx-ell">{adName(ad)}</b>
              {ad.campaign_name && <span className="small muted mx-ell">{ad.campaign_name}</span>}<AdLinks ad={ad} /></span></div>}
          </>}
          <div className="kb-top-row">
            <Field label={kw ? 'Tên mục' : 'Tên kịch bản'} required><Input value={f.name} onChange={set('name')} maxLength={100} placeholder={kw ? 'Ví dụ: Giờ hoạt động' : 'Ví dụ: Tư vấn ban thờ men lam'} /></Field>
            {kw && <Field label="Từ khóa" required hint="Enter hoặc dấu phẩy để thêm, tối đa 30 từ khóa"><KeywordInput value={f.keywords} onChange={set('keywords')} /></Field>}
            {away && <Field label="Giờ làm việc (ngoài giờ này thì gửi)"><span className="kb-hours">
              <input type="time" className="inp" value={f.hours.slice(0, 5)} onChange={(e) => set('hours')(`${e.target.value}-${f.hours.slice(6)}`)} aria-label="Bắt đầu làm việc" />
              <span className="muted">đến</span>
              <input type="time" className="inp" value={f.hours.slice(6)} onChange={(e) => set('hours')(`${f.hours.slice(0, 5)}-${e.target.value}`)} aria-label="Hết giờ làm việc" /></span></Field>}
            {!general && <Field label="Mã quảng cáo (Ad ID)" required hint={ads.length ? 'Tự điền khi chọn quảng cáo ở trên' : 'Chép từ Trình quản lý quảng cáo → cột ID quảng cáo'}>
              <Input value={f.ad_id} onChange={set('ad_id')} inputMode="numeric" /></Field>}
            <Check checked={f.natural} onChange={set('natural')}><span title="Hiện “đang soạn tin…” khi chờ, thời gian chờ lệch ngẫu nhiên một chút">Gửi tự nhiên như người thật</span></Check>
          </div>
        </div>
        <div className="kb-flow-wrap">
          <div className="kb-flow-head"><b>Các bước hội thoại</b><span className="small muted grow">Thêm lựa chọn là sổ tự tạo bước tiếp theo · <b>Soạn</b> để viết tin cho bước đó · <b>Quay lại</b> để về bước trước</span>
            <span className="small muted">{f.nodes.length}/{MAX_NODES} bước</span></div>
          {!away && !kw && f.nodes.length === 1 && !f.nodes[0].buttons.length && <div className="kb-sample">
            <span className="grow small">Chưa biết bắt đầu thế nào? Dùng mẫu có sẵn: hỏi dòng men (Men lam, Men lam vẽ vàng, Men hoàng thổ) → hỏi cỡ ban thờ → xin SĐT gửi báo giá → cảm ơn. Sửa lại chữ và thêm ảnh cho từng bước.</span>
            <Btn small kind="primary" onClick={() => setF((x) => ({ ...x, nodes: sampleFlow(x.nodes[0].id) }))}>Dùng mẫu tư vấn ban thờ</Btn></div>}
          {todo.length > 0 && <div className={`kb-todo${tried && todo.some((t) => t.bad) ? ' bad' : ''}`}>
            <b className="small">{todo.some((t) => t.bad) ? 'Cần xử lý trước khi lưu' : 'Lưu ý'}</b>
            {todo.slice(0, 6).map((t, i) => <button type="button" key={i} className={`kb-todo-i small${t.bad ? ' bad' : ''}`} onClick={() => setSel(t.id)}>{t.text}</button>)}
            {todo.length > 6 && <span className="small muted">và {todo.length - 6} việc khác</span>}
          </div>}
          <div className="kb-flow">
            <FlowTree nodes={f.nodes} rows={tree.rows} loose={tree.loose} sel={cur.id} onSel={setSel} />
            <div className="kb-node-edit">
              <NodeEdit key={cur.id} nodes={f.nodes} node={cur} index={idx} path={path} from={from} onChange={putNode} onNew={addNode}
                onAddChoices={addChoices} onRename={renameTo} onDropBtn={dropBtn} onSel={setSel} onDelete={delNode} />
            </div>
            <div className="kb-side"><div className="field-label">Khách sẽ nhận</div><Phone nodes={f.nodes} natural={f.natural} onAt={setSel} /></div>
          </div>
        </div>
      </div>}
    </Modal>
  );
}
