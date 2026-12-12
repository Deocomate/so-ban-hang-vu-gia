// Thiết lập → Messenger → Bot tư vấn AI: khóa OpenRouter, model Jev (ra quyết định) và Agent (trả lời tự nhiên), ngân sách, kiến thức cửa hàng (RAG),
// câu soạn sẵn của luồng, dòng men theo quảng cáo, kiểm tra Mẫu ban thờ, chi phí đã dùng.
import React, { useEffect, useMemo, useState } from 'react';
import { useApp, useRpcData, useAction } from '../lib/store.jsx';
import { dmyhm } from '../lib/format.js';
import { Btn, Field, Input, TextArea, Select, Section, Table, Pill, Note, ErrorBox } from '../components/ui.jsx';

const usd = (n) => `$${(Number(n) || 0).toFixed((Number(n) || 0) < 1 ? 4 : 2)}`;
const STAGE = { size: 'Hỏi kích thước', glaze: 'Hỏi dòng men', phone: 'Đã gửi mẫu, chờ SĐT', done: 'Đã có SĐT' };
const TEXT_LABELS = {
  greet: 'Lời chào (tin đầu tiên)', ask_size: 'Hỏi kích thước ban thờ', other_size: 'Khách bấm "Cỡ khác"', ask_glaze: 'Hỏi dòng men',
  intro: 'Giới thiệu mẫu ({ten_mau}, {kich_thuoc}, {dong_men})', near: 'Không có mẫu đúng cỡ, gửi mẫu gần nhất ({kich_thuoc_khach})',
  ask_fit: 'Hỏi khách mẫu vừa gửi đã ưng chưa', ask_phone: 'Xin số điện thoại (khi khách ưng mẫu)', thanks: 'Cảm ơn khi khách gửi SĐT ({sdt})', no_match: 'Chưa có mẫu phù hợp ({kich_thuoc}, {dong_men})',
  no_more: 'Khách muốn mẫu ít đồ hơn khi đã hết mẫu', handoff: 'Chuyển nhân viên', price: 'Khách hỏi giá (trước câu hỏi tiếp theo)',
  craft_lam_vang: 'Tay nghề men lam vẽ vàng (gửi sau ảnh chi tiết mẫu đầu)', craft_lam: 'Tay nghề men lam', craft_hoang_tho: 'Tay nghề men hoàng thổ',
  craft_hoang_tho_vang: 'Tay nghề men hoàng thổ vẽ vàng', craft_ran: 'Tay nghề men rạn', craft_ran_vang: 'Tay nghề men rạn vẽ vàng',
};
const PERIODS = [['convo', 'Mỗi cuộc trò chuyện'], ['day', 'Mỗi ngày'], ['week', 'Mỗi tuần'], ['month', 'Mỗi tháng']];

// Danh sách model của OpenRouter (công khai, không cần khóa): tên + giá USD cho 1 triệu token vào / ra
function useModels() {
  const [list, setList] = useState(null);
  useEffect(() => {
    let alive = true;
    fetch('https://openrouter.ai/api/v1/models').then((r) => r.json()).then((b) => {
      if (!alive) return;
      setList((b.data || []).filter((m) => !m.id.endsWith(':batch') && m.architecture?.output_modalities?.includes?.('text') !== false)
        .map((m) => ({ id: m.id, name: m.name, pin: Number(m.pricing?.prompt) * 1e6, pout: Number(m.pricing?.completion) * 1e6 }))
        .filter((m) => Number.isFinite(m.pin) && m.pin >= 0).sort((a, b) => a.pin + a.pout - b.pin - b.pout));
    }).catch(() => alive && setList([]));
    return () => { alive = false; };
  }, []);
  return list;
}
const priceText = (m) => (m ? `$${m.pin.toFixed(3)} vào · $${m.pout.toFixed(3)} ra / 1 triệu token` : '');

function ModelPick({ label, hint, value, onChange, models }) {
  const cur = models?.find((m) => m.id === value);
  if (!models?.length) return <Field label={label} hint={models ? 'Không tải được danh sách model, gõ mã model của OpenRouter.' : 'Đang tải danh sách model…'}><Input value={value} onChange={onChange} placeholder="ví dụ qwen/qwen4-35b-a3b" /></Field>;
  const opts = [...(value && !cur ? [{ value, label: `${value} (không có trong danh sách)` }] : []), ...models.map((m) => ({ value: m.id, label: `${m.id} · $${m.pin.toFixed(3)} / $${m.pout.toFixed(3)}` }))];
  return <Field label={label} hint={<>{hint}{cur && <> · <b>{priceText(cur)}</b></>}</>}><Select value={value} onChange={onChange} options={opts} placeholder="Chọn model" /></Field>;
}

export function AiConsultSettings() {
  const { refresh } = useApp();
  const st = useRpcData('ai_settings', {});
  const { run, busy } = useAction();
  const models = useModels();
  const d = st.data;
  const [f, setF] = useState(null);
  const [key, setKey] = useState('');
  const [showTexts, setShowTexts] = useState(false);
  useEffect(() => { if (d) { setF(structuredClone(d.settings)); setKey(''); } }, [d]);
  const glazeOpts = useMemo(() => (d?.glazes || []).map(([k, l]) => ({ value: k, label: l })), [d?.glazes]);
  const glazeName = (k) => d?.glazes.find((g) => g[0] === k)?.[1] || '';
  if (!d || !f) return st.error ? <ErrorBox error={st.error} /> : <div className="muted">Đang tải…</div>;
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const setIn = (grp, k) => (v) => setF((x) => ({ ...x, [grp]: { ...x[grp], [k]: v } }));
  const numSet = (k) => (v) => set(k)(v === '' ? '' : Number(v));
  const save = (extra = {}) => run('ai_save', { settings: { ...f, ...extra.settings }, api_key: key, ...extra.top }, 'Đã lưu cài đặt bot tư vấn');
  const saveBtn = <div><Btn kind="primary" busy={busy} onClick={() => save()}>Lưu cài đặt bot</Btn></div>;
  const jev = models?.find((m) => m.id === f.models.jev); const agent = models?.find((m) => m.id === f.models.agent);
  // Một lượt Jev ~700 token vào / 60 ra, một lượt Agent ~1.800 vào / 150 ra
  const perTurn = jev && agent ? (700 * jev.pin + 60 * jev.pout + 1800 * agent.pin + 150 * agent.pout) / 1e6 : null;
  const tplIssues = d.templates.filter((t) => !t.size || !t.glaze || !t.image);
  const kw = d.page.test_keyword;

  return (
    <div className="stack-l" style={{ maxWidth: 980 }}>
      <Section title="Bot tư vấn ban thờ">
        <ol className="small steps-list">
          <li>Khách nhắn Page: bot chào, hỏi <b>kích thước ban thờ</b> (nút các cỡ đang có trong Mẫu ban thờ).</li>
          <li><b>Dòng men</b> lấy từ quảng cáo khách bấm (đoán theo tên / nội dung quảng cáo, hoặc chọn ở bảng dưới); không biết thì hỏi bằng nút.</li>
          <li>Đủ kích thước + dòng men: bot chọn mẫu gần nhất trong <b>Báo giá đồ thờ → Mẫu</b>, gửi danh sách vật phẩm, ảnh toàn ban và ảnh từng vật phẩm.</li>
          <li>Xin số điện thoại để gửi báo giá qua Zalo. Khách gửi SĐT: ghi vào khách, chuyển “Tiềm năng”, báo chuông cho nhân viên.</li>
        </ol>
        <div className="small muted">Bấm nút và câu ngắn rõ ràng (“1m53 lam vẽ vàng”, số điện thoại) xử lý bằng luật, không tốn token. Chỉ khi khách gõ tự do mới gọi <b>Jev</b>;
          Jev thấy khách hỏi điều cần trả lời bằng lời thì mới gọi <b>Agent</b>; khách muốn đặt cọc, khiếu nại, đòi gặp người thì chuyển nhân viên.</div>
        <div className="seg">
          {[['tat', 'Tắt'], ['thu', 'Thử'], ['bat', 'Bật']].map(([k, l]) => <button key={k} className={d.settings.mode === k ? 'on' : ''} disabled={busy} onClick={() => save({ settings: { mode: k } })}>{l}</button>)}
        </div>
        <div className="small">{d.settings.mode === 'bat' ? 'Bot tư vấn mọi khách nhắn vào Page (cả ngoài giờ làm việc).'
          : d.settings.mode === 'thu' ? <>Chỉ người gõ <b>{kw} ai</b> vào Page mới được bot tư vấn. Khách thật không bị làm phiền.</>
          : 'Bot không nhắn khách nào.'} Gõ <b>{kw} ai</b> bất cứ lúc nào để thử lại từ đầu.
          {d.page.mode !== 'bat' && d.settings.mode === 'bat' && <span className="bad"> Chế độ trả lời của Messenger đang “{d.page.mode === 'thu' ? 'Thử' : 'Tắt'}”: bật ở mục Kết nối để bot nhắn khách thật.</span>}</div>
        <Field label="Khi quảng cáo / tin nhắn đầu có kịch bản đang bật">
          <Select value={f.priority} onChange={set('priority')} options={[{ value: 'script', label: 'Chạy kịch bản trước, khách gõ tự do thì bot tiếp' }, { value: 'bot', label: 'Bot tư vấn ngay, bỏ qua kịch bản' }]} />
        </Field>
        {saveBtn}
      </Section>

      <Section title="OpenRouter và model">
        <div className="small">Tạo khóa ở openrouter.ai → Keys, nạp tiền vào tài khoản OpenRouter. Khóa chỉ lưu trên máy chủ, không hiện lại.</div>
        <Field label="Khóa OpenRouter (API key)" hint={d.settings.has_key ? `Đã lưu (…${d.settings.key_tail}). Để trống để giữ khóa cũ, dán khóa mới để thay.` : 'Chưa có.'}>
          <Input type="password" autoComplete="new-password" value={key} onChange={setKey} placeholder="sk-or-v1-…" />
        </Field>
        <div className="ai-grid">
          <ModelPick label="Model Jev (ra quyết định)" hint="Nên chọn model rẻ, nhanh: chỉ đọc tin và trả JSON ngắn" value={f.models.jev} onChange={setIn('models', 'jev')} models={models} />
          <ModelPick label="Model Agent (trả lời như người thật)" hint="Nên chọn model viết tiếng Việt tự nhiên" value={f.models.agent} onChange={setIn('models', 'agent')} models={models} />
        </div>
        {perTurn != null && <div className="small muted">Ước tính một lượt khách gõ tự do cần cả Jev và Agent: khoảng <b>{usd(perTurn)}</b>. Lượt bấm nút: $0.</div>}
        <div className="row gap"><Btn kind="primary" busy={busy} onClick={() => save()}>Lưu cài đặt bot</Btn>
          {d.settings.has_key && <Btn busy={busy} onClick={() => window.confirm('Xóa khóa OpenRouter? Bot sẽ tắt.') && save({ settings: { mode: 'tat' }, top: { clear_key: true } })}>Xóa khóa</Btn>}</div>
      </Section>

      <Section title="Ngân sách (USD)">
        <div className="small">Chi phí lấy đúng số OpenRouter báo về cho từng lần gọi. Vượt mức nào thì bot thôi gọi model, chỉ hỏi bằng nút; câu bot không tự trả lời được thì báo nhân viên. Để 0 = không giới hạn.</div>
        <div className="ai-grid">
          {PERIODS.map(([k, l]) => {
            const lim = Number(f.budget[k]) || 0; const used = k === 'convo' ? null : d.spend[k];
            return <Field key={k} label={l} hint={used != null ? <>Đã dùng <b>{usd(used)}</b>{lim > 0 ? ` (${Math.min(100, Math.round(used / lim * 100))}%)` : ''}</> : 'Tính trên từng khách'}>
              <Input type="number" min="0" step="0.01" value={f.budget[k]} onChange={(v) => setIn('budget', k)(v === '' ? '' : Number(v))} /></Field>;
          })}
        </div>
        {saveBtn}
      </Section>

      <Section title="Cách bot làm việc">
        <div className="ai-grid">
          <Field label="Ảnh vật phẩm tối đa mỗi mẫu" hint="Gom trong một tin dạng lưới (tối đa 30), ảnh toàn ban gửi riêng"><Input type="number" min="0" max="30" value={f.max_photos} onChange={numSet('max_photos')} /></Field>
          <Field label="Sai lệch kích thước (cm)" hint="Ban khách lệch mẫu trong khoảng này vẫn coi là vừa"><Input type="number" min="0" max="100" value={f.size_tolerance} onChange={numSet('size_tolerance')} /></Field>
          <Field label="Gom tin (giây)" hint="Chờ khách gõ xong nhiều tin liên tiếp rồi mới trả lời một lần"><Input type="number" min="0" max="20" value={f.gather_sec} onChange={numSet('gather_sec')} /></Field>
          <Field label="Nhân viên trả lời thì bot dừng (giờ)" hint="Nhân viên nhắn tay trong hộp thư Meta"><Input type="number" min="0" max="168" value={f.pause_hours} onChange={numSet('pause_hours')} /></Field>
          <Field label="Số tin hội thoại gửi Agent" hint="Ít tin = ít token"><Input type="number" min="2" max="30" value={f.history} onChange={numSet('history')} /></Field>
        </div>
        {saveBtn}
      </Section>

      <Section title="Kiến thức cửa hàng (RAG)">
        <div className="small">Mỗi đoạn cách nhau một dòng trống. Khi khách hỏi, bot chỉ lấy vài đoạn liên quan nhất (cùng thông tin Mẫu ban thờ và dòng sản phẩm) gửi cho Agent, nên viết đủ mà không tốn token.
          <b> Đoạn đầu tiên luôn được gửi kèm</b>: ghi tên, địa chỉ, giờ mở cửa. Nên có: giao hàng, lắp đặt, bảo hành, đổi trả, chất liệu men, cách chọn cỡ theo ban thờ.</div>
        <TextArea rows={10} value={f.knowledge} onChange={set('knowledge')} placeholder={'Gốm Vũ Gia: đồ thờ gốm sứ ... Địa chỉ ... Mở cửa 8h–21h.\n\nGiao hàng toàn quốc ...\n\nBảo hành ...'} />
        <Field label="Giọng tư vấn của Agent" hint="Để trống dùng giọng mặc định">
          <TextArea rows={3} value={f.persona} onChange={set('persona')} placeholder={d.defaults.persona} />
        </Field>
        {saveBtn}
      </Section>

      <Section title="Câu soạn sẵn của luồng" actions={<Btn small onClick={() => setShowTexts((x) => !x)}>{showTexts ? 'Thu gọn' : 'Sửa câu'}</Btn>}>
        <div className="small">Các câu bot gửi ở từng bước (không tốn token). Chữ trong ngoặc nhọn được thay bằng thông tin thật.</div>
        {showTexts && <>
          {Object.entries(TEXT_LABELS).map(([k, l]) => <Field key={k} label={l}><TextArea rows={2} value={f.texts[k] === d.defaults.texts[k] ? '' : f.texts[k]} placeholder={d.defaults.texts[k]}
            onChange={(v) => setIn('texts', k)(v || d.defaults.texts[k])} /></Field>)}
          {saveBtn}
        </>}
      </Section>

      <Section title="Dòng men theo quảng cáo">
        <div className="small">Khách bấm quảng cáo nhắn tin: bot dùng dòng men của quảng cáo, không hỏi lại. Sổ tự đoán theo tên / nội dung quảng cáo; chọn tay để sửa.</div>
        <Table dense rows={d.ads} rowKey="ad_id" empty="Chưa có quảng cáo nào (kéo quảng cáo ở mục Kết nối)" columns={[
          { key: 'n', label: 'Quảng cáo', render: (a) => <>{a.name}<div className="cell-sub">{a.ad_id}{a.status ? ` · ${a.status}` : ''}</div></> },
          { key: 'a', label: 'Tự đoán', render: (a) => (a.auto ? glazeName(a.auto) : <span className="muted">—</span>) },
          { key: 's', label: 'Dòng men bot dùng', render: (a) => <Select value={f.ad_glaze[a.ad_id] || ''} placeholder={a.auto ? `Theo tự đoán (${glazeName(a.auto)})` : 'Hỏi khách'} options={glazeOpts}
            onChange={(v) => setF((x) => { const m = { ...x.ad_glaze }; if (v) m[a.ad_id] = v; else delete m[a.ad_id]; return { ...x, ad_glaze: m }; })} /> },
        ]} />
        {saveBtn}
      </Section>

      <Section title={`Mẫu ban thờ bot dùng (${d.templates.length})`}>
        {!d.templates.length ? <Note tone="warn">Chưa có mẫu nào. Vào <b>Báo giá đồ thờ → Tạo bộ ban thờ</b>, chọn vật phẩm, ghi kích thước ban thờ, loại ban thờ, tải ảnh rồi <b>Lưu mẫu</b>.</Note>
          : tplIssues.length ? <Note tone="warn">{tplIssues.length} mẫu thiếu thông tin: mẫu không có kích thước hoặc loại ban thờ thì bot không chọn đúng; không có ảnh toàn ban thì chỉ gửi ảnh vật phẩm.</Note>
          : <div className="small good">Mọi mẫu đã có kích thước, loại ban thờ và ảnh toàn ban.</div>}
        <Table dense rows={d.templates} empty="—" columns={[
          { key: 'n', label: 'Mẫu', render: (t) => t.name },
          { key: 's', label: 'Kích thước', render: (t) => (t.size ? t.size_text || `${t.size} cm` : <Pill tone="bad">Thiếu</Pill>) },
          { key: 'g', label: 'Loại ban thờ', render: (t) => (t.glaze ? glazeName(t.glaze) : <Pill tone="bad">Thiếu</Pill>) },
          { key: 'i', label: 'Ảnh toàn ban', render: (t) => (t.image ? 'Có' : <Pill tone="warn">Chưa có</Pill>) },
          { key: 'c', label: 'Vật phẩm', align: 'right', render: (t) => t.items },
        ]} />
      </Section>

      <Section title="Chi phí và hoạt động" actions={<Btn small icon="refresh" onClick={refresh}>Tải lại</Btn>}>
        <div className="small">Hôm nay <b>{usd(d.spend.day)}</b> · tuần này <b>{usd(d.spend.week)}</b> · tháng này <b>{usd(d.spend.month)}</b> · từ trước tới nay <b>{usd(d.spend.total)}</b> ({d.spend.calls} lần gọi)</div>
        {d.by_model.length > 0 && <Table dense rows={d.by_model} rowKey="model" columns={[
          { key: 'r', label: 'Tháng này', render: (x) => <>{x.role === 'jev' ? 'Jev' : 'Agent'}<div className="cell-sub">{x.model}</div></> },
          { key: 'n', label: 'Lần gọi', align: 'right', render: (x) => x.n },
          { key: 't', label: 'Token vào / ra', align: 'right', render: (x) => `${x.tin.toLocaleString('vi-VN')} / ${x.tout.toLocaleString('vi-VN')}` },
          { key: 'c', label: 'Chi phí', align: 'right', render: (x) => usd(x.cost) },
        ]} />}
        <h4 className="small" style={{ margin: '8px 0 0' }}>Cuộc tư vấn gần đây</h4>
        <Table dense rows={d.convos} rowKey="lead_id" empty="Chưa có cuộc tư vấn nào" columns={[
          { key: 'n', label: 'Khách', render: (c) => <>{c.name || 'Khách Messenger'}{c.tester ? <> <Pill>thử</Pill></> : null}<div className="cell-sub">{dmyhm(c.updated_at)}</div></> },
          { key: 's', label: 'Bước', render: (c) => <>{STAGE[c.stage] || c.stage}<div className="cell-sub">{[c.size_cm && `ban ${c.size_cm} cm`, glazeName(c.glaze), c.phone].filter(Boolean).join(' · ')}</div></> },
          { key: 'p', label: 'Bot', render: (c) => (c.handoff_at && c.paused_until > new Date().toISOString() ? <Pill tone="warn" title={c.handoff_note || ''}>Chuyển nhân viên</Pill>
            : c.paused_until > new Date().toISOString() ? <Pill>Tạm dừng</Pill> : <Pill tone="good">Đang tư vấn</Pill>) },
          { key: 'c', label: 'Chi phí', align: 'right', render: (c) => usd(c.cost) },
        ]} />
        <h4 className="small" style={{ margin: '8px 0 0' }}>40 lần gọi model gần nhất</h4>
        <Table dense rows={d.calls} empty="Chưa gọi model lần nào" columns={[
          { key: 't', label: 'Lúc', render: (x) => <>{dmyhm(x.created_at)}<div className="cell-sub">{x.lead_name || x.psid || ''}</div></> },
          { key: 'r', label: 'Vai trò', render: (x) => <>{x.role === 'jev' ? 'Jev' : 'Agent'}<div className="cell-sub">{x.model}</div></> },
          { key: 'k', label: 'Token', align: 'right', render: (x) => `${x.tokens_in} / ${x.tokens_out}` },
          { key: 'c', label: 'Chi phí', align: 'right', render: (x) => usd(x.cost) },
          { key: 'o', label: 'Kết quả', render: (x) => (x.ok ? <Pill tone="good">{x.ms ? `${(x.ms / 1000).toFixed(1)} giây` : 'Được'}</Pill> : <><Pill tone="bad">Lỗi</Pill><div className="cell-sub">{x.note}</div></>) },
        ]} />
      </Section>
    </div>
  );
}
