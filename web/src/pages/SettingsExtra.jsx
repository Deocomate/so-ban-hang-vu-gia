import React, { useEffect, useState } from 'react';
import { useApp, useQ, useRpcData, useAction } from '../lib/store.jsx';
import { money, dmyhm } from '../lib/format.js';
import { CARRIERS } from '../lib/carriers.js';
import { BANKS, vietqrPayload, qrSvg, orderTransferContent } from '../lib/vietqr.js';
import { pushSupport, currentSub, enablePush, disablePush, isIOS, setVapidKey } from '../lib/push.js';
import { NOTIFY_KINDS } from '../components/Notify.jsx';
import { Btn, Field, Input, Select, Check, Note, Section, KV, Icon, Table, Pill, ErrorBox } from '../components/ui.jsx';

export function QrBox({ amount, content, size = 200, caption = true }) {
  const { settings } = useApp();
  const bank = settings.bank;
  const [svg, setSvg] = useState('');
  useEffect(() => {
    if (!bank) return;
    qrSvg(vietqrPayload({ bin: bank.bin, account_no: bank.account_no, amount, content }), size).then(setSvg).catch(() => setSvg(''));
  }, [bank?.bin, bank?.account_no, amount, content, size]);
  if (!bank) return null;
  return (
    <div className="qrbox">
      <div className="qr" style={{ width: size, height: size }} dangerouslySetInnerHTML={{ __html: svg }} aria-label="Mã QR chuyển khoản" role="img" />
      {caption && <div className="qr-cap">
        <b>{bank.bank_name || 'Ngân hàng'}</b> · {bank.account_no}<br />{bank.account_name}
        {amount > 0 && <><br />Số tiền: <b>{money(amount)} đ</b></>}{content && <><br />Nội dung: <b>{content}</b></>}
      </div>}
    </div>
  );
}

// part: 'account' — tài khoản nhận tiền (Sổ quỹ); 'payment' — xem thử QR và nhận tiền tự động (Tiện ích → Thanh toán)
export function BankSettings({ part = 'account' }) {
  const { settings, rpc, loadBooks, toast, book, refresh } = useApp();
  const funds = useQ('funds', [['active', 'eq', 'true']], 'sort', 50);
  const b0 = settings.bank || {};
  const [f, setF] = useState({ bin: b0.bin || '970436', account_no: b0.account_no || '', account_name: b0.account_name || '', fund_id: b0.fund_id || '' });
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));
  const save = async () => {
    setBusy(true);
    try { await rpc('save_bank_account', { bank: { ...f, bank_name: BANKS.find((x) => x.bin === f.bin)?.name } }); await loadBooks(); refresh(); toast('Đã lưu tài khoản nhận tiền'); }
    catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  return (
    <div className="stack-l" style={{ maxWidth: 860 }}>
      {part === 'account' && <Section title="Tài khoản nhận chuyển khoản">
        <div className="muted small">Dùng để in mã QR trên đơn và phiếu (khách quét là tự điền số tiền + nội dung), và để nhận giao dịch tự động từ SePay. Hai sổ có thể dùng chung 1 tài khoản — phần mềm phân biệt bằng mã sổ trong nội dung ({orderTransferContent(book, 'DH000012')}).</div>
        <div className="grid">
          <Field label="Ngân hàng"><Select value={f.bin} onChange={(v) => set('bin', v)} options={BANKS.map((x) => ({ value: x.bin, label: x.name }))} /></Field>
          <Field label="Số tài khoản"><Input value={f.account_no} onChange={(v) => set('account_no', v)} inputMode="numeric" /></Field>
          <Field label="Tên chủ tài khoản" wide hint="In hoa không dấu, đúng như ngân hàng hiển thị"><Input value={f.account_name} onChange={(v) => set('account_name', v.toUpperCase())} /></Field>
          <Field label="Ghi tiền về vào quỹ"><Select value={f.fund_id} onChange={(v) => set('fund_id', v)} placeholder="Tự chọn quỹ “Tài khoản ngân hàng”" options={(funds.data || []).map((x) => ({ value: x.id, label: x.name }))} /></Field>
        </div>
        <div><Btn kind="primary" busy={busy} onClick={save}>Lưu tài khoản</Btn></div>
      </Section>}
      {part === 'payment' && !settings.bank && <Note>Chưa có tài khoản nhận chuyển khoản. Thêm ở <b>Sổ quỹ → Tài khoản ngân hàng</b> để in mã QR.</Note>}
      {part === 'payment' && settings.bank && <Section title="Xem thử mã QR">
        <div className="row gap" style={{ alignItems: 'flex-start' }}>
          <QrBox amount={1250000} content={orderTransferContent(book, 'DH000012')} />
          <div className="muted small" style={{ maxWidth: 360 }}>Ví dụ QR cho đơn DH000012 còn phải trả 1.250.000 đ. Mỗi đơn và phiếu in có QR riêng với đúng số tiền còn phải trả. Hãy quét thử bằng app ngân hàng (không cần chuyển) để kiểm tra tên tài khoản hiện đúng.</div>
        </div>
      </Section>}
      {part === 'payment' && <Section title="Nhận tiền về tự động (SePay)">
        <div className="small">Đã kết nối thì mỗi khoản tiền vào tài khoản sẽ được: <b>tự ghi phiếu thu và gạch nợ đúng đơn</b> nếu nội dung có mã đơn; khoản không có mã đơn vào mục <b>Tiền về TK → Chờ xử lý</b>; kèm thông báo lên điện thoại.</div>
        <ol className="small steps-list">
          <li>Đăng ký SePay (sepay.vn), thêm tài khoản Vietcombank hộ kinh doanh (SePay hỗ trợ VCB doanh nghiệp/hộ kinh doanh từ 06/2026).</li>
          <li>SePay → Tích hợp WebHooks → thêm địa chỉ <code>{location.origin}/api/hooks/sepay</code>, kiểu xác thực <b>API Key</b>.</li>
          <li>Đặt đúng API Key đó vào biến <code>SEPAY_API_KEY</code> của máy chủ (Coolify → Environment Variables) — chi tiết trong HUONG-DAN.md mục 7.</li>
        </ol>
        {book.is_demo && <Note>Bản chạy thử: vào <b>Tiền về TK → Giả lập tiền về</b> để xem phần mềm tự gạch nợ.</Note>}
      </Section>}
    </div>
  );
}

export function NotifySettings() {
  const { rpc, book, toast, backend } = useApp();
  const [prefs, setPrefs] = useState(null); const [subs, setSubs] = useState(0);
  const [on, setOn] = useState(false); const [busy, setBusy] = useState(false);
  const [cfgReady, setCfgReady] = useState(false);
  useEffect(() => { backend.config().then((c) => { setVapidKey(c.vapid_public_key); setCfgReady(true); }); }, [backend]);
  const sup = cfgReady ? pushSupport() : { ok: false, reason: 'loading' };
  const load = async () => { const r = await rpc('my_notifications', { limit: 1 }); setPrefs(r.prefs || {}); setSubs(r.subs); setOn(!!(await currentSub())); };
  useEffect(() => { load().catch(() => {}); }, [book.id]);
  const msg = {
    loading: 'Đang kiểm tra…',
    no_key: 'Máy chủ chưa cấu hình khóa gửi thông báo (VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY). Xem HUONG-DAN.md mục 7.',
    ios_home: 'Trên iPhone/iPad: bấm nút Chia sẻ (ô vuông có mũi tên) → “Thêm vào MH chính”, rồi mở phần mềm từ biểu tượng mới trên màn hình chính và quay lại đây để bật. Cần iOS 16.4 trở lên.',
    browser: 'Trình duyệt này không hỗ trợ thông báo đẩy. Trên Android hãy dùng Chrome; trên iPhone dùng Safari và thêm vào màn hình chính.',
    denied: 'Bạn đã chặn thông báo cho trang này. Mở cài đặt trình duyệt → Quyền của trang → Thông báo → Cho phép, rồi tải lại trang.',
  };
  return (
    <div className="stack-l" style={{ maxWidth: 820 }}>
      <Section title="Thông báo trên điện thoại này">
        <div className="small">Thông báo hiện trên màn hình khóa như tin nhắn, kể cả khi không mở phần mềm. Mỗi điện thoại / máy tính bật riêng; có thể bật trên nhiều máy. Hiện bạn có <b>{subs}</b> thiết bị đang nhận.</div>
        {!sup.ok ? <Note tone={sup.reason === 'loading' ? 'info' : 'warn'}>{msg[sup.reason]}</Note> : (
          <div className="row gap">
            {on ? <><span className="good strong"><Icon name="check" /> Đang nhận thông báo trên máy này</span>
              <Btn busy={busy} onClick={async () => { setBusy(true); try { await disablePush(rpc); await load(); toast('Đã tắt trên máy này'); } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); } }}>Tắt</Btn></>
              : <Btn kind="primary" icon="bell" busy={busy} onClick={async () => { setBusy(true); try { await enablePush(rpc); await load(); toast('Đã bật thông báo trên máy này'); } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); } }}>Bật thông báo trên máy này</Btn>}
          </div>
        )}
        {isIOS() && sup.ok && <div className="muted small">iPhone: nếu không thấy thông báo, vào Cài đặt → Thông báo → (tên phần mềm) → Cho phép.</div>}
      </Section>
      <Section title="Nhận những loại tin nào (sổ này)">
        <div className="muted small">Áp dụng cho cả chuông trong phần mềm và thông báo điện thoại. Nhân viên chỉ nhận loại tin phù hợp quyền (vd. không có quyền xem giá vốn thì không nhận báo cáo ngày).</div>
        {prefs && NOTIFY_KINDS.map(([k, label, hint]) => (
          <Check key={k} checked={prefs[k] !== false} onChange={async (v) => { const np = { ...prefs, [k]: v }; setPrefs(np);
            try { await rpc('save_notify_prefs', { prefs: { [k]: v } }); } catch (e) { toast(e.message, 'err'); } }}>
            <b>{label}</b> <span className="muted small">— {hint}</span></Check>))}
      </Section>
      <Note>Thông báo đẩy gửi tới <b>thiết bị đã đăng nhập và bấm bật</b>, không gửi theo số điện thoại. Muốn nhận trên điện thoại nào, hãy đăng nhập phần mềm trên chính máy đó rồi bấm “Bật thông báo”.</Note>
    </div>
  );
}

// ---------- Kết nối đơn vị vận chuyển ----------
const LOG_RESULT = { da_cap_nhat: ['Đã cập nhật', 'good'], khong_doi: ['Trùng / không đổi', 'neutral'], khong_co_van_don: ['Mã không có trong sổ', 'warn'],
  chua_doc_duoc: ['Chưa đọc được', 'bad'], loi: ['Lỗi', 'bad'] };

export function CarrierSettings() {
  const { book, toast } = useApp();
  const [cr, setCr] = useState('BEST');
  const log = useRpcData('carrier_webhook_log', { carrier: cr });
  const hook = `${location.origin}/api/hooks/tracking?carrier=${cr}&secret=<TRACKING_WEBHOOK_SECRET>`;
  const copy = async () => { try { await navigator.clipboard.writeText(hook); toast('Đã chép địa chỉ'); } catch (e) { toast('Chọn và chép địa chỉ bằng tay', 'err'); } };
  return (
    <div className="stack-l" style={{ maxWidth: 920 }}>
      <Section title="Các đơn vị vận chuyển">
        <div className="small">Mỗi vận đơn ghi rõ hãng. Trạng thái, COD và thông báo dùng chung một cách cho mọi hãng; đối soát COD làm riêng từng hãng vì mỗi hãng chuyển tiền riêng.</div>
        <div className="seg">{CARRIERS.filter((c) => c.code !== 'KHAC').map((c) => <button key={c.code} className={cr === c.code ? 'on' : ''} onClick={() => setCr(c.code)}>{c.name}</button>)}</div>
      </Section>
      {cr === 'BEST' ? (
        <Section title="Nhận trạng thái tự động từ BEST Express">
          <div className="small">BEST có gửi trạng thái vận đơn về phần mềm của shop (cách các phần mềm bán hàng như Getfly đang dùng): shop đưa cho BEST một <b>địa chỉ nhận</b>, BEST cài đặt phía họ, sau đó mỗi lần vận đơn đổi trạng thái BEST tự gửi sang. BEST không công bố tài liệu công khai, nên cần làm việc với nhân viên phụ trách tài khoản BEST của anh.</div>
          <ol className="small steps-list">
            <li>Đặt khóa bí mật <code>TRACKING_WEBHOOK_SECRET</code> trong biến môi trường của máy chủ (HUONG-DAN.md mục 7) — đã đặt cho SPX thì dùng chung.</li>
            <li>Gửi cho nhân viên BEST địa chỉ dưới đây (thay phần &lt;…&gt; bằng khóa thật), đề nghị bật <b>webhook cập nhật trạng thái vận đơn</b> cho tài khoản shop.</li>
            <li>Đồng thời xin BEST <b>danh sách mã trạng thái</b> (ví dụ 666 = Giao hàng thành công) để phần mềm đọc chính xác tất cả trạng thái.</li>
            <li>Khi BEST bật xong, gửi thử 1 đơn. Nhật ký bên dưới sẽ hiện từng lần BEST gửi sang — dòng “Chưa đọc được” nghĩa là cần bổ sung cách đọc (gửi tôi ảnh/chép dòng đó).</li>
          </ol>
          <div className="row gap"><code style={{ padding: '8px 10px', flex: '1 1 320px' }}>{hook}</code><Btn icon="copy" onClick={copy}>Chép</Btn></div>
          <div className="muted small">Trong lúc chờ BEST: cập nhật trạng thái bằng tay ở từng vận đơn, hoặc tải danh sách đơn từ trang quản lý BEST ra Excel rồi dùng <b>Vận chuyển → Cập nhật từ file Excel</b>.</div>
        </Section>
      ) : (
        <Section title="Nhận trạng thái tự động từ Shopee Express">
          <div className="small">SPX cho kết nối bằng Secret Key (trang quản trị SPX → Quản lý tài khoản → Hồ sơ shop) nhưng không công bố tài liệu. Khi có tài liệu từ SPX, chỉ cần chuyển dữ liệu về địa chỉ dưới đây. Trước mắt: cập nhật tay hoặc nhập file Excel của SPX.</div>
          <div className="row gap"><code style={{ padding: '8px 10px', flex: '1 1 320px' }}>{hook}</code><Btn icon="copy" onClick={copy}>Chép</Btn></div>
        </Section>
      )}
      <Section title={`Nhật ký ${cr} gửi về (50 lần gần nhất)`}>
        {book.is_demo && <Note>Sổ dữ liệu mẫu: dùng nút giả lập ở từng vận đơn. Sổ thật: mỗi lần hãng gửi dữ liệu sẽ hiện ở đây.</Note>}
        <ErrorBox error={log.error} />
        <Table dense rows={log.data} empty="Chưa nhận được dữ liệu nào từ hãng" columns={[
          { key: 't', label: 'Lúc nhận', render: (x) => dmyhm(x.received_at) },
          { key: 'v', label: 'Vận đơn', render: (x) => <><b>{x.tracking_no || '—'}</b>{x.order_code && <div className="cell-sub">đơn {x.order_code}</div>}</> },
          { key: 'r', label: 'Hãng gửi', render: (x) => <span className="small">{x.raw_status || '—'}</span> },
          { key: 'm', label: 'Hiểu là', render: (x) => x.mapped_label || '—' },
          { key: 'k', label: 'Kết quả', render: (x) => { const [l, t] = LOG_RESULT[x.result] || [x.result, 'neutral']; return <><Pill tone={t}>{l}</Pill>{x.note && <div className="cell-sub">{x.note}</div>}</>; } },
        ]} />
      </Section>
    </div>
  );
}

// ---------- Facebook Messenger ----------
const MSG_KIND = { tin_khach: 'Khách gửi', tin_page: 'Page gửi', khac: 'Khác' };
const MSG_RESULT = { da_ghi: ['Đã ghi', 'neutral'], dang_tra_loi: ['Đang trả lời', 'info'], da_tra_loi: ['Đã trả lời', 'good'], loi: ['Lỗi', 'bad'], khong_ro_page: ['Page chưa nối', 'warn'] };

export function MessengerSettings() {
  const { toast, refresh } = useApp();
  const st = useRpcData('messenger_settings', {});
  const { run, busy } = useAction();
  const d = st.data;
  const [f, setF] = useState(null);
  useEffect(() => { if (d) setF({ page_id: d.page_id || '', test_keyword: d.test_keyword, page_token: '', app_secret: '', ads_token: '' }); }, [d?.updated_at, d?.has_ads_token]);
  // Meta chặn tên miền *.thceramics.admirable.site, nên tạm nhận webhook qua kiot.gomsuxaydung.vn (nginx chuyển về sổ này).
  // Có tên miền riêng được Meta chấp nhận thì đổi lại thành `${location.origin}/api/hooks/messenger`.
  const hook = 'https://kiot.gomsuxaydung.vn/hooks/vu-gia/messenger';
  const copy = async (t) => { try { await navigator.clipboard.writeText(t); toast('Đã chép'); } catch (e) { toast('Chọn và chép bằng tay', 'err'); } };
  if (!d || !f) return st.error ? <ErrorBox error={st.error} /> : <div className="muted">Đang tải…</div>;
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const save = (extra = {}) => run('messenger_save', { ...f, ...extra }, 'Đã lưu kết nối Messenger');
  const secretHint = (has) => (has ? 'Đã lưu. Để trống để giữ mã cũ, dán mã mới để thay.' : 'Chưa có.');
  return (
    <div className="stack-l" style={{ maxWidth: 920 }}>
      <Section title="Nối Page Facebook với sổ">
        <ol className="small steps-list">
          <li>Tạo ứng dụng ở developers.facebook.com (loại Business), thêm trường hợp sử dụng <b>Messenger</b> và kết nối Page.</li>
          <li>Ở phần Webhook của ứng dụng: dán <b>Địa chỉ nhận</b> và <b>Mã xác minh</b> dưới đây, rồi đăng ký các mục <code>messages</code>, <code>message_echoes</code>, <code>messaging_postbacks</code>, <code>messaging_referrals</code>.</li>
          <li>Tạo mã truy cập cho Page, chép <b>khóa bí mật ứng dụng</b> (Cài đặt ứng dụng → Thông tin cơ bản), dán cả hai vào các ô dưới đây rồi bấm Lưu.</li>
          <li>Bật chế độ thử, rồi nhắn vào Page một tin bắt đầu bằng từ khóa thử. Nhật ký bên dưới hiện tin nhận được và kết quả trả lời.</li>
        </ol>
        <Field label="Địa chỉ nhận (Callback URL)"><div className="row gap"><code style={{ padding: '8px 10px', flex: '1 1 320px' }}>{hook}</code><Btn icon="copy" onClick={() => copy(hook)}>Chép</Btn></div></Field>
        <Field label="Mã xác minh (Verify token)"><div className="row gap"><code style={{ padding: '8px 10px', flex: '1 1 320px' }}>{d.verify_token}</code><Btn icon="copy" onClick={() => copy(d.verify_token)}>Chép</Btn><Btn icon="refresh" busy={busy} onClick={() => save({ new_verify_token: true })}>Đổi mã</Btn></div></Field>
        <Field label="Page ID" hint="Dãy số của Page, xem ở Giới thiệu → Minh bạch về Trang hoặc trong ứng dụng Meta."><Input value={f.page_id} onChange={set('page_id')} inputMode="numeric" placeholder="Ví dụ 331384057623901" /></Field>
        <Field label="Mã truy cập Page (Page access token)" hint={secretHint(d.has_page_token)}><Input type="password" autoComplete="new-password" value={f.page_token} onChange={set('page_token')} /></Field>
        <Field label="Khóa bí mật ứng dụng (App secret)" hint={secretHint(d.has_app_secret)}><Input type="password" autoComplete="new-password" value={f.app_secret} onChange={set('app_secret')} /></Field>
        <div><Btn kind="primary" busy={busy} onClick={() => save()}>Lưu</Btn></div>
      </Section>
      <Section title="Kéo quảng cáo từ Facebook">
        <div className="small">Để tab <b>Khách hàng → Messenger → Kịch bản quảng cáo</b> hiện mọi quảng cáo của Page (tên, chiến dịch, nội dung, ảnh, trạng thái, chi tiêu, lượt nhắn), cần mã truy cập của <b>người quản lý tài khoản quảng cáo</b> đang chạy quảng cáo cho Page, có quyền <code>ads_read</code>. Không có mã này, sổ chỉ biết các quảng cáo khách đã bấm nhắn tin.</div>
        <ol className="small steps-list">
          <li>Người quản lý tài khoản quảng cáo cần có vai trò trong ứng dụng Meta: developers.facebook.com → ứng dụng → <b>Vai trò trong ứng dụng</b> → thêm người đó làm Quản trị viên hoặc Nhà phát triển, rồi người đó chấp nhận lời mời.</li>
          <li>Người đó mở <b>Graph API Explorer</b> (developers.facebook.com/tools/explorer), chọn ứng dụng của sổ, thêm quyền <code>ads_read</code>, bấm <b>Generate Access Token</b>, đồng ý rồi chép mã.</li>
          <li>Dán mã vào ô dưới rồi bấm Lưu. Sổ tự đổi sang mã dài hạn (60 ngày) và kéo quảng cáo ngay; mở tab Kịch bản quảng cáo sau hơn 3 giờ thì tự kéo lại. Mã hết hạn thì tạo mã mới và dán lại.</li>
        </ol>
        <Field label="Mã đọc quảng cáo (ads_read)" hint={secretHint(d.has_ads_token)}><Input type="password" autoComplete="new-password" value={f.ads_token} onChange={set('ads_token')} /></Field>
        {d.ads?.ready && <div className={`small${d.ads.status === 'loi' ? ' bad' : ''}`}>{d.ads.status === 'xong' ? `Đã kéo ${d.ads.count} quảng cáo lúc ${dmyhm(d.ads.at)}${d.ads.note ? ` · ${d.ads.note}` : ''}`
          : d.ads.status === 'loi' ? `Kéo quảng cáo không được: ${d.ads.note || 'lỗi'}` : 'Đang kéo quảng cáo…'}</div>}
        <div className="row gap"><Btn kind="primary" busy={busy} onClick={() => save()}>Lưu</Btn>
          {d.has_ads_token && <Btn busy={busy} onClick={() => window.confirm('Bỏ mã đọc quảng cáo? Quảng cáo đã kéo vẫn giữ, chỉ thôi cập nhật.') && save({ clear_ads_token: true })}>Bỏ mã</Btn>}</div>
      </Section>
      <Section title="Chế độ trả lời">
        <div className="seg">
          <button className={d.mode === 'tat' ? 'on' : ''} disabled={busy} onClick={() => save({ mode: 'tat' })}>Tắt</button>
          <button className={d.mode === 'thu' ? 'on' : ''} disabled={busy} onClick={() => save({ mode: 'thu' })}>Thử</button>
          <button className={d.mode === 'bat' ? 'on' : ''} disabled={busy} onClick={() => save({ mode: 'bat' })}>Bật</button>
        </div>
        <div className="small">{d.mode === 'bat'
          ? <>Khách bấm “Gửi tin nhắn” trên quảng cáo có kịch bản sẽ tự nhận lời chào, ảnh và thông tin hàng (sửa ở <b>Khách hàng → Kịch bản quảng cáo</b>). Tin khác để nhân viên trả lời trong hộp thư Meta. Khi ứng dụng Meta chưa được duyệt quyền <code>pages_messaging</code>, Meta chỉ cho gửi tới người có vai trò trong ứng dụng.</>
          : d.mode === 'thu'
          ? <>Chỉ trả lời tin bắt đầu bằng <b>{d.test_keyword}</b> (không phân biệt hoa thường). Gõ <b>{d.test_keyword} &lt;mã quảng cáo&gt;</b> để thử kịch bản của quảng cáo đó. Tin của khách thật chỉ được ghi lại, không ai bị làm phiền.</>
          : 'Không trả lời tin nào, chỉ ghi nhật ký.'}</div>
        <Field label="Từ khóa thử"><Input value={f.test_keyword} onChange={set('test_keyword')} style={{ maxWidth: 200 }} /></Field>
      </Section>
      <Section title="Nhật ký tin nhắn (50 tin gần nhất)" actions={<Btn small icon="refresh" onClick={refresh}>Tải lại</Btn>}>
        <Table dense rows={d.events} empty="Chưa nhận được tin nào từ Page" columns={[
          { key: 't', label: 'Lúc nhận', render: (x) => dmyhm(x.received_at) },
          { key: 'k', label: 'Loại', render: (x) => <>{MSG_KIND[x.kind] || x.kind}{x.sender_id && <div className="cell-sub">{x.sender_id}</div>}</> },
          { key: 'x', label: 'Nội dung', render: (x) => <span className="small">{x.text || '—'}</span> },
          { key: 'r', label: 'Kết quả', render: (x) => { const [l, t] = MSG_RESULT[x.result] || [x.result, 'neutral']; return <><Pill tone={t}>{l}</Pill>{x.note && <div className="cell-sub">{x.note}</div>}</>; } },
        ]} />
      </Section>
    </div>
  );
}
