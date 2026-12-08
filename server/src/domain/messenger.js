// Facebook Messenger của sổ:
//  - Kết nối: chủ sổ nối Page (Page ID, mã truy cập Page, khóa bí mật ứng dụng Meta). Mã truy cập, khóa bí mật chỉ ghi, không trả về trình duyệt.
//  - Webhook (/api/hooks/messenger): mọi người nhắn vào Page thành "khách Messenger" (fb_leads): đến từ quảng cáo nào, tin cuối, SĐT trong tin,
//    trạng thái tư vấn. Nhân viên trả lời trong hộp thư Meta → tự chuyển "đã tư vấn"; tin do sổ gửi mang metadata riêng nên không tính.
//  - Kịch bản quảng cáo (fb_ad_scripts): khách bấm "Gửi tin nhắn" trên quảng cáo ad_id → sổ gửi lời chào, ảnh + thông tin hàng lấy từ Hàng hóa,
//    lời kết kèm câu hỏi gợi ý; khách bấm câu hỏi → gửi câu trả lời. Việc gửi đi qua hàng đợi fb_outbox (services/messenger.js gửi).
//  - Chế độ của Page: tắt (chỉ ghi nhận) · thử (chỉ trả lời tin bắt đầu bằng từ khóa thử; "<từ khóa> <mã quảng cáo>" chạy thử kịch bản) · bật.
import crypto from 'node:crypto';
import { fail, one, all, run, insert, update, uuid, nowIso } from '../lib/context.js';
import { requirePerm, can } from './access.js';
import { save_party } from './catalog.js';

export const BOT_META = 'so-ban-hang';
const KEEP_EVENTS = 20000;
const MODES = ['tat', 'thu', 'bat'];
export const LEAD_STATUSES = ['moi', 'da_tu_van', 'tiem_nang', 'chot_don', 'khong_phu_hop'];
const SCRIPT_REPEAT_MS = 24 * 3600e3;   // cùng một quảng cáo: gửi lại kịch bản cho một khách tối đa mỗi ngày một lần
const MAX_PRODUCTS = 5; const MAX_REPLIES = 10; const QR_TITLE = 20; const TEXT_MAX = 2000;

const newVerifyToken = () => crypto.randomBytes(24).toString('base64url');
const clip = (s, n) => (s == null ? null : String(s).slice(0, n));
const str = (v) => String(v ?? '').trim();
const json = (s, d) => { try { return JSON.parse(s); } catch { return d; } };
const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();

function pageRow(book) {
  const r = one(`select * from messenger_pages where book_id = ?`, book);
  if (r) return r;
  run(`insert into messenger_pages (book_id, verify_token, updated_at) values (?, ?, ?)`, book, newVerifyToken(), nowIso());
  return one(`select * from messenger_pages where book_id = ?`, book);
}

// ---------- Kết nối (chủ sổ) ----------
export function messenger_settings(p) {
  const b = p.book_id;
  requirePerm(b, 'owner');
  const r = pageRow(b);
  const events = all(`select id, received_at, kind, sender_id, text, result, note from messenger_events where book_id = ? order by id desc limit 50`, b);
  return { page_id: r.page_id, verify_token: r.verify_token, mode: r.mode, test_keyword: r.test_keyword,
    has_page_token: !!r.page_token, has_app_secret: !!r.app_secret, updated_at: r.updated_at, events };
}

// Ô mã truy cập / khóa bí mật để trống = giữ giá trị đã lưu
export function messenger_save(p) {
  const b = p.book_id;
  requirePerm(b, 'owner');
  const r = pageRow(b);
  const pageId = p.page_id === undefined ? r.page_id : str(p.page_id) || null;
  if (pageId && !/^\d{5,25}$/.test(pageId)) fail('Page ID chỉ gồm chữ số');
  if (pageId && one(`select 1 from messenger_pages where page_id = ? and book_id <> ?`, pageId, b)) fail('Page này đã nối với một sổ khác');
  const mode = p.mode ?? r.mode;
  if (!MODES.includes(mode)) fail('Chế độ không hợp lệ');
  const keyword = p.test_keyword === undefined ? r.test_keyword : str(p.test_keyword);
  if (!keyword || keyword.length > 30) fail('Từ khóa thử cần 1–30 ký tự');
  const pageToken = str(p.page_token) || r.page_token;
  const appSecret = str(p.app_secret) || r.app_secret;
  // Mã truy cập Page của Meta dài (bắt đầu "EAA"); khóa bí mật ứng dụng là 32 ký tự 0-9a-f — hay bị dán nhầm ô
  const newToken = str(p.page_token);
  if (newToken && (newToken === appSecret || /^[0-9a-f]{32}$/i.test(newToken))) fail('Ô "Mã truy cập Page" đang là khóa bí mật ứng dụng. Dán mã truy cập của Page (chuỗi dài bắt đầu bằng EAA)');
  if (mode !== 'tat' && (!pageId || !pageToken || !appSecret)) fail('Cần đủ Page ID, mã truy cập Page và khóa bí mật ứng dụng trước khi bật trả lời');
  run(`update messenger_pages set page_id = ?, page_token = ?, app_secret = ?, mode = ?, test_keyword = ?, verify_token = ?, updated_at = ? where book_id = ?`,
    pageId, pageToken, appSecret, mode, keyword, p.new_verify_token ? newVerifyToken() : r.verify_token, nowIso(), b);
  return messenger_settings(p);
}

// ---------- Webhook (máy chủ gọi, không có người dùng) ----------
export const messengerVerify = (token) => !!one(`select 1 from messenger_pages where verify_token = ?`, String(token));

function logEvent(e) {
  const r = run(`insert into messenger_events (book_id, page_id, received_at, kind, sender_id, text, result, note, payload) values (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    e.book_id ?? null, e.page_id ?? null, nowIso(), e.kind, e.sender_id ?? null, clip(e.text, 2000), e.result || 'da_ghi', clip(e.note, 500), e.payload ?? null);
  const id = Number(r.lastInsertRowid);
  run(`delete from messenger_events where id <= ?`, id - KEEP_EVENTS);
  return id;
}

function signatureOk(secret, raw, header) {
  if (!secret || typeof header !== 'string' || !header.startsWith('sha256=')) return false;
  const want = Buffer.from(crypto.createHmac('sha256', secret).update(raw, 'utf8').digest('hex'));
  const got = Buffer.from(header.slice(7));
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

const describe = (msg) => msg.text ?? (msg.attachments?.length ? `[${msg.attachments.map((a) => a.type).join(', ')}]` : '');

// Số điện thoại Việt Nam trong tin khách gõ (0xx… hoặc +84…), trả về dạng 0xxxxxxxxx
export function findPhone(text) {
  const m = String(text || '').match(/(?:\+?84|0)(?:[\s.-]?\d){9}(?!\d)/);
  if (!m) return null;
  const d = m[0].replace(/\D/g, '');
  return d.startsWith('84') ? '0' + d.slice(2) : d;
}

function getLead(book, psid) { return one(`select * from fb_leads where book_id = ? and psid = ?`, book, psid); }

// Thêm / cập nhật khách theo PSID. incoming: tin khách gửi (đếm tin, tin cuối, dò SĐT). ref: thông tin quảng cáo khách bấm.
function touchLead(page, psid, { text, ref, incoming, status } = {}) {
  const now = nowIso();
  let l = getLead(page.book_id, psid);
  if (!l) {
    insert('fb_leads', { id: uuid(), book_id: page.book_id, page_id: page.page_id, psid, status: status || 'moi', first_at: now, updated_at: now });
    l = getLead(page.book_id, psid);
    if (page.page_token) queue(page, l, 'profile', null, null);   // đọc tên khách (không nhắn gì cho khách)
  }
  const set = { updated_at: now };
  if (incoming) {
    set.last_in_at = now; set.in_count = l.in_count + 1;
    if (text) set.last_text = clip(text, 500);
    const phone = findPhone(text);
    if (phone && !l.phone) set.phone = phone;
  }
  if (ref?.ad_id) {
    set.ad_id = String(ref.ad_id);
    const title = ref.ads_context_data?.ad_title;
    if (title) set.ad_title = clip(title, 200);
  }
  update('fb_leads', { id: l.id }, set);
  return { ...l, ...set };
}

// Tin Page gửi đi chỉ vài giây sau tin khách là trả lời tự động / AI của Meta Business Suite, không phải nhân viên gõ tay
const AUTO_REPLY_MS = 10_000;
function autoReply(page, psid, ts) {
  const l = psid ? getLead(page.book_id, psid) : null;
  const t = Number(ts) || Date.now();
  return !!l?.last_in_at && t - Date.parse(l.last_in_at) < AUTO_REPLY_MS;
}

// Nhân viên trả lời trong hộp thư Meta: ghi lúc trả lời, khách "chưa tư vấn" → "đã tư vấn"
function staffReplied(page, psid) {
  const l = getLead(page.book_id, psid) || touchLead(page, psid, { status: 'da_tu_van' });
  const now = nowIso();
  update('fb_leads', { id: l.id }, { last_out_at: now, updated_at: now, status: l.status === 'moi' ? 'da_tu_van' : l.status });
}

function queue(page, lead, kind, ref, eventId) {
  insert('fb_outbox', { book_id: page.book_id, lead_id: lead.id, psid: lead.psid, kind, ref, event_id: eventId ?? null, created_at: nowIso() });
  if (eventId) run(`update messenger_events set result = 'dang_tra_loi' where id = ?`, eventId);
  return true;
}

// Xếp kịch bản của quảng cáo adId cho khách. force: nhân viên / tin thử yêu cầu (bỏ qua giới hạn mỗi ngày và kịch bản đang tắt).
function queueScript(page, lead, adId, eventId, force = false) {
  const sc = one(`select id, active from fb_ad_scripts where book_id = ? and ad_id = ?`, page.book_id, String(adId));
  if (!sc || (!sc.active && !force)) return false;
  if (!force && lead.script_ad_id === String(adId) && lead.script_sent_at && Date.now() - Date.parse(lead.script_sent_at) < SCRIPT_REPEAT_MS) return false;
  update('fb_leads', { id: lead.id }, { script_ad_id: String(adId), script_sent_at: nowIso() });
  return queue(page, lead, 'script', sc.id, eventId);
}

// Tin bắt đầu bằng từ khóa thử: "<từ khóa>" → tin trả lời thử; "<từ khóa> <mã quảng cáo>" → chạy thử kịch bản của quảng cáo đó
function keywordCmd(page, text) {
  if (page.mode === 'tat' || typeof text !== 'string') return null;
  const t = text.trim(); const kw = page.test_keyword;
  if (!t.toLowerCase().startsWith(kw.toLowerCase())) return null;
  const rest = t.slice(kw.length).trim();
  return /^\d{5,25}$/.test(rest) ? { ad_id: rest } : { test: true };
}

function faqPayload(page, lead, payload, eventId) {
  if (page.mode === 'tat' || typeof payload !== 'string' || !payload.startsWith('faq:')) return false;
  return queue(page, lead, 'faq', payload.slice(4), eventId);
}

// Ghi nhật ký, cập nhật khách, xếp các tin cần gửi. Chữ ký sai → 403, không ghi gì.
export function messengerIngest({ raw, signature }) {
  let body;
  try { body = JSON.parse(raw); } catch { return { status: 400, body: { error: 'bad json' } }; }
  if (body?.object !== 'page' || !Array.isArray(body.entry)) return { status: 200, body: { ok: true, ignored: true } };
  for (const entry of body.entry) {
    const pageId = String(entry?.id ?? '');
    const page = pageId ? one(`select * from messenger_pages where page_id = ?`, pageId) : null;
    if (!page) { logEvent({ page_id: pageId || null, kind: 'khac', result: 'khong_ro_page', note: 'Page chưa nối với sổ nào', payload: JSON.stringify(entry).slice(0, 1500) }); continue; }
    if (!signatureOk(page.app_secret, raw, signature)) return { status: 403, body: { error: 'bad signature' } };
    for (const m of entry.messaging || []) {
      const base = { book_id: page.book_id, page_id: pageId, payload: JSON.stringify(m).slice(0, 1500) };
      const ref = m.referral || m.message?.referral || m.postback?.referral || null;
      const fromAd = ref?.ad_id ? `Từ quảng cáo ${ref.ad_id}` : null;
      if (m.message?.is_echo) {
        const psid = String(m.recipient?.id ?? '');
        const bot = m.message.metadata === BOT_META;
        const auto = !bot && autoReply(page, psid, m.timestamp);
        logEvent({ ...base, kind: 'tin_page', sender_id: psid, text: describe(m.message), note: bot ? 'Sổ gửi tự động' : auto ? 'Page trả lời tự động' : 'Nhân viên trả lời' });
        if (!bot && !auto && psid) staffReplied(page, psid);
        continue;
      }
      const psid = String(m.sender?.id ?? '');
      if (!psid) continue;
      if (m.message) {
        const text = describe(m.message);
        const lead = touchLead(page, psid, { text, ref, incoming: true });
        const ev = logEvent({ ...base, kind: 'tin_khach', sender_id: psid, text, note: fromAd });
        const kw = keywordCmd(page, m.message.text);
        void (faqPayload(page, lead, m.message.quick_reply?.payload, ev)
          || (kw?.test && queue(page, lead, 'test', null, ev))
          || (kw?.ad_id && queueScript(page, lead, kw.ad_id, ev, true))
          || (page.mode === 'bat' && ref?.ad_id && queueScript(page, lead, ref.ad_id, ev)));
      } else if (m.postback) {
        const lead = touchLead(page, psid, { text: m.postback.title, ref, incoming: true });
        const ev = logEvent({ ...base, kind: 'khac', sender_id: psid, text: m.postback.title || m.postback.payload, note: fromAd || 'Bấm nút' });
        void (faqPayload(page, lead, m.postback.payload, ev) || (page.mode === 'bat' && ref?.ad_id && queueScript(page, lead, ref.ad_id, ev)));
      } else if (m.referral) {
        // Khách đã có cuộc trò chuyện bấm lại một quảng cáo (messaging_referrals): chưa có tin nhắn nhưng vẫn gửi kịch bản
        const lead = touchLead(page, psid, { ref });
        const ev = logEvent({ ...base, kind: 'khac', sender_id: psid, text: ref.ads_context_data?.ad_title || 'Bấm vào quảng cáo', note: fromAd });
        if (page.mode === 'bat' && ref.ad_id) queueScript(page, lead, ref.ad_id, ev);
      }
      // delivery / read: bỏ qua, không ghi
    }
  }
  return { status: 200, body: { ok: true } };
}

// ---------- Hàng đợi gửi (services/messenger.js lấy việc, gửi, báo kết quả) ----------
export function testReplyText(now = new Date()) {
  const t = now.toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' });
  return `Gốm Vũ Gia đã nhận tin nhắn thử lúc ${t}. Đây là tin trả lời tự động của chế độ thử kết nối Messenger.`;
}
const priceText = (v) => `${Math.round(v).toLocaleString('vi-VN')}đ`;
const quickReplies = (sc, replies) => replies.slice(0, MAX_REPLIES).map((r, i) => ({ content_type: 'text', title: r.q.slice(0, QR_TITLE), payload: `faq:${sc.id}:${i}` }));
const DATA_URL = /^data:(image\/(?:png|jpe?g|webp|gif));base64,(.+)$/s;

function productSteps(book, sku, showPrice) {
  const p = one(`select sku, name, size, color, unit, price1, image_url, images from products where book_id = ? and lower(sku) = lower(?)`, book, sku);
  if (!p) return [];
  const steps = [];
  const img = [...json(p.images, []), p.image_url].find((x) => typeof x === 'string' && DATA_URL.test(x));
  if (img) {
    const [, mime, b64] = DATA_URL.exec(img);
    const k = `${p.sku}:${crypto.createHash('sha1').update(b64).digest('hex').slice(0, 16)}`;
    const cached = one(`select attachment_id from fb_attachments where book_id = ? and k = ?`, book, k);
    steps.push({ image: cached ? { k, attachment_id: cached.attachment_id } : { k, mime, data: b64 } });
  }
  const lines = [p.name, p.size && `Kích thước: ${p.size}`, p.color && `Men: ${p.color}`, showPrice && p.price1 > 0 && `Giá: ${priceText(p.price1)} / ${p.unit}`];
  steps.push({ text: lines.filter(Boolean).join('\n') });
  return steps;
}

function scriptSteps(book, sc) {
  const replies = json(sc.replies, []);
  const qr = quickReplies(sc, replies);
  const steps = [{ text: sc.greeting }];
  for (const sku of json(sc.products, [])) steps.push(...productSteps(book, sku, !!sc.show_price));
  const closing = sc.closing || (qr.length ? 'Anh/chị bấm câu hỏi bên dưới hoặc nhắn cho em nhé ạ.' : '');
  if (closing) steps.push({ text: closing, quick_replies: qr });
  return steps;
}

function jobSteps(j) {
  if (j.kind === 'test') return [{ text: testReplyText() }];
  if (j.kind === 'profile') return [{ profile: true }];
  if (j.kind === 'script') {
    const sc = one(`select * from fb_ad_scripts where book_id = ? and id = ?`, j.book_id, j.ref);
    if (!sc) fail('Kịch bản đã bị xóa');
    return scriptSteps(j.book_id, sc);
  }
  const [id, idx] = String(j.ref || '').split(':');
  const sc = one(`select * from fb_ad_scripts where book_id = ? and id = ?`, j.book_id, id);
  const replies = sc ? json(sc.replies, []) : [];
  const r = replies[Number(idx)];
  if (!r) fail('Câu hỏi gợi ý không còn trong kịch bản');
  return [{ text: r.a, quick_replies: quickReplies(sc, replies) }];
}

// Lấy các việc đang chờ (đánh dấu đang gửi để không gửi hai lần) kèm mã truy cập Page và các bước gửi
export function outboxTake({ limit = 10 } = {}) {
  const rows = all(`select o.*, m.page_token from fb_outbox o left join messenger_pages m on m.book_id = o.book_id where o.status = 'cho' order by o.id limit ?`, limit);
  const jobs = [];
  for (const r of rows) {
    run(`update fb_outbox set status = 'dang_gui' where id = ?`, r.id);
    let steps;
    try {
      if (!r.page_token) fail('Chưa có mã truy cập Page');
      steps = jobSteps(r);
    } catch (e) { outboxDone({ id: r.id, ok: false, note: e.message }); continue; }
    jobs.push({ id: r.id, kind: r.kind, psid: r.psid, token: r.page_token, steps });
  }
  return jobs;
}

export function outboxDone({ id, ok, note, attachments = [], name }) {
  const o = one(`select * from fb_outbox where id = ?`, id);
  if (!o) return;
  const now = nowIso();
  run(`update fb_outbox set status = ?, note = ?, sent_at = ? where id = ?`, ok ? 'da_gui' : 'loi', clip(note, 500), ok ? now : null, id);
  for (const a of attachments) {
    run(`insert into fb_attachments (book_id, k, attachment_id, created_at) values (?, ?, ?, ?) on conflict (book_id, k) do update set attachment_id = excluded.attachment_id`,
      o.book_id, a.k, a.attachment_id, now);
  }
  if (o.event_id) run(`update messenger_events set result = ?, note = coalesce(?, note) where id = ?`, ok ? 'da_tra_loi' : 'loi', ok ? null : clip(note, 500), o.event_id);
  if (name && o.lead_id) run(`update fb_leads set name = ? where id = ? and name is null`, clip(name, 120), o.lead_id);
  // Gửi kịch bản lỗi: cho phép gửi lại ngay ở lần khách nhắn sau
  if (!ok && o.kind === 'script' && o.lead_id) run(`update fb_leads set script_sent_at = null where id = ?`, o.lead_id);
  if (!ok && !o.event_id && o.kind !== 'profile') {
    logEvent({ book_id: o.book_id, kind: 'khac', sender_id: o.psid, text: `Gửi ${o.kind === 'script' ? 'kịch bản' : 'câu trả lời'} không được`, result: 'loi', note });
  }
}

// ---------- Khách Messenger (nhân viên bán hàng) ----------
const leadCols = `l.id, l.psid, l.name, l.ad_id, l.ad_title, l.status, l.phone, l.note, l.customer_id, l.first_at, l.last_in_at, l.last_out_at,
  l.last_text, l.in_count, l.script_ad_id, l.script_sent_at, s.name as script_name, c.code as customer_code, c.name as customer_name`;
const leadJoin = `from fb_leads l left join fb_ad_scripts s on s.book_id = l.book_id and s.ad_id = l.ad_id left join customers c on c.id = l.customer_id`;

export function fb_leads(p) {
  const b = p.book_id;
  requirePerm(b, 'xem_messenger');
  const all_ = all(`select ${leadCols} ${leadJoin} where l.book_id = ? order by coalesce(l.last_in_at, l.first_at) desc limit 3000`, b);
  const counts = Object.fromEntries(LEAD_STATUSES.map((s) => [s, 0]));
  for (const l of all_) counts[l.status]++;
  const ads = all(`select l.ad_id, max(l.ad_title) as ad_title, count(*) as n, max(s.name) as script_name
    from fb_leads l left join fb_ad_scripts s on s.book_id = l.book_id and s.ad_id = l.ad_id where l.book_id = ? and l.ad_id is not null group by l.ad_id order by n desc`, b);
  const q = fold(str(p.q));
  const rows = all_.filter((l) => (!p.status || l.status === p.status)
    && (!p.ad_id || (p.ad_id === 'none' ? !l.ad_id : l.ad_id === p.ad_id))
    && (!q || [l.name, l.phone, l.last_text, l.note, l.ad_title, l.psid].some((x) => fold(x).includes(q))));
  const page = one(`select page_id from messenger_pages where book_id = ?`, b);
  return { rows: rows.slice(0, 500), total: rows.length, counts, ads, page_id: page?.page_id || null };
}

function leadOf(b, id) {
  const l = one(`select ${leadCols} ${leadJoin} where l.book_id = ? and l.id = ?`, b, String(id ?? ''));
  if (!l) fail('Không tìm thấy khách Messenger');
  return l;
}

export function fb_lead(p) {
  const b = p.book_id;
  requirePerm(b, 'xem_messenger');
  const l = leadOf(b, p.id);
  const messages = all(`select id, received_at, kind, text, note, result from messenger_events where book_id = ? and sender_id = ? order by id desc limit 200`, b, l.psid).reverse();
  const tail = (l.phone || '').replace(/\D/g, '').slice(-9);
  const matches = tail.length === 9 && !l.customer_id
    ? all(`select id, code, name, phone from customers where book_id = ? and replace(replace(replace(coalesce(phone, ''), ' ', ''), '.', ''), '-', '') like ? limit 5`, b, `%${tail}%`) : [];
  return { ...l, messages, matches, can_send: can(b, 'messenger') };
}

export function fb_lead_update(p) {
  const b = p.book_id;
  requirePerm(b, 'messenger');
  const l = leadOf(b, p.id);
  const set = {};
  if (p.status !== undefined) { if (!LEAD_STATUSES.includes(p.status)) fail('Trạng thái không hợp lệ'); set.status = p.status; }
  if (p.phone !== undefined) { const ph = str(p.phone); if (ph.length > 20) fail('Số điện thoại quá dài'); set.phone = ph || null; }
  if (p.note !== undefined) { const n = str(p.note); if (n.length > 2000) fail('Ghi chú tối đa 2.000 ký tự'); set.note = n || null; }
  if (p.name !== undefined) { const n = str(p.name); if (n.length > 120) fail('Tên quá dài'); set.name = n || null; }
  if (Object.keys(set).length) update('fb_leads', { id: l.id }, { ...set, updated_at: nowIso() });
  return leadOf(b, l.id);
}

// Gắn với khách hàng có sẵn (customer_id) hoặc tạo khách hàng mới trong sổ (giai đoạn "Đã tư vấn")
export function fb_lead_to_customer(p) {
  const b = p.book_id;
  const l = leadOf(b, p.id);
  let cid = p.customer_id ? String(p.customer_id) : null;
  if (cid) {
    requirePerm(b, 'messenger');
    if (!one(`select 1 from customers where id = ? and book_id = ?`, cid, b)) fail('Không tìm thấy khách hàng');
  } else {
    const ad = l.ad_title || l.script_name || l.ad_id;
    cid = save_party({ book_id: b, type: 'kh', name: l.name || `Khách Messenger ${l.psid.slice(-4)}`, phone: l.phone, stage: 'tu_van',
      note: ['Khách nhắn qua Messenger', ad && `quảng cáo: ${ad}`].filter(Boolean).join(', ') }).id;
  }
  update('fb_leads', { id: l.id }, { customer_id: cid, updated_at: nowIso() });
  return leadOf(b, l.id);
}

// Khách yêu cầu xóa dữ liệu: xóa khách Messenger, toàn bộ nhật ký tin nhắn và tin chờ gửi. Khách hàng đã tạo trong sổ (đơn, chứng từ) giữ nguyên.
export function fb_lead_delete(p) {
  const b = p.book_id;
  requirePerm(b, 'owner');
  const l = leadOf(b, p.id);
  const ev = run(`delete from messenger_events where book_id = ? and sender_id = ?`, b, l.psid).changes;
  run(`delete from fb_leads where id = ?`, l.id);
  return { ok: true, events: ev };
}

// Nhân viên gửi (lại) kịch bản của quảng cáo cho khách
export function fb_lead_send_script(p) {
  const b = p.book_id;
  requirePerm(b, 'messenger');
  const l = leadOf(b, p.id);
  const adId = str(p.ad_id) || l.ad_id;
  if (!adId) fail('Khách này không đến từ quảng cáo — chọn kịch bản muốn gửi');
  const page = one(`select * from messenger_pages where book_id = ?`, b);
  if (!page?.page_token) fail('Chưa nối Page Facebook (Thiết lập → Messenger)');
  if (!one(`select 1 from fb_ad_scripts where book_id = ? and ad_id = ?`, b, adId)) fail('Quảng cáo này chưa có kịch bản');
  queueScript(page, getLead(b, l.psid), adId, null, true);
  return { queued: true };
}

// ---------- Kịch bản quảng cáo ----------
const scriptOut = (s) => ({ ...s, active: !!s.active, show_price: !!s.show_price, products: json(s.products, []), replies: json(s.replies, []) });

export function fb_scripts(p) {
  const b = p.book_id;
  requirePerm(b, 'xem_messenger');
  const scripts = all(`select s.*, (select count(*) from fb_leads l where l.book_id = s.book_id and l.ad_id = s.ad_id) as leads
    from fb_ad_scripts s where s.book_id = ? order by s.updated_at desc`, b).map(scriptOut);
  const unscripted = all(`select l.ad_id, max(l.ad_title) as ad_title, count(*) as leads, max(l.first_at) as last_at from fb_leads l
    where l.book_id = ? and l.ad_id is not null and not exists (select 1 from fb_ad_scripts s where s.book_id = l.book_id and s.ad_id = l.ad_id)
    group by l.ad_id order by last_at desc`, b);
  const products = all(`select sku, name, size, color, unit, price1, (coalesce(images, '[]') <> '[]' or image_url is not null) as has_image
    from products where book_id = ? and active = 1 and product_type <> 'dich_vu' order by sku`, b);
  const page = one(`select mode from messenger_pages where book_id = ?`, b);
  return { scripts, unscripted, products, mode: page?.mode || 'tat', can_edit: can(b, 'kich_ban_messenger') };
}

export function fb_script_save(p) {
  const b = p.book_id;
  requirePerm(b, 'kich_ban_messenger');
  const id = p.id ? String(p.id) : null;
  const ex = id ? one(`select * from fb_ad_scripts where id = ? and book_id = ?`, id, b) : null;
  if (id && !ex) fail('Không tìm thấy kịch bản');
  const adId = str(p.ad_id);
  if (!/^\d{5,25}$/.test(adId)) fail('Mã quảng cáo (Ad ID) chỉ gồm chữ số, xem trong Trình quản lý quảng cáo');
  if (one(`select 1 from fb_ad_scripts where book_id = ? and ad_id = ? and id is not ?`, b, adId, id)) fail('Quảng cáo này đã có kịch bản khác');
  const name = str(p.name);
  if (!name || name.length > 100) fail('Tên kịch bản cần 1–100 ký tự');
  const greeting = str(p.greeting);
  if (!greeting || greeting.length > TEXT_MAX) fail('Lời chào cần 1–2.000 ký tự');
  const closing = str(p.closing);
  if (closing.length > TEXT_MAX) fail('Lời kết tối đa 2.000 ký tự');
  const skus = [...new Set((Array.isArray(p.products) ? p.products : []).map(str).filter(Boolean))];
  if (skus.length > MAX_PRODUCTS) fail(`Tối đa ${MAX_PRODUCTS} hàng hóa cho một kịch bản`);
  const products = skus.map((s) => {
    const r = one(`select sku from products where book_id = ? and lower(sku) = lower(?)`, b, s);
    if (!r) fail(`Không có hàng hóa mã ${s}`);
    return r.sku;
  });
  const replies = (Array.isArray(p.replies) ? p.replies : []).map((r) => ({ q: str(r?.q), a: str(r?.a) })).filter((r) => r.q || r.a);
  if (replies.length > MAX_REPLIES) fail(`Tối đa ${MAX_REPLIES} câu hỏi gợi ý`);
  for (const r of replies) {
    if (!r.q || r.q.length > QR_TITLE) fail(`Câu hỏi gợi ý cần 1–${QR_TITLE} ký tự (Messenger cắt nút dài hơn): "${r.q}"`);
    if (!r.a || r.a.length > TEXT_MAX) fail(`Câu hỏi "${r.q}" cần câu trả lời (tối đa 2.000 ký tự)`);
  }
  const now = nowIso();
  const row = { ad_id: adId, name, active: p.active === false ? 0 : 1, greeting, products: JSON.stringify(products), show_price: p.show_price === false ? 0 : 1,
    closing: closing || null, replies: JSON.stringify(replies), updated_at: now };
  if (ex) update('fb_ad_scripts', { id }, row);
  else insert('fb_ad_scripts', { id: uuid(), book_id: b, ...row, created_at: now });
  return fb_scripts(p);
}

export function fb_script_delete(p) {
  const b = p.book_id;
  requirePerm(b, 'kich_ban_messenger');
  if (!run(`delete from fb_ad_scripts where id = ? and book_id = ?`, String(p.id ?? ''), b).changes) fail('Không tìm thấy kịch bản');
  return fb_scripts(p);
}
