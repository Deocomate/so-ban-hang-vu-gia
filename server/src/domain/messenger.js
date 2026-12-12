// Facebook Messenger của sổ:
//  - Kết nối: chủ sổ nối Page (Page ID, mã truy cập Page, khóa bí mật ứng dụng Meta). Mã truy cập, khóa bí mật chỉ ghi, không trả về trình duyệt.
//  - Webhook (/api/hooks/messenger): mọi người nhắn vào Page thành "khách Messenger" (fb_leads): đến từ quảng cáo nào, tin cuối, SĐT trong tin,
//    trạng thái tư vấn. Nhân viên trả lời trong hộp thư Meta → tự chuyển "đã tư vấn"; tin do sổ gửi mang metadata riêng nên không tính.
//  - Kịch bản nhắn tin (fb_ad_scripts): khách bấm "Gửi tin nhắn" trên quảng cáo ad_id (hoặc nhắn thẳng vào Page lần đầu: kịch bản chung,
//    ad_id = 'page') → sổ gửi bước đầu của kịch bản. Mỗi bước là chuỗi tin tự soạn (chữ, ảnh tải lên), mỗi tin chờ vài giây và hiện
//    "đang soạn tin…" cho giống người thật; tin cuối kèm các nút cho khách chọn, mỗi nút dẫn sang một bước khác (rẽ nhánh). Bước "xin SĐT"
//    thêm nút gửi số điện thoại của Messenger; khách gửi SĐT → ghi vào khách, gửi bước tiếp theo. Lựa chọn của khách ghi vào fb_leads.choices.
//    Việc gửi đi qua hàng đợi fb_outbox (services/messenger.js gửi).
//  - Chế độ của Page: tắt (chỉ ghi nhận) · thử (chỉ trả lời tin bắt đầu bằng từ khóa thử; "<từ khóa> <mã quảng cáo>" chạy thử kịch bản) · bật.
import crypto from 'node:crypto';
import { fail, one, all, run, insert, update, uuid, nowIso, ctx } from '../lib/context.js';
import { requirePerm, can, memberCan } from './access.js';
import { save_party } from './catalog.js';
import { aiButton, aiStart, aiMessage, aiStaffReplied, aiFirst, aiLeadInfo, aiWillReply, aiSummary } from './ai-consult.js';

export const BOT_META = 'so-ban-hang';
const KEEP_EVENTS = 20000;
const MODES = ['tat', 'thu', 'bat'];
export const LEAD_STATUSES = ['moi', 'da_tu_van', 'tiem_nang', 'chot_don', 'khong_phu_hop'];
const SCRIPT_REPEAT_MS = 24 * 3600e3;   // cùng một quảng cáo: gửi lại kịch bản cho một khách tối đa mỗi ngày một lần
const MAX_REPLIES = 10; const QR_TITLE = 20; const TEXT_MAX = 2000;
const MAX_STEPS = 20; const MAX_REPLY_STEPS = 10; const MAX_NODES = 40; const NODE_ID = /^[A-Za-z0-9_-]{1,24}$/;
export const PAGE_SCRIPT = 'page';   // kịch bản chung: khách nhắn thẳng vào Page lần đầu (không qua quảng cáo)
// Câu hỏi thường gặp: các nút của bước đầu hiện trên hộp thư trống của khách (Messenger Profile ice_breakers, tối đa 4 câu), khách bấm → gửi bước của nút
export const ICE_SCRIPT = 'ice';
// Từ khóa tùy chỉnh: ad_id = 'kw:<mã>', cột keywords = các từ khóa; tin khách chứa một từ khóa → gửi kịch bản (trước bot tư vấn)
const KW_SCRIPT = /^kw:[\w-]{1,40}$/;
const MAX_ICE = 4; const ICE_LEN = 80; const MAX_KEYWORDS = 30; const KW_LEN = 60; const KW_REPEAT_MS = 10 * 60e3;
const ownScript = (a) => a === PAGE_SCRIPT || a === AWAY_SCRIPT || a === ICE_SCRIPT || KW_SCRIPT.test(a);   // tự động hóa của Page, không theo quảng cáo
export const AWAY_SCRIPT = 'away';   // tin ngoài giờ: khách nhắn ngoài giờ làm việc mà không có kịch bản nào khác trả lời
const AWAY_REPEAT_MS = 12 * 3600e3;   // mỗi khách nhận tin ngoài giờ tối đa 12 giờ một lần
const HOURS = /^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/;
const DEFAULT_HOURS = '08:00-21:00';
// Giờ làm việc "08:00-21:00" theo giờ Việt Nam; giờ bắt đầu sau giờ kết thúc = làm qua đêm
export function inHours(hours, at = Date.now()) {
  const [a, b] = (HOURS.test(hours || '') ? hours : DEFAULT_HOURS).split('-').map((x) => { const [h, m] = x.split(':'); return h * 60 + Number(m); });
  const d = new Date(at + 7 * 3600e3); const m = d.getUTCHours() * 60 + d.getUTCMinutes();
  return a === b || (a < b ? m >= a && m < b : m >= a || m < b);
}
// Khách nhắn ngoài giờ: gửi kịch bản ngoài giờ (đang bật), mỗi khách tối đa 12 giờ một lần
function queueAway(page, lead, eventId, at) {
  const sc = one(`select id, active, hours from fb_ad_scripts where book_id = ? and ad_id = ?`, page.book_id, AWAY_SCRIPT);
  if (!sc?.active || inHours(sc.hours, at)) return false;
  if (one(`select 1 from fb_outbox where lead_id = ? and kind = 'script' and ref = ? and created_at > ?`, lead.id, sc.id, new Date(Date.now() - AWAY_REPEAT_MS).toISOString())) return false;
  return queueScript(page, lead, AWAY_SCRIPT, eventId, true);
}
const WAIT_PHONE_MS = 24 * 3600e3; const MAX_IMAGES = 10; const MAX_DELAY = 60; const IMG_MAX = 8_000_000;   // ký tự base64 (~6 MB)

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
    has_page_token: !!r.page_token, has_app_secret: !!r.app_secret, has_ads_token: !!r.ads_token, ads: adsState(b), updated_at: r.updated_at, events };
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
  const adsToken = str(p.ads_token);
  if (adsToken && (adsToken === appSecret || /^[0-9a-f]{32}$/i.test(adsToken))) fail('Ô "Mã đọc quảng cáo" đang là khóa bí mật ứng dụng. Dán mã truy cập người dùng có quyền ads_read (chuỗi dài bắt đầu bằng EAA)');
  // Mã đọc quảng cáo mới → kéo quảng cáo ngay; bỏ mã → thôi kéo (quảng cáo đã kéo giữ nguyên)
  if (adsToken) run(`update messenger_pages set ads_token = ?, ads_status = 'cho', ads_note = null where book_id = ?`, adsToken, b);
  else if (p.clear_ads_token) run(`update messenger_pages set ads_token = null, ads_status = null, ads_note = null where book_id = ?`, b);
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

// Đính kèm đã chuẩn hóa [{type: image | video | audio | file | sticker | share, url, preview, name}] → chữ thay thế (xem trước, tìm kiếm)
export function attText(atts) {
  return (atts || []).map((a) => (a.type === 'image' ? '[Ảnh]' : a.type === 'video' ? '[Video]' : a.type === 'audio' ? '[Ghi âm]' : a.type === 'sticker' ? '[Nhãn dán]'
    : a.type === 'file' ? `[Tệp${a.name ? `: ${a.name}` : ''}]` : `[Chia sẻ${a.name ? `: ${a.name}` : ''}]`)).join(' ');
}
const ATT_TYPES = ['image', 'video', 'audio', 'file'];
// Đính kèm của tin webhook: ảnh / video / ghi âm / tệp có payload.url; nhãn dán có sticker_id; còn lại (liên kết, bài viết chia sẻ) là "share"
function webhookAtts(msg) {
  const out = [];
  for (const a of msg?.attachments || []) {
    const p = a.payload || {};
    const type = p.sticker_id || msg.sticker_id ? 'sticker' : ATT_TYPES.includes(a.type) ? a.type : 'share';
    const url = p.url || a.url || null;
    const name = a.title || p.title || p.elements?.[0]?.title || null;
    if (url || name) out.push({ type, url: clip(url, 2000), ...(name ? { name: clip(name, 200) } : {}) });
  }
  return out;
}
// Tin webhook ghi trước đây chỉ có loại tệp tiếng Anh ("[image, image]", "[fallback]") → chữ tiếng Việt như tin mới
const OLD_TYPES = { image: 'image', video: 'video', audio: 'audio', file: 'file', sticker: 'sticker', fallback: 'share', template: 'share', share: 'share' };
export function niceText(t) {
  const m = /^\[([a-z_]+(?:, [a-z_]+)*)\]$/.exec(t || '');
  return m ? attText(m[1].split(', ').map((x) => ({ type: OLD_TYPES[x] || 'file' }))) : t;
}
const describe = (msg) => msg.text ?? (msg.attachments?.length ? attText(webhookAtts(msg)) || '[Tệp]' : '');

// Số điện thoại Việt Nam trong tin khách gõ (0xx… hoặc +84…), trả về dạng 0xxxxxxxxx
export function findPhone(text) {
  const m = String(text || '').match(/(?:\+?84|0)(?:[\s.-]?\d){9}(?!\d)/);
  if (!m) return null;
  const d = m[0].replace(/\D/g, '');
  return d.startsWith('84') ? '0' + d.slice(2) : d;
}

function getLead(book, psid) { return one(`select * from fb_leads where book_id = ? and psid = ?`, book, psid); }

// Lưu một tin vào bảng tin nhắn đầy đủ (mid trùng = đã có, bỏ qua)
const tsIso = (t) => (Number(t) > 0 ? new Date(Number(t)).toISOString() : nowIso());
// atts: đính kèm đã chuẩn hóa ([] = tin không có đính kèm); tin đã có mà chưa đọc đính kèm thì ghi thêm
function saveMsg(book, psid, { mid, dir, who, text, at, source = 'webhook', atts = null }) {
  run(`insert into fb_messages (book_id, psid, mid, dir, who, text, created_at, source, attachments) values (?, ?, ?, ?, ?, ?, ?, ?, ?)
    on conflict (book_id, mid) where mid is not null do update set attachments = coalesce(fb_messages.attachments, excluded.attachments)`,
    book, psid, mid || null, dir, who, clip(text, TEXT_MAX), at || nowIso(), source, Array.isArray(atts) ? JSON.stringify(atts) : null);
}

// Khách bấm quảng cáo nhắn tin: ghi lại quảng cáo (tiêu đề, ảnh, bài viết Meta gửi kèm) để hiện rõ quảng cáo nào khi chưa kéo được từ Trình quản lý quảng cáo
function seenAd(book, ref) {
  const c = ref.ads_context_data || {};
  run(`insert into fb_ads (book_id, ad_id, title, image_url, post_id, seen_at) values (?, ?, ?, ?, ?, ?)
    on conflict (book_id, ad_id) do update set title = coalesce(excluded.title, title), post_id = coalesce(post_id, excluded.post_id),
      image_url = case when from_meta = 1 and image_url is not null then image_url else coalesce(excluded.image_url, image_url) end, seen_at = excluded.seen_at`,
    book, String(ref.ad_id), clip(c.ad_title, 200), clip(c.photo_url || c.video_url, 2000), c.post_id ? String(c.post_id) : null, nowIso());
}

// Thêm / cập nhật khách theo PSID. incoming: tin khách gửi (đếm tin, tin cuối, dò SĐT). ref: thông tin quảng cáo khách bấm.
function touchLead(page, psid, { text, ref, incoming, status } = {}) {
  const now = nowIso();
  let l = getLead(page.book_id, psid);
  if (!l) {
    // Khách mới giao cho người phụ trách đã chọn trong Tự động hóa (nếu có)
    insert('fb_leads', { id: uuid(), book_id: page.book_id, page_id: page.page_id, psid, status: status || 'moi', first_at: now, updated_at: now, assignee: page.assign_to || null });
    l = { ...getLead(page.book_id, psid), fresh: true };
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
    seenAd(page.book_id, ref);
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
  aiStaffReplied(page.book_id, l.id);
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
  const full = one(`select * from fb_ad_scripts where id = ?`, sc.id);
  waitFor(lead, full, flowOf(full).nodes[0]);
  return queue(page, lead, 'script', sc.id, eventId);
}

// Bước xin SĐT: nhớ khách đang được hỏi SĐT (tin khách gửi có SĐT trong 24 giờ tới → gửi bước tiếp theo); bước khác thì thôi chờ
function waitFor(lead, sc, node) {
  update('fb_leads', { id: lead.id }, node?.ask === 'phone' ? { script_wait: `${sc.id}:${node.id}`, script_wait_at: nowIso() } : { script_wait: null, script_wait_at: null });
}

// Ghi lựa chọn của khách (nút đã bấm) để nhân viên biết khách quan tâm gì
function addChoice(lead, q) {
  const list = json(getLead(lead.book_id, lead.psid)?.choices, null) || [];
  list.push({ q: clip(q, 60), at: nowIso() });
  update('fb_leads', { id: lead.id }, { choices: JSON.stringify(list.slice(-30)) });
}

// Khách bấm một nút của kịch bản: "faq:<kịch bản>:<bước>:<nút>" (kiểu cũ "faq:<kịch bản>:<số thứ tự câu hỏi>")
function faqPayload(page, lead, payload, eventId) {
  if (page.mode === 'tat' || typeof payload !== 'string' || !payload.startsWith('faq:')) return false;
  const [scId, a, b] = payload.slice(4).split(':');
  const sc = one(`select * from fb_ad_scripts where book_id = ? and id = ?`, page.book_id, scId);
  if (!sc) return false;
  const { nodes } = flowOf(sc);
  const btn = b == null ? { q: nodes.find((n) => n.id === `r${a}`)?.title, to: `r${a}` } : nodes.find((n) => n.id === a)?.buttons?.[Number(b)];
  const to = btn && nodes.find((n) => n.id === btn.to);
  if (!to) return false;
  if (btn.q) addChoice(lead, btn.q);
  waitFor(lead, sc, to);
  return queue(page, lead, 'faq', `${sc.id}:${to.id}`, eventId);
}

// Khách đang được hỏi SĐT gửi tin có SĐT (gõ hoặc bấm nút số điện thoại của Messenger): ghi SĐT, gửi bước tiếp theo của kịch bản
function phoneGiven(page, lead, text, eventId) {
  if (page.mode === 'tat' || !lead.script_wait || Date.now() - Date.parse(lead.script_wait_at || 0) > WAIT_PHONE_MS) return false;
  const phone = findPhone(text);
  if (!phone) return false;
  const [scId, nodeId] = lead.script_wait.split(':');
  const sc = one(`select * from fb_ad_scripts where book_id = ? and id = ?`, page.book_id, scId);
  const node = sc && flowOf(sc).nodes.find((n) => n.id === nodeId);
  update('fb_leads', { id: lead.id }, { phone, script_wait: null, script_wait_at: null, status: ['moi', 'da_tu_van'].includes(lead.status) ? 'tiem_nang' : lead.status });
  addChoice(lead, `Để lại SĐT ${phone}`);
  const next = node?.after && flowOf(sc).nodes.find((n) => n.id === node.after);
  if (!next) return true;
  waitFor(lead, sc, next);
  return queue(page, lead, 'faq', `${sc.id}:${next.id}`, eventId);
}

// Tin bắt đầu bằng từ khóa thử: "<từ khóa>" → tin trả lời thử; "<từ khóa> <mã quảng cáo>" → chạy thử kịch bản của quảng cáo đó;
// "<từ khóa> ai" → bắt đầu thử bot tư vấn AI (cả khi bot chỉ đang ở chế độ thử)
function keywordCmd(page, text) {
  if (page.mode === 'tat' || typeof text !== 'string') return null;
  const t = text.trim(); const kw = page.test_keyword;
  if (!t.toLowerCase().startsWith(kw.toLowerCase())) return null;
  const rest = t.slice(kw.length).trim();
  const word = fold(rest);
  return /^\d{5,25}$/.test(rest) ? { ad_id: rest } : word === 'ai' ? { ai: true } : word === 'chung' ? { ad_id: PAGE_SCRIPT } : word === 'ngoai gio' ? { ad_id: AWAY_SCRIPT } : { test: true, rest };
}

// Tin khách chứa trọn một từ khóa (không dấu, không phân biệt hoa thường) của kịch bản từ khóa đang bật; kịch bản tạo trước được xét trước
const words = (s) => ` ${fold(s).replace(/[^a-z0-9]+/g, ' ').trim()} `;
function matchKeyword(book, text, withOff = false) {
  const t = words(text);
  if (!t.trim()) return null;
  return all(`select id, ad_id, keywords from fb_ad_scripts where book_id = ? and ad_id like 'kw:%'${withOff ? '' : ' and active = 1'} order by created_at`, book)
    .find((sc) => (json(sc.keywords, null) || []).some((k) => { const w = words(k); return w.trim() && t.includes(w); })) || null;
}
// Gửi kịch bản từ khóa khớp tin khách; cùng kịch bản cho một khách tối đa 10 phút một lần (khách nhắn lại liên tục không bị gửi lặp).
// test: tin thử "<từ khóa thử> <câu>" chạy cả kịch bản đang tắt.
function queueKeyword(page, lead, text, eventId, test = false) {
  // Tin có số điện thoại (khách để lại SĐT / Zalo) không tính là hỏi theo từ khóa: để bot / kịch bản ghi SĐT
  if (typeof text !== 'string' || (!test && findPhone(text))) return false;
  const sc = matchKeyword(page.book_id, text, test);
  if (!sc) return false;
  if (!test && one(`select 1 from fb_outbox where lead_id = ? and kind = 'script' and ref = ? and created_at > ?`, lead.id, sc.id, new Date(Date.now() - KW_REPEAT_MS).toISOString())) return true;
  return queueScript(page, lead, sc.ad_id, eventId, true);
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
        if (psid) saveMsg(page.book_id, psid, { mid: m.message.mid, dir: 'out', who: bot ? 'so' : auto ? 'tu_dong' : 'nhan_vien', text: describe(m.message), at: tsIso(m.timestamp), atts: webhookAtts(m.message) });
        if (!bot && !auto && psid) staffReplied(page, psid);
        continue;
      }
      const psid = String(m.sender?.id ?? '');
      if (!psid) continue;
      if (m.message) {
        const text = describe(m.message);
        const lead = touchLead(page, psid, { text, ref, incoming: true });
        const ev = logEvent({ ...base, kind: 'tin_khach', sender_id: psid, text, note: fromAd });
        saveMsg(page.book_id, psid, { mid: m.message.mid, dir: 'in', who: 'khach', text, at: tsIso(m.timestamp), atts: webhookAtts(m.message) });
        const kw = keywordCmd(page, m.message.text);
        // Bot tư vấn AI: nút của bot; "<từ khóa> ai"; bot được ưu tiên hơn kịch bản; tin không kịch bản nào trả lời
        // (đứng trước tin ngoài giờ: bot trả lời cả ngoài giờ)
        const botFirst = page.mode === 'bat' && aiFirst(page);
        void (aiButton(page, lead, m.message.quick_reply?.payload, ev)
          || faqPayload(page, lead, m.message.quick_reply?.payload, ev)
          || phoneGiven(page, lead, m.message.text, ev)
          || (kw?.ai && aiStart(page, lead, ev, { tester: true }))
          || (kw?.test && (queueKeyword(page, lead, kw.rest, ev, true) || queue(page, lead, 'test', null, ev)))
          || (kw?.ad_id && queueScript(page, lead, kw.ad_id, ev, true))
          || (!kw && page.mode === 'bat' && queueKeyword(page, lead, m.message.text, ev))
          || (botFirst && ref?.ad_id && aiStart(page, lead, ev, { adId: ref.ad_id }))
          || (page.mode === 'bat' && ref?.ad_id && queueScript(page, lead, ref.ad_id, ev))
          || (page.mode === 'bat' && !ref?.ad_id && lead.fresh && !aiWillReply(page, lead) && queueScript(page, lead, PAGE_SCRIPT, ev))
          || (!kw && aiMessage(page, lead, ev))
          || (page.mode === 'bat' && queueAway(page, lead, ev, m.timestamp || Date.now())));
      } else if (m.postback) {
        const lead = touchLead(page, psid, { text: m.postback.title, ref, incoming: true });
        const ev = logEvent({ ...base, kind: 'khac', sender_id: psid, text: m.postback.title || m.postback.payload, note: fromAd || 'Bấm nút' });
        saveMsg(page.book_id, psid, { mid: m.postback.mid, dir: 'in', who: 'khach', text: m.postback.title || m.postback.payload, at: tsIso(m.timestamp), atts: [] });
        void (aiButton(page, lead, m.postback.payload, ev) || faqPayload(page, lead, m.postback.payload, ev)
          || (page.mode === 'bat' && ref?.ad_id && aiFirst(page) && aiStart(page, lead, ev, { adId: ref.ad_id }))
          || (page.mode === 'bat' && ref?.ad_id && queueScript(page, lead, ref.ad_id, ev)));
      } else if (m.referral) {
        // Khách đã có cuộc trò chuyện bấm lại một quảng cáo (messaging_referrals): chưa có tin nhắn nhưng vẫn gửi kịch bản
        const lead = touchLead(page, psid, { ref });
        const ev = logEvent({ ...base, kind: 'khac', sender_id: psid, text: ref.ads_context_data?.ad_title || 'Bấm vào quảng cáo', note: fromAd });
        if (page.mode === 'bat' && ref.ad_id) void ((aiFirst(page) && aiStart(page, lead, ev, { adId: ref.ad_id })) || queueScript(page, lead, ref.ad_id, ev));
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
const DATA_URL = /^data:(image\/(?:png|jpe?g|webp|gif));base64,(.+)$/s;

// Kịch bản = các bước {id, title, steps, buttons: [{q, to}], ask: 'phone' | null, after}; bước đầu tiên gửi khi khách bấm quảng cáo.
// steps: chuỗi tin {type: 'text', text, delay} | {type: 'image', images: [mã ảnh], delay}; delay: số giây chờ trước khi gửi tin.
// buttons: nút cho khách chọn (to: bước gửi khi bấm); ask 'phone': thêm nút gửi SĐT, khách gửi SĐT → gửi bước after.
// Kịch bản soạn theo kiểu cũ (lời chào / chuỗi tin + câu hỏi gợi ý) đọc thành bước đầu + mỗi câu hỏi một bước.
function legacyNodes(steps, replies) {
  const buttons = replies.map((r, i) => ({ q: r.q, to: `r${i}` }));
  return [{ id: 'start', title: 'Bắt đầu', steps, buttons, ask: null, after: null },
    ...replies.map((r, i) => ({ id: `r${i}`, title: r.q, steps: r.steps, buttons, ask: null, after: null }))];
}
const replyOf = (r) => ({ q: r.q, steps: Array.isArray(r.steps) ? r.steps : [{ type: 'text', text: r.a, delay: 0 }] });
function flowOf(sc) {
  const flow = json(sc.flow, null);
  if (flow?.nodes?.length) return flow;
  const steps = json(sc.steps, null) || [sc.greeting, sc.closing].filter(Boolean).map((text) => ({ type: 'text', text, delay: 0 }));
  return { nodes: legacyNodes(steps, json(sc.replies, []).map(replyOf)) };
}
const nodeQr = (sc, node) => [...(node.ask === 'phone' ? [{ content_type: 'user_phone_number' }] : []),
  ...(node.buttons || []).slice(0, MAX_REPLIES).map((x, i) => ({ content_type: 'text', title: x.q.slice(0, QR_TITLE), payload: `faq:${sc.id}:${node.id}:${i}` }))];

// Ảnh của kịch bản: đã tải lên Meta thì gửi bằng mã ảnh của Meta, chưa thì gửi dữ liệu để máy gửi tải lên
function imageOf(book, id) {
  const k = `kb:${id}`;
  const cached = one(`select attachment_id from fb_attachments where book_id = ? and k = ?`, book, k);
  if (cached) return { k, attachment_id: cached.attachment_id };
  const r = one(`select mime, data from fb_script_images where book_id = ? and id = ?`, book, id);
  return r ? { k, mime: r.mime, data: r.data } : null;
}

// Các tin gửi đi; "tự nhiên": thời gian chờ lệch ngẫu nhiên ±25% cho đỡ đều như máy
function sendSteps(book, sc, steps, qr) {
  const wait = (d) => (sc.natural && d > 0 ? Math.max(1, Math.round(d * (0.75 + Math.random() * 0.5))) : d || 0);
  const out = [];
  for (const s of steps) {
    if (s.type === 'image') {
      (s.images || []).forEach((id, i) => { const image = imageOf(book, id); if (image) out.push({ image, delay: i ? 0 : wait(s.delay) }); });
    } else if (s.text) out.push({ text: s.text, delay: wait(s.delay) });
  }
  if (qr.length && out.length) out[out.length - 1].quick_replies = qr;
  return out;
}

function jobSteps(j) {
  if (j.kind === 'test') return [{ text: testReplyText() }];
  if (j.kind === 'profile') return [{ profile: true }];
  const [id, nodeId] = String(j.ref || '').split(':');
  const sc = one(`select * from fb_ad_scripts where book_id = ? and id = ?`, j.book_id, id);
  if (!sc) fail('Kịch bản đã bị xóa');
  const { nodes } = flowOf(sc);
  const node = j.kind === 'script' ? nodes[0] : nodes.find((n) => n.id === nodeId);
  if (!node) fail('Bước này không còn trong kịch bản');
  return sendSteps(j.book_id, sc, node.steps, nodeQr(sc, node));
}

// Lấy các việc đang chờ (đánh dấu đang gửi để không gửi hai lần) kèm mã truy cập Page và các bước gửi
export function outboxTake({ limit = 10 } = {}) {
  const rows = all(`select o.*, m.page_token, m.page_id, m.app_secret from fb_outbox o left join messenger_pages m on m.book_id = o.book_id where o.status = 'cho' order by o.id limit ?`, limit);
  const jobs = [];
  for (const r of rows) {
    run(`update fb_outbox set status = 'dang_gui' where id = ?`, r.id);
    let steps;
    try {
      if (!r.page_token) fail('Chưa có mã truy cập Page');
      steps = jobSteps(r);
    } catch (e) { outboxDone({ id: r.id, ok: false, note: e.message }); continue; }
    jobs.push({ id: r.id, kind: r.kind, psid: r.psid, book_id: r.book_id, page_id: r.page_id, token: r.page_token, secret: r.app_secret, steps });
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
  l.last_text, l.in_count, l.assignee, l.script_ad_id, l.script_sent_at, l.choices, l.care_at, s.name as script_name, c.code as customer_code, c.name as customer_name,
  a.name as ad_name, a.image_url as ad_image, a.campaign_name as ad_campaign, a.status as ad_status`;
const leadJoin = `from fb_leads l left join fb_ad_scripts s on s.book_id = l.book_id and s.ad_id = l.ad_id left join customers c on c.id = l.customer_id
  left join fb_ads a on a.book_id = l.book_id and a.ad_id = l.ad_id`;
// Khách nhắn sau lần Page trả lời cuối (hoặc chưa ai trả lời) = đang chờ trả lời
const waiting = (l) => !!l.last_in_at && (!l.last_out_at || l.last_in_at > l.last_out_at);
const lastAt = (l) => [l.last_in_at, l.last_out_at, l.first_at].filter(Boolean).sort().pop();
const WINDOW_MS = 24 * 3600e3;   // Meta chỉ cho Page nhắn khách trong 24 giờ kể từ tin cuối của khách
const AGENT_MS = 7 * 24 * 3600e3;   // nhân viên trả lời trong hộp thư Meta: tối đa 7 ngày kể từ tin cuối của khách
// Cần chăm sóc lại: Page (nhân viên, sổ hoặc trả lời tự động) là người nhắn cuối trong 30 ngày gần đây, khách im lặng từ quietDays ngày trở lên,
// khách chưa chốt đơn / không phù hợp, và chưa đánh dấu "đã chăm sóc" sau tin cuối đó. Hội thoại cũ hơn 30 ngày không nhắc nữa.
export const QUIET_DAYS = [1, 3, 7, 14];
const CARE_MAX_MS = 30 * 24 * 3600e3;
const CARE_SKIP = ['chot_don', 'khong_phu_hop'];
function careOf(l, m, quietMs, now = Date.now()) {
  l.quiet_at = m?.dir === 'out' ? m.created_at : null;
  l.care = !!l.quiet_at && !!l.last_in_at && !CARE_SKIP.includes(l.status) && now - Date.parse(l.quiet_at) >= quietMs && now - Date.parse(l.quiet_at) <= CARE_MAX_MS && (!l.care_at || l.care_at < l.quiet_at);
  return l.care;
}
const quietMsOf = (p) => (QUIET_DAYS.includes(Number(p.quiet)) ? Number(p.quiet) : 1) * 24 * 3600e3;
const lastMsgs = (b, psid) => new Map(all(`select m.psid, m.dir, m.who, m.text, m.created_at from fb_messages m
    join (select psid, max(created_at) as mx from fb_messages where book_id = ?${psid ? ' and psid = ?' : ''} group by psid) t on t.psid = m.psid and t.mx = m.created_at
    where m.book_id = ?`, ...(psid ? [b, psid, b] : [b, b])).map((m) => [m.psid, m]));

function syncState(b) {
  const r = one(`select page_id, page_token, sync_status, sync_note, sync_at, sync_count, sync_next_at from messenger_pages where book_id = ?`, b);
  return { status: r?.sync_status || null, note: r?.sync_note || null, at: r?.sync_at || null, count: r?.sync_count || 0, next_at: r?.sync_next_at || null,
    ready: !!(r?.page_id && r?.page_token) };
}

export function fb_leads(p) {
  const b = p.book_id;
  requirePerm(b, 'xem_messenger');
  const all_ = all(`select ${leadCols} ${leadJoin} where l.book_id = ?`, b);
  // Tin cuối cùng của mỗi hội thoại (của khách hoặc của Page): dòng xem trước và lọc "cần chăm sóc lại"
  const last = lastMsgs(b);
  const quietMs = quietMsOf(p);
  for (const l of all_) { l.waiting = waiting(l); l.last_at = lastAt(l); careOf(l, last.get(l.psid), quietMs); }
  all_.sort((x, y) => (y.last_at || '').localeCompare(x.last_at || ''));
  const counts = Object.fromEntries(LEAD_STATUSES.map((s) => [s, 0]));
  let nWaiting = 0; let nCare = 0;
  for (const l of all_) { counts[l.status]++; if (l.waiting) nWaiting++; if (l.care) nCare++; }
  const ads = all(`select l.ad_id, max(l.ad_title) as ad_title, count(*) as n, max(s.name) as script_name, max(a.name) as ad_name
    from fb_leads l left join fb_ad_scripts s on s.book_id = l.book_id and s.ad_id = l.ad_id left join fb_ads a on a.book_id = l.book_id and a.ad_id = l.ad_id
    where l.book_id = ? and l.ad_id is not null group by l.ad_id order by n desc`, b);
  const q = fold(str(p.q));
  const rows = all_.filter((l) => (!p.status || (p.status === 'cho_tra_loi' ? l.waiting : p.status === 'cham_soc' ? l.care : l.status === p.status))
    && (!p.ad_id || (p.ad_id === 'none' ? !l.ad_id : l.ad_id === p.ad_id))
    && (!p.mine || l.assignee === ctx.uid)
    && (!q || [l.name, l.phone, l.last_text, l.note, l.ad_title, l.ad_name, l.psid].some((x) => fold(x).includes(q))));
  const shown = rows.slice(0, 400);
  for (const l of shown) { const m = last.get(l.psid); l.preview = m ? { dir: m.dir, who: m.who, text: niceText(m.text) } : l.last_text ? { dir: 'in', text: l.last_text } : null; }
  const page = one(`select page_id from messenger_pages where book_id = ?`, b);
  return { rows: shown, total: rows.length, all: all_.length, counts, waiting: nWaiting, care: nCare, ads, mine: all_.filter((l) => l.assignee === ctx.uid).length, me: ctx.uid, page_id: page?.page_id || null, sync: syncState(b) };
}

function leadOf(b, id) {
  const l = one(`select ${leadCols} ${leadJoin} where l.book_id = ? and l.id = ?`, b, String(id ?? ''));
  if (!l) fail('Không tìm thấy khách Messenger');
  return l;
}

// Hội thoại: tin nhắn hai chiều (fb_messages) xen các sự kiện của sổ (bấm quảng cáo, bấm nút, gửi tự động lỗi)
export function fb_lead(p) {
  const b = p.book_id;
  requirePerm(b, 'xem_messenger');
  const l = leadOf(b, p.id);
  const msgs = all(`select id, mid, dir, who, text, created_at, attachments, media_want from fb_messages where book_id = ? and psid = ? order by created_at desc, id desc limit 600`, b, l.psid).reverse();
  const evs = all(`select id, kind, received_at, text, note, result from messenger_events where book_id = ? and sender_id = ? and (kind = 'khac' or result = 'loi')
    order by id desc limit 60`, b, l.psid);
  const items = [
    ...msgs.map((m) => {
      const atts = json(m.attachments, null);
      // Tin kéo về trước đây chỉ ghi "[Ảnh]": chưa đọc đính kèm → giao diện nhờ máy chủ đọc lại (fb_media_load)
      const pending = !atts && !!m.mid && !m.mid.startsWith('ev:') && /^\[.*\]$/.test(m.text || '');
      return { k: `m${m.id}`, dir: m.dir, who: m.who, text: niceText(m.text), at: m.created_at, atts: atts?.length ? atts : null,
        ...(pending || m.media_want ? { pending: true } : {}), ...(m.media_want ? { queued: true } : {}) };
    }),
    ...evs.map((e) => ({ k: `e${e.id}`, dir: 'sys', err: e.result === 'loi', at: e.received_at,
      text: e.kind === 'tin_khach' ? `Trả lời tự động không gửi được${e.note ? `: ${e.note}` : ''}` : [e.text, e.note].filter(Boolean).join(' · ') })),
  ].sort((x, y) => x.at.localeCompare(y.at));
  const tail = (l.phone || '').replace(/\D/g, '').slice(-9);
  const matches = tail.length === 9 && !l.customer_id
    ? all(`select id, code, name, phone from customers where book_id = ? and replace(replace(replace(coalesce(phone, ''), ' ', ''), '.', ''), '-', '') like ? limit 5`, b, `%${tail}%`) : [];
  const page = one(`select page_id from messenger_pages where book_id = ?`, b);
  const ad = l.ad_id ? one(`select * from fb_ads where book_id = ? and ad_id = ?`, b, l.ad_id) : null;
  careOf(l, lastMsgs(b, l.psid).get(l.psid), quietMsOf(p));
  const agentUntil = l.last_in_at ? new Date(Date.parse(l.last_in_at) + AGENT_MS).toISOString() : null;
  return { ...l, agent_until: agentUntil, agent_open: !!agentUntil && agentUntil > nowIso(), choices: json(l.choices, null) || [], ad: ad && adOut(ad), waiting: waiting(l), window_open: !!l.last_in_at && Date.now() - Date.parse(l.last_in_at) < WINDOW_MS,
    items, total_msgs: one(`select count(*) as n from fb_messages where book_id = ? and psid = ?`, b, l.psid).n,
    matches, page_id: page?.page_id || null, can_send: can(b, 'messenger'), ai: aiLeadInfo(b, l.id), members: messengerMembers(b) };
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
  if (p.assignee !== undefined) {
    const u = p.assignee ? String(p.assignee) : null;
    if (u && !messengerMembers(b).some((x) => x.id === u)) fail('Người này chưa được xem Messenger trong sổ');
    set.assignee = u;
  }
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
  const ev = run(`delete from messenger_events where book_id = ? and sender_id = ?`, b, l.psid).changes
    + run(`delete from fb_messages where book_id = ? and psid = ?`, b, l.psid).changes;
  run(`delete from fb_leads where id = ?`, l.id);
  return { ok: true, events: ev };
}

// Nhân viên gửi (lại) kịch bản của quảng cáo cho khách
// Nhân viên đã chăm sóc lại khách (nhắn lại / gọi điện): bỏ khỏi danh sách "cần chăm sóc lại" cho tới lần Page nhắn cuối tiếp theo
export function fb_lead_care(p) {
  const b = p.book_id;
  requirePerm(b, 'messenger');
  const l = leadOf(b, p.id);
  const now = nowIso();
  update('fb_leads', { id: l.id }, { care_at: now, updated_at: now });
  return { ok: true };
}

export function fb_lead_send_script(p) {
  const b = p.book_id;
  requirePerm(b, 'messenger');
  const l = leadOf(b, p.id);
  const adId = str(p.ad_id) || l.ad_id || PAGE_SCRIPT;
  const page = one(`select * from messenger_pages where book_id = ?`, b);
  if (!page?.page_token) fail('Chưa nối Page Facebook (Thiết lập → Messenger)');
  if (!one(`select 1 from fb_ad_scripts where book_id = ? and ad_id = ?`, b, adId)) fail(adId === PAGE_SCRIPT ? 'Chưa có kịch bản chung cho khách nhắn thẳng vào Page' : 'Quảng cáo này chưa có kịch bản');
  queueScript(page, getLead(b, l.psid), adId, null, true);
  return { queued: true };
}

// ---------- Ảnh / tệp trong tin nhắn ----------
// Hội thoại đang mở có tin ảnh/tệp chưa đọc (tin kéo về trước đây chỉ ghi "[Ảnh]") hoặc ảnh đã hết hạn (again):
// xếp cho máy chủ đọc lại từ Meta (địa chỉ ảnh của Meta chỉ dùng được ít ngày)
export function fb_media_load(p) {
  const b = p.book_id;
  requirePerm(b, 'xem_messenger');
  const l = leadOf(b, p.id);
  const n = run(`update fb_messages set media_want = 1 where book_id = ? and psid = ? and mid is not null and mid not like 'ev:%' and media_want = 0
    and ((attachments is null and text like '[%]')${p.again ? ` or (attachments is not null and attachments <> '[]')` : ''})`, b, l.psid).changes;
  return { queued: n };
}

export function mediaTake({ limit = 40 } = {}) {
  const rows = all(`select f.id, f.book_id, f.mid, m.page_id, m.page_token, m.app_secret from fb_messages f join messenger_pages m on m.book_id = f.book_id
    where f.media_want = 1 and m.page_token is not null order by f.id desc limit ?`, limit);
  for (const r of rows) run(`update fb_messages set media_want = 2 where id = ?`, r.id);
  return rows.map((r) => ({ id: r.id, mid: r.mid, book_id: r.book_id, page_id: r.page_id, token: r.page_token, secret: r.app_secret }));
}

// atts null = đọc không được: giữ như cũ
export function mediaDone({ id, atts }) {
  run(`update fb_messages set media_want = 0, attachments = coalesce(?, attachments) where id = ?`, Array.isArray(atts) ? JSON.stringify(atts) : null, id);
}

// ---------- Quảng cáo của Page (kéo từ Trình quản lý quảng cáo bằng mã đọc quảng cáo) ----------
const adOut = (a) => ({ ad_id: a.ad_id, name: a.name, title: a.title, body: a.body, status: a.status, campaign_name: a.campaign_name, adset_name: a.adset_name,
  objective: a.objective, account_id: a.account_id, account_name: a.account_name, currency: a.currency, image_url: a.image_url, post_id: a.post_id,
  created_time: a.created_time, updated_time: a.updated_time, spend: a.spend, impressions: a.impressions, clicks: a.clicks, msg_starts: a.msg_starts,
  from_meta: !!a.from_meta, seen_at: a.seen_at, synced_at: a.synced_at });

function adsState(b) {
  const r = one(`select ads_token, ads_status, ads_note, ads_at, ads_count from messenger_pages where book_id = ?`, b);
  return { ready: !!r?.ads_token, status: r?.ads_status || null, note: r?.ads_note || null, at: r?.ads_at || null, count: r?.ads_count || 0 };
}

export function fb_ads_sync(p) {
  const b = p.book_id;
  if (!can(b, 'messenger')) requirePerm(b, 'kich_ban_messenger');
  const r = pageRow(b);
  if (!r.ads_token) fail('Chưa có mã đọc quảng cáo (Thiết lập → Messenger)');
  if (r.ads_status !== 'cho' && r.ads_status !== 'dang_chay') run(`update messenger_pages set ads_status = 'cho', ads_note = null where book_id = ?`, b);
  return adsState(b);
}

export function adsTake() {
  const r = one(`select book_id, page_id, ads_token, app_secret from messenger_pages where ads_status = 'cho' and ads_token is not null limit 1`);
  if (!r) return null;
  run(`update messenger_pages set ads_status = 'dang_chay' where book_id = ?`, r.book_id);
  return { book_id: r.book_id, page_id: r.page_id, token: r.ads_token, secret: r.app_secret };
}

// Mã ngắn hạn đã đổi sang mã dài hạn (60 ngày): lưu thay (chỉ khi chủ sổ chưa dán mã khác)
export function saveAdsToken({ book_id: b, from, token }) {
  run(`update messenger_pages set ads_token = ? where book_id = ? and ads_token = ?`, token, b, from);
}

const AD_COLS = ['name', 'title', 'body', 'status', 'campaign_name', 'adset_name', 'objective', 'account_id', 'account_name', 'currency', 'image_url', 'post_id',
  'created_time', 'updated_time', 'spend', 'impressions', 'clicks', 'msg_starts'];
// Tiêu đề, ảnh, bài viết khách đã thấy khi bấm quảng cáo giữ nguyên nếu Meta không trả về
const KEEP_OLD = new Set(['title', 'body', 'image_url', 'post_id']);
export function adsApply({ book_id: b, ads = [], accounts = [] }) {
  const now = nowIso();
  const sets = AD_COLS.map((c) => (KEEP_OLD.has(c) ? `${c} = coalesce(excluded.${c}, ${c})` : `${c} = excluded.${c}`)).join(', ');
  for (const a of ads) {
    run(`insert into fb_ads (book_id, ad_id, ${AD_COLS.join(', ')}, from_meta, synced_at) values (?, ?, ${AD_COLS.map(() => '?').join(', ')}, 1, ?)
      on conflict (book_id, ad_id) do update set ${sets}, from_meta = 1, synced_at = excluded.synced_at`,
      b, String(a.ad_id), ...AD_COLS.map((c) => (a[c] === undefined ? null : a[c])), now);
  }
  run(`update messenger_pages set ads_status = 'xong', ads_note = ?, ads_at = ?, ads_count = ? where book_id = ?`,
    clip(accounts.length ? `Tài khoản quảng cáo: ${accounts.join(', ')}` : null, 500), now, ads.length, b);
}

export function adsFail({ book_id: b, note }) {
  run(`update messenger_pages set ads_status = 'loi', ads_note = ?, ads_at = ? where book_id = ?`, clip(note, 500), nowIso(), b);
}

// ---------- Kịch bản quảng cáo ----------
const scriptOut = (s) => { const { greeting, products, show_price, closing, steps, replies, flow, ...x } = s;
  return { ...x, active: !!s.active, natural: !!s.natural, keywords: json(s.keywords, null) || [], ...flowOf(s) }; };
// Người trong sổ xem được Messenger (chọn người phụ trách khách)
function messengerMembers(b) {
  return all(`select u.id, coalesce(nullif(m.display_name, ''), nullif(u.name, ''), u.email) as name from book_members m join users u on u.id = m.user_id
    where m.book_id = ? and u.status = 'active' order by name`, b).filter((u) => memberCan(b, u.id, 'xem_messenger'));
}

// Ảnh trong chuỗi tin: mã ảnh → {id, src} để màn soạn kịch bản hiện ảnh
function withImages(book, steps) {
  return steps.map((st) => (st.type !== 'image' ? st : { ...st, images: st.images.map((id) => {
    const r = one(`select mime, data from fb_script_images where book_id = ? and id = ?`, book, id);
    return { id, src: r ? `data:${r.mime};base64,${r.data}` : null };
  }) }));
}

export function fb_scripts(p) {
  const b = p.book_id;
  requirePerm(b, 'xem_messenger');
  const scripts = all(`select s.*, (select count(*) from fb_leads l where l.book_id = s.book_id and l.ad_id = s.ad_id) as leads
    from fb_ad_scripts s where s.book_id = ? order by s.updated_at desc`, b).map(scriptOut);
  // Mọi quảng cáo đã biết (kéo từ Meta hoặc khách đã bấm) + quảng cáo chỉ có trong kịch bản; kèm số khách và kịch bản đang gắn
  const leadsBy = new Map(all(`select ad_id, count(*) as n, max(first_at) as last_at from fb_leads where book_id = ? and ad_id is not null group by ad_id`, b)
    .map((r) => [r.ad_id, r]));
  const scriptBy = new Map(scripts.map((s) => [s.ad_id, s]));
  const ads = all(`select * from fb_ads where book_id = ?`, b).map(adOut);
  for (const s of scripts) if (!ownScript(s.ad_id) && !ads.some((a) => a.ad_id === s.ad_id)) ads.push({ ad_id: s.ad_id, name: null, title: null, from_meta: false });
  for (const a of ads) {
    const s = scriptBy.get(a.ad_id); const l = leadsBy.get(a.ad_id);
    Object.assign(a, { leads: l?.n || 0, last_lead_at: l?.last_at || null, script: s ? { id: s.id, name: s.name, active: s.active } : null });
  }
  const live = (a) => (a.status === 'ACTIVE' ? 0 : a.status && a.status !== 'ARCHIVED' && a.status !== 'DELETED' ? 1 : 2);
  ads.sort((x, y) => live(x) - live(y) || y.leads - x.leads || String(y.created_time || y.seen_at || '').localeCompare(String(x.created_time || x.seen_at || '')));
  const page = one(`select mode from messenger_pages where book_id = ?`, b);
  const ps = scriptBy.get(PAGE_SCRIPT); const aw = scriptBy.get(AWAY_SCRIPT); const ice = scriptBy.get(ICE_SCRIPT);
  // Số lần mỗi kịch bản đã gửi trong 7 ngày (bước đầu + các bước khách bấm nút) và lần gần nhất
  const runs = new Map();
  for (const r of all(`select kind, ref, created_at from fb_outbox where book_id = ? and status = 'da_gui' and kind in ('script', 'faq') and created_at > ?`, b, new Date(Date.now() - 7 * 86400e3).toISOString())) {
    const id = String(r.ref || '').split(':')[0]; const x = runs.get(id) || { n: 0, last: null };
    x.n++; if (!x.last || r.created_at > x.last) x.last = r.created_at;
    runs.set(id, x);
  }
  const brief = (s) => s && { id: s.id, name: s.name, active: s.active, runs: runs.get(s.id)?.n || 0, last_run: runs.get(s.id)?.last || null };
  const pg = one(`select assign_to, ice_status, ice_note, ice_at from messenger_pages where book_id = ?`, b);
  return { scripts, ads, page_script: brief(ps),
    away_script: aw ? { ...brief(aw), hours: aw.hours || DEFAULT_HOURS } : null,
    ice_script: ice ? { ...brief(ice), questions: (flowOf(ice).nodes[0]?.buttons || []).map((x) => x.q).filter(Boolean) } : null,
    ice_sync: { status: pg?.ice_status || null, note: pg?.ice_note || null, at: pg?.ice_at || null },
    keyword_scripts: scripts.filter((s) => KW_SCRIPT.test(s.ad_id)).sort((x, y) => x.created_at.localeCompare(y.created_at)).map((s) => ({ ...brief(s), keywords: s.keywords })),
    ad_runs: scripts.filter((s) => !ownScript(s.ad_id)).reduce((n, s) => n + (runs.get(s.id)?.n || 0), 0),
    assign_to: pg?.assign_to || null, members: messengerMembers(b), ai: aiSummary(b),
    ads_sync: adsState(b), mode: page?.mode || 'tat', can_edit: can(b, 'kich_ban_messenger'),
    can_sync: can(b, 'messenger') || can(b, 'kich_ban_messenger') };
}

// Một kịch bản kèm ảnh (màn soạn kịch bản)
export function fb_script_get(p) {
  const b = p.book_id;
  requirePerm(b, 'xem_messenger');
  const s = one(`select * from fb_ad_scripts where id = ? and book_id = ?`, String(p.id ?? ''), b);
  if (!s) fail('Không tìm thấy kịch bản');
  const x = scriptOut(s);
  return { ...x, nodes: x.nodes.map((n) => ({ ...n, steps: withImages(b, n.steps) })) };
}

// Ảnh gửi lên: {id} ảnh đã có của kịch bản, {src: data URL} ảnh mới (lưu vào fb_script_images)
function keepImage(b, scriptId, im, used) {
  const id = typeof im === 'string' ? im : im?.id ? String(im.id) : null;
  if (id && one(`select 1 from fb_script_images where book_id = ? and script_id = ? and id = ?`, b, scriptId, id)) { used.add(id); return id; }
  const m = DATA_URL.exec(String(im?.src || ''));
  if (!m) fail(id ? 'Có ảnh không còn trong kịch bản, chọn lại ảnh' : 'Ảnh phải là JPG, PNG, WEBP hoặc GIF');
  if (m[2].length > IMG_MAX) fail('Ảnh quá lớn (tối đa khoảng 6 MB)');
  const nid = uuid();
  insert('fb_script_images', { id: nid, book_id: b, script_id: scriptId, mime: m[1], data: m[2], created_at: nowIso() });
  used.add(nid);
  return nid;
}

function cleanSteps(b, scriptId, list, label, max, used) {
  const steps = Array.isArray(list) ? list : [];
  if (!steps.length) fail(`${label}: cần ít nhất một tin`);
  if (steps.length > max) fail(`${label}: tối đa ${max} tin`);
  return steps.map((s, i) => {
    const at = `${label}, tin ${i + 1}`;
    const delay = Number(s?.delay ?? 0);
    if (!Number.isFinite(delay) || delay < 0 || delay > MAX_DELAY) fail(`${at}: thời gian chờ 0–${MAX_DELAY} giây`);
    if (s?.type === 'image') {
      const imgs = Array.isArray(s.images) ? s.images : [];
      if (!imgs.length || imgs.length > MAX_IMAGES) fail(`${at}: cần 1–${MAX_IMAGES} ảnh`);
      return { type: 'image', delay: Math.round(delay), images: imgs.map((im) => keepImage(b, scriptId, im, used)) };
    }
    const text = str(s?.text);
    if (!text || text.length > TEXT_MAX) fail(`${at}: nội dung cần 1–2.000 ký tự`);
    return { type: 'text', delay: Math.round(delay), text };
  });
}

// Các bước của kịch bản; gửi kiểu cũ (steps + replies) thì đổi thành bước đầu + mỗi câu hỏi một bước
// ice: câu hỏi thường gặp, bước đầu chỉ chứa các câu hỏi (không gửi tin nào), mỗi câu tối đa 80 ký tự
function cleanNodes(b, sid, p, used, { ice = false } = {}) {
  const raw = Array.isArray(p.nodes) ? p.nodes
    : legacyNodes(p.steps, (Array.isArray(p.replies) ? p.replies : []).filter((r) => str(r?.q) || r?.steps?.length).map(replyOf));
  if (!raw.length) fail('Kịch bản cần ít nhất một bước');
  if (raw.length > MAX_NODES) fail(`Tối đa ${MAX_NODES} bước trong một kịch bản`);
  const ids = raw.map((n) => str(n?.id));
  ids.forEach((x, i) => { if (!NODE_ID.test(x) || ids.indexOf(x) !== i) fail(`Bước ${i + 1}: mã bước không hợp lệ hoặc trùng`); });
  return raw.map((n, i) => {
    const title = str(n.title) || (i === 0 ? 'Bắt đầu' : `Bước ${i + 1}`);
    if (title.length > 60) fail(`Tên bước tối đa 60 ký tự: "${title}"`);
    const label = i === 0 ? 'Bước đầu' : `Bước "${title}"`;
    const first = ice && i === 0;
    const steps = first && !(Array.isArray(n.steps) && n.steps.length) ? [] : cleanSteps(b, sid, n.steps, label, i === 0 ? MAX_STEPS : MAX_REPLY_STEPS, used);
    const qMax = first ? ICE_LEN : QR_TITLE;
    const ask = n.ask === 'phone' ? 'phone' : null;
    const buttons = (Array.isArray(n.buttons) ? n.buttons : []).filter((x) => str(x?.q) || x?.to).map((x) => {
      const q = str(x.q);
      if (!q || q.length > qMax) fail(first ? `Câu hỏi cần 1–${ICE_LEN} ký tự: "${q}"` : `${label}: chữ trên nút cần 1–${QR_TITLE} ký tự (Messenger cắt nút dài hơn): "${q}"`);
      if (!ids.includes(str(x.to))) fail(`${label}: nút "${q}" chưa chọn bước tiếp theo`);
      return { q, to: str(x.to) };
    });
    if (buttons.length > MAX_REPLIES) fail(`${label}: tối đa ${MAX_REPLIES} nút`);
    const after = ask && n.after ? str(n.after) : null;
    if (after && !ids.includes(after)) fail(`${label}: bước gửi sau khi khách để lại SĐT không còn`);
    return { id: ids[i], title, steps, buttons, ask, after };
  });
}

export function fb_script_save(p) {
  const b = p.book_id;
  requirePerm(b, 'kich_ban_messenger');
  const id = p.id ? String(p.id) : null;
  const ex = id ? one(`select * from fb_ad_scripts where id = ? and book_id = ?`, id, b) : null;
  if (id && !ex) fail('Không tìm thấy kịch bản');
  const sid = id || uuid();
  // Kịch bản từ khóa mới: giao diện gửi "kw:new", máy chủ đặt mã theo mã kịch bản
  const adId = str(p.ad_id) === 'kw:new' ? (ex?.ad_id && KW_SCRIPT.test(ex.ad_id) ? ex.ad_id : `kw:${sid}`) : str(p.ad_id);
  if (!ownScript(adId) && !/^\d{5,25}$/.test(adId)) fail('Mã quảng cáo (Ad ID) chỉ gồm chữ số, xem trong Trình quản lý quảng cáo');
  if (one(`select 1 from fb_ad_scripts where book_id = ? and ad_id = ? and id is not ?`, b, adId, id)) fail(adId === PAGE_SCRIPT ? 'Đã có tin trả lời tự động cho khách nhắn thẳng vào Page' : adId === AWAY_SCRIPT ? 'Đã có tin nhắn ngoài giờ' : adId === ICE_SCRIPT ? 'Đã có câu hỏi thường gặp' : 'Quảng cáo này đã có kịch bản khác');
  const keywords = KW_SCRIPT.test(adId) ? cleanKeywords(p.keywords) : null;
  const hours = adId === AWAY_SCRIPT ? str(p.hours) || DEFAULT_HOURS : null;
  if (hours && (!HOURS.test(hours) || hours.slice(0, 5) === hours.slice(6))) fail('Giờ làm việc cần dạng 08:00-21:00, giờ bắt đầu khác giờ kết thúc');
  const name = str(p.name);
  if (!name || name.length > 100) fail('Tên kịch bản cần 1–100 ký tự');
  const used = new Set();
  const nodes = cleanNodes(b, sid, p, used, { ice: adId === ICE_SCRIPT });
  if (adId === ICE_SCRIPT) {
    const qs = nodes[0].buttons;
    if (!qs.length) fail('Thêm ít nhất một câu hỏi thường gặp');
    if (qs.length > MAX_ICE) fail(`Meta cho tối đa ${MAX_ICE} câu hỏi thường gặp`);
    if (qs.some((x) => x.q.length > ICE_LEN)) fail(`Mỗi câu hỏi thường gặp tối đa ${ICE_LEN} ký tự`);
  }
  const now = nowIso();
  const first = nodes.flatMap((n) => n.steps).find((s) => s.type === 'text');
  const row = { ad_id: adId, name, active: p.active === false ? 0 : 1, natural: p.natural === false ? 0 : 1, hours, keywords: keywords && JSON.stringify(keywords), flow: JSON.stringify({ nodes }), steps: null, replies: '[]',
    greeting: first?.text || '', products: '[]', closing: null, updated_at: now };
  if (ex) update('fb_ad_scripts', { id }, row);
  else insert('fb_ad_scripts', { id: sid, book_id: b, ...row, created_at: now });
  // Ảnh bỏ khỏi kịch bản: xóa luôn (cả mã ảnh đã tải lên Meta)
  const gone = `select id from fb_script_images where book_id = ? and script_id = ? and id not in (select value from json_each(?))`;
  const keep = JSON.stringify([...used]);
  run(`delete from fb_attachments where book_id = ? and k in (select 'kb:' || id from (${gone}))`, b, b, sid, keep);
  run(`delete from fb_script_images where id in (${gone})`, b, sid, keep);
  if (adId === ICE_SCRIPT || ex?.ad_id === ICE_SCRIPT) icePush(b);
  return fb_scripts(p);
}

// Từ khóa: bỏ trùng (không dấu), 1–30 từ khóa, mỗi từ khóa tối đa 60 ký tự
function cleanKeywords(list) {
  const seen = new Set(); const out = [];
  for (const k of Array.isArray(list) ? list : []) {
    const w = str(k).replace(/\s+/g, ' ');
    if (!w) continue;
    if (w.length > KW_LEN) fail(`Từ khóa “${w.slice(0, 20)}…” dài quá ${KW_LEN} ký tự`);
    const f = words(w).trim();
    if (!f) fail(`Từ khóa “${w}” cần có chữ hoặc số`);
    if (!seen.has(f)) { seen.add(f); out.push(w); }
  }
  if (!out.length) fail('Thêm ít nhất một từ khóa');
  if (out.length > MAX_KEYWORDS) fail(`Tối đa ${MAX_KEYWORDS} từ khóa mỗi mục`);
  return out;
}

// Bật / tắt nhanh một mục tự động hóa (công tắc trong danh sách)
export function fb_script_active(p) {
  const b = p.book_id;
  requirePerm(b, 'kich_ban_messenger');
  const s = one(`select id, ad_id from fb_ad_scripts where id = ? and book_id = ?`, String(p.id ?? ''), b);
  if (!s) fail('Không tìm thấy kịch bản');
  update('fb_ad_scripts', { id: s.id }, { active: p.active ? 1 : 0, updated_at: nowIso() });
  if (s.ad_id === ICE_SCRIPT) icePush(b);
  return fb_scripts(p);
}

// Giao khách mới cho một người phụ trách (null = không giao)
export function fb_assign_save(p) {
  const b = p.book_id;
  requirePerm(b, 'kich_ban_messenger');
  const uid = p.user_id ? String(p.user_id) : null;
  if (uid && !messengerMembers(b).some((u) => u.id === uid)) fail('Người này chưa được xem Messenger trong sổ');
  pageRow(b);
  run(`update messenger_pages set assign_to = ? where book_id = ?`, uid, b);
  return fb_scripts(p);
}

// ---------- Câu hỏi thường gặp lên Meta (services/messenger.js đẩy Messenger Profile ice_breakers) ----------
function icePush(b) { run(`update messenger_pages set ice_status = 'cho', ice_note = null where book_id = ?`, b); }
export function iceTake() {
  const r = one(`select book_id, page_token from messenger_pages where ice_status = 'cho' limit 1`);
  if (!r) return null;
  if (!r.page_token) { iceDone({ book_id: r.book_id, ok: false, note: 'Chưa có mã truy cập Page' }); return iceTake(); }
  run(`update messenger_pages set ice_status = 'dang_gui' where book_id = ?`, r.book_id);
  const sc = one(`select * from fb_ad_scripts where book_id = ? and ad_id = ? and active = 1`, r.book_id, ICE_SCRIPT);
  const start = sc && flowOf(sc).nodes[0];
  const items = !start ? [] : start.buttons.map((x, i) => ({ question: x.q, payload: `faq:${sc.id}:${start.id}:${i}`, ok: !!(x.q && x.to) })).filter((x) => x.ok)
    .slice(0, MAX_ICE).map(({ question, payload }) => ({ question, payload }));
  return { book_id: r.book_id, token: r.page_token, items };
}
export function iceDone({ book_id, ok, note }) {
  run(`update messenger_pages set ice_status = ?, ice_note = ?, ice_at = ? where book_id = ?`, ok ? 'xong' : 'loi', note ? clip(note, 300) : null, nowIso(), book_id);
}

export function fb_script_delete(p) {
  const b = p.book_id;
  requirePerm(b, 'kich_ban_messenger');
  const id = String(p.id ?? '');
  const was = one(`select ad_id from fb_ad_scripts where id = ? and book_id = ?`, id, b);
  if (!run(`delete from fb_ad_scripts where id = ? and book_id = ?`, id, b).changes) fail('Không tìm thấy kịch bản');
  if (was?.ad_id === ICE_SCRIPT) icePush(b);
  run(`delete from fb_attachments where book_id = ? and k in (select 'kb:' || id from fb_script_images where book_id = ? and script_id = ?)`, b, b, id);
  run(`delete from fb_script_images where book_id = ? and script_id = ?`, b, id);
  return fb_scripts(p);
}

// ---------- Đồng bộ hội thoại cũ của Page (services/messenger.js kéo qua Graph API, đây ghi vào sổ) ----------
// Bấm lần nữa sau khi xong = kéo lại từ đầu (tin đã có bỏ qua theo mã tin); sau lỗi = chạy tiếp từ trang đang dở.
export function fb_sync_start(p) {
  const b = p.book_id;
  requirePerm(b, 'messenger');
  const r = pageRow(b);
  if (!r.page_id || !r.page_token) fail('Chưa nối Page Facebook (Thiết lập → Messenger)');
  if (r.sync_status !== 'cho' && r.sync_status !== 'dang_chay') {
    const resume = r.sync_status === 'loi';
    run(`update messenger_pages set sync_status = 'cho', sync_note = null, sync_next_at = null, sync_at = ?, sync_cursor = ?, sync_count = ? where book_id = ?`,
      nowIso(), resume ? r.sync_cursor : null, resume ? r.sync_count : 0, b);
  }
  return syncState(b);
}

// Chủ sổ dán mã truy cập người dùng thay vì mã Page: máy gửi đổi sang mã Page rồi lưu lại (chỉ thay khi mã cũ chưa bị sửa)
export function savePageToken({ book_id: b, from, token }) {
  run(`update messenger_pages set page_token = ?, updated_at = ? where book_id = ? and page_token = ?`, token, nowIso(), b, from);
}

export function syncTake() {
  const r = one(`select book_id, page_id, page_token, app_secret, sync_cursor from messenger_pages where sync_status = 'cho' and page_id is not null and page_token is not null
    and (sync_next_at is null or sync_next_at <= ?) order by sync_at limit 1`, nowIso());
  if (!r) return null;
  run(`update messenger_pages set sync_status = 'dang_chay', sync_next_at = null where book_id = ?`, r.book_id);
  return { book_id: r.book_id, page_id: r.page_id, token: r.page_token, secret: r.app_secret, cursor: r.sync_cursor };
}
export const syncNextAt = () => one(`select min(coalesce(sync_next_at, '')) as t, count(*) as n from messenger_pages where sync_status = 'cho'`);

// Tin chép từ nhật ký webhook cũ (mã 'ev:…', không có mã tin của Meta) trùng với tin vừa kéo về (cùng chiều, cùng nội dung, lệch dưới 2 phút):
// giữ bản kéo về, mang theo ai gửi (trả lời tự động / sổ gửi / nhân viên) của bản cũ, bỏ bản cũ
function dropCopiedDuplicates(b, psid) {
  for (const e of all(`select id, dir, who, text, created_at from fb_messages where book_id = ? and psid = ? and mid like 'ev:%'`, b, psid)) {
    const s = one(`select id from fb_messages where book_id = ? and psid = ? and source = 'dong_bo' and dir = ? and coalesce(text, '') = coalesce(?, '')
      and abs(julianday(created_at) - julianday(?)) * 86400 < 120 limit 1`, b, psid, e.dir, e.text, e.created_at);
    if (!s) continue;
    if (e.dir === 'out' && e.who) run(`update fb_messages set who = ? where id = ?`, e.who, s.id);
    run(`delete from fb_messages where id = ?`, e.id);
  }
}

// Gộp tin của một khách vào hồ sơ khách Messenger: lần đầu / cuối nhắn, lần Page trả lời cuối, số tin, SĐT, tên
function mergeLead(page, psid, name) {
  const b = page.book_id;
  dropCopiedDuplicates(b, psid);
  const a = one(`select min(created_at) as first, max(case when dir = 'in' then created_at end) as lin,
    max(case when dir = 'out' and coalesce(who, '') not in ('so', 'tu_dong') then created_at end) as lout, sum(dir = 'in') as nin
    from fb_messages where book_id = ? and psid = ?`, b, psid);
  if (!a?.first) return;
  const lastIn = one(`select text from fb_messages where book_id = ? and psid = ? and dir = 'in' order by created_at desc, id desc limit 1`, b, psid);
  const phone = all(`select text from fb_messages where book_id = ? and psid = ? and dir = 'in' order by created_at`, b, psid).map((m) => findPhone(m.text)).find(Boolean) || null;
  const now = nowIso();
  const l = getLead(b, psid);
  if (!l) {
    insert('fb_leads', { id: uuid(), book_id: b, page_id: page.page_id, psid, name: clip(name, 120), status: a.lout ? 'da_tu_van' : 'moi', phone,
      first_at: a.first, last_in_at: a.lin, last_out_at: a.lout, last_text: clip(lastIn?.text, 500), in_count: a.nin || 0, updated_at: now });
    return;
  }
  const max = (x, y) => (!x ? y : !y ? x : x > y ? x : y);
  update('fb_leads', { id: l.id }, {
    name: l.name || clip(name, 120), phone: l.phone || phone, first_at: a.first < l.first_at ? a.first : l.first_at,
    last_in_at: max(l.last_in_at, a.lin), last_out_at: max(l.last_out_at, a.lout), in_count: Math.max(l.in_count, a.nin || 0),
    last_text: (a.lin && (!l.last_in_at || a.lin >= l.last_in_at) ? clip(lastIn?.text, 500) : l.last_text) || l.last_text, updated_at: now });
}

// Một trang hội thoại đã kéo về: [{ psid, name, messages: [{ mid, from, text, at }] }]
export function syncApply({ book_id: b, convs = [], cursor = null, done = false }) {
  const page = one(`select * from messenger_pages where book_id = ?`, b);
  if (!page) return;
  for (const c of convs) {
    for (const m of c.messages) {
      const out = String(m.from) === String(page.page_id);
      saveMsg(b, c.psid, { mid: m.mid, dir: out ? 'out' : 'in', who: out ? 'page' : 'khach', text: m.text, at: m.at, source: 'dong_bo', atts: m.atts || null });
    }
    mergeLead(page, c.psid, c.name);
  }
  // Kéo hết: dọn cả các khách đã kéo ở lượt trước mà còn bản chép từ nhật ký cũ trùng tin kéo về
  if (done) for (const r of all(`select distinct psid from fb_messages where book_id = ? and mid like 'ev:%'`, b)) dropCopiedDuplicates(b, r.psid);
  run(`update messenger_pages set sync_cursor = ?, sync_count = sync_count + ?, sync_status = ?, sync_at = ? where book_id = ?`,
    cursor, convs.length, done ? 'xong' : 'dang_chay', nowIso(), b);
}

// Meta giới hạn số lần gọi → tự chạy tiếp sau 15 phút; lỗi khác → dừng, bấm đồng bộ lại để chạy tiếp từ chỗ dở
export function syncFail({ book_id: b, note, retry }) {
  const next = retry ? new Date(Date.now() + 15 * 60e3).toISOString() : null;
  run(`update messenger_pages set sync_status = ?, sync_note = ?, sync_next_at = ?, sync_at = ? where book_id = ?`,
    retry ? 'cho' : 'loi', clip(retry ? `Meta tạm giới hạn số lần đọc, sổ tự chạy tiếp sau 15 phút (${note})` : note, 500), next, nowIso(), b);
}

// ---------- Phân tích tin nhắn ----------
const VN_MS = 7 * 3600e3;
const vnDate = (iso) => new Date(Date.parse(iso) + VN_MS);
const median = (xs) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); const h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };

export function fb_stats(p) {
  const b = p.book_id;
  requirePerm(b, 'xem_messenger');
  const days = [7, 30, 90, 365].includes(Number(p.days)) ? Number(p.days) : 30;
  const now = Date.now();
  const since = new Date(now - days * 864e5).toISOString();
  const msgs = all(`select psid, dir, who, created_at from fb_messages where book_id = ? and created_at >= ? order by psid, created_at, id`, b, since);
  const leads = all(`select l.status, l.ad_id, l.ad_title, s.name as script_name, a.name as ad_name, a.image_url as ad_image, a.campaign_name as ad_campaign,
    l.first_at, l.last_in_at, l.last_out_at
    from fb_leads l left join fb_ad_scripts s on s.book_id = l.book_id and s.ad_id = l.ad_id left join fb_ads a on a.book_id = l.book_id and a.ad_id = l.ad_id
    where l.book_id = ?`, b);

  // Theo ngày (giờ Việt Nam): tin khách, tin Page, khách mới
  const series = [];
  const idx = new Map();
  for (let i = days - 1; i >= 0; i--) {
    const d = vnDate(new Date(now - i * 864e5).toISOString()).toISOString().slice(0, 10);
    idx.set(d, series.length); series.push({ d, in: 0, out: 0, new: 0 });
  }
  const heat = Array.from({ length: 7 }, () => Array(24).fill(0));   // [thứ 0=CN..6][giờ] tin khách
  const rts = []; const asked = new Set(); const answered = new Set();
  let msgsIn = 0; let msgsOut = 0; let pend = null; let prevPsid = null;
  for (const m of msgs) {
    if (m.psid !== prevPsid) { pend = null; prevPsid = m.psid; }
    const t = Date.parse(m.created_at); const v = vnDate(m.created_at);
    const day = series[idx.get(v.toISOString().slice(0, 10))];
    if (m.dir === 'in') {
      msgsIn++; if (day) day.in++;
      heat[v.getUTCDay()][v.getUTCHours()]++;
      asked.add(m.psid);
      if (pend == null) pend = t;
    } else {
      msgsOut++; if (day) day.out++;
      // Tin sổ / Meta tự gửi, hoặc tin Page cũ chỉ vài giây sau tin khách (trả lời tự động), không tính là người trả lời
      const auto = m.who === 'so' || m.who === 'tu_dong' || (m.who === 'page' && pend != null && t - pend < AUTO_REPLY_MS);
      if (!auto && pend != null) { rts.push((t - pend) / 60e3); answered.add(m.psid); pend = null; }
    }
  }
  const fresh = leads.filter((l) => l.first_at >= since);
  for (const l of fresh) { const day = series[idx.get(vnDate(l.first_at).toISOString().slice(0, 10))]; if (day) day.new++; }
  const status = Object.fromEntries(LEAD_STATUSES.map((s) => [s, 0]));
  for (const l of fresh) status[l.status]++;
  const byAd = new Map();
  for (const l of fresh) {
    const k = l.ad_id || '';
    const a = byAd.get(k) || { ad_id: l.ad_id || null, title: l.ad_name || l.ad_title || l.script_name || (l.ad_id ? `Quảng cáo ${l.ad_id}` : 'Nhắn trực tiếp vào Page'),
      image_url: l.ad_image || null, campaign_name: l.ad_campaign || null, n: 0, tiem_nang: 0, chot_don: 0 };
    a.n++; if (l.status === 'tiem_nang') a.tiem_nang++; if (l.status === 'chot_don') a.chot_don++;
    byAd.set(k, a);
  }
  const wait = leads.filter(waiting);
  return {
    days,
    kpi: {
      new_leads: fresh.length, active: asked.size, msgs_in: msgsIn, msgs_out: msgsOut,
      waiting: wait.length, waiting_24h: wait.filter((l) => now - Date.parse(l.last_in_at) < WINDOW_MS).length,
      reply_rate: asked.size ? answered.size / asked.size : null,
      median_rt: median(rts), within_15: rts.length ? rts.filter((x) => x <= 15).length / rts.length : null, responses: rts.length,
      chot_don: status.chot_don,
    },
    series, heat, status, ads: [...byAd.values()].sort((x, y) => y.n - x.n).slice(0, 12),
  };
}
