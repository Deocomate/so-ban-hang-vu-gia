// Facebook Messenger: chủ sổ nối Page của sổ (Page ID, mã truy cập Page, khóa bí mật ứng dụng Meta), máy chủ nhận tin qua webhook
// (/api/hooks/messenger), ghi nhật ký và — ở chế độ thử — chỉ trả lời tin bắt đầu bằng từ khóa thử để khách thật không bị làm phiền.
// Mã truy cập Page và khóa bí mật chỉ được ghi, không bao giờ trả về trình duyệt.
import crypto from 'node:crypto';
import { fail, one, all, run, nowIso } from '../lib/context.js';
import { requirePerm } from './access.js';

const KEEP_EVENTS = 3000;
const MODES = ['tat', 'thu'];
const newVerifyToken = () => crypto.randomBytes(24).toString('base64url');
const clip = (s, n) => (s == null ? null : String(s).slice(0, n));

function pageRow(book) {
  const r = one(`select * from messenger_pages where book_id = ?`, book);
  if (r) return r;
  run(`insert into messenger_pages (book_id, verify_token, updated_at) values (?, ?, ?)`, book, newVerifyToken(), nowIso());
  return one(`select * from messenger_pages where book_id = ?`, book);
}

// ---------- Chủ sổ ----------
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
  const pageId = p.page_id === undefined ? r.page_id : String(p.page_id ?? '').trim() || null;
  if (pageId && !/^\d{5,25}$/.test(pageId)) fail('Page ID chỉ gồm chữ số');
  if (pageId && one(`select 1 from messenger_pages where page_id = ? and book_id <> ?`, pageId, b)) fail('Page này đã nối với một sổ khác');
  const mode = p.mode ?? r.mode;
  if (!MODES.includes(mode)) fail('Chế độ không hợp lệ');
  const keyword = p.test_keyword === undefined ? r.test_keyword : String(p.test_keyword ?? '').trim();
  if (!keyword || keyword.length > 30) fail('Từ khóa thử cần 1–30 ký tự');
  const pageToken = String(p.page_token ?? '').trim() || r.page_token;
  const appSecret = String(p.app_secret ?? '').trim() || r.app_secret;
  if (mode !== 'tat' && (!pageId || !pageToken || !appSecret)) fail('Cần đủ Page ID, mã truy cập Page và khóa bí mật ứng dụng trước khi bật chế độ thử');
  run(`update messenger_pages set page_id = ?, page_token = ?, app_secret = ?, mode = ?, test_keyword = ?, verify_token = ?, updated_at = ? where book_id = ?`,
    pageId, pageToken, appSecret, mode, keyword, p.new_verify_token ? newVerifyToken() : r.verify_token, nowIso(), b);
  return messenger_settings(p);
}

// ---------- Webhook (máy chủ gọi, không có người dùng) ----------
export const messengerVerify = (token) => !!one(`select 1 from messenger_pages where verify_token = ?`, String(token));

function logEvent(e) {
  const r = run(`insert into messenger_events (book_id, page_id, received_at, kind, sender_id, text, result, note, payload) values (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    e.book_id ?? null, e.page_id ?? null, nowIso(), e.kind, e.sender_id ?? null, clip(e.text, 2000), e.result, clip(e.note, 500), e.payload ?? null);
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

// Ghi nhật ký từng tin; trả về các tin cần trả lời (gửi sau khi đã phản hồi 200 cho Meta). Chữ ký sai → 403, không ghi gì.
export function messengerIngest({ raw, signature }) {
  let body;
  try { body = JSON.parse(raw); } catch { return { status: 400, body: { error: 'bad json' }, jobs: [] }; }
  if (body?.object !== 'page' || !Array.isArray(body.entry)) return { status: 200, body: { ok: true, ignored: true }, jobs: [] };
  const jobs = [];
  for (const entry of body.entry) {
    const pageId = String(entry?.id ?? '');
    const page = pageId ? one(`select * from messenger_pages where page_id = ?`, pageId) : null;
    if (!page) { logEvent({ page_id: pageId || null, kind: 'khac', result: 'khong_ro_page', note: 'Page chưa nối với sổ nào', payload: JSON.stringify(entry).slice(0, 4000) }); continue; }
    if (!signatureOk(page.app_secret, raw, signature)) return { status: 403, body: { error: 'bad signature' }, jobs: [] };
    for (const m of entry.messaging || []) {
      const base = { book_id: page.book_id, page_id: pageId, payload: JSON.stringify(m).slice(0, 4000) };
      if (m.message?.is_echo) {
        logEvent({ ...base, kind: 'tin_page', sender_id: m.recipient?.id, text: describe(m.message), result: 'da_ghi', note: m.message.app_id ? `app ${m.message.app_id}` : null });
      } else if (m.message) {
        const text = describe(m.message);
        const isTest = page.mode === 'thu' && typeof m.message.text === 'string'
          && m.message.text.trim().toLowerCase().startsWith(page.test_keyword.toLowerCase());
        const id = logEvent({ ...base, kind: 'tin_khach', sender_id: m.sender?.id, text, result: isTest ? 'dang_tra_loi' : 'da_ghi' });
        if (isTest && m.sender?.id) jobs.push({ event_id: id, page_token: page.page_token, recipient: String(m.sender.id) });
      } else if (m.postback) {
        logEvent({ ...base, kind: 'khac', sender_id: m.sender?.id, text: m.postback.title || m.postback.payload, result: 'da_ghi', note: 'postback' });
      }
      // delivery / read: bỏ qua, không ghi
    }
  }
  return { status: 200, body: { ok: true }, jobs };
}

export function messengerReplyDone({ event_id, ok, note }) {
  run(`update messenger_events set result = ?, note = ? where id = ?`, ok ? 'da_tra_loi' : 'loi', clip(note, 500), event_id);
}

export function testReplyText(now = new Date()) {
  const t = now.toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' });
  return `Gốm Vũ Gia đã nhận tin nhắn thử lúc ${t}. Đây là tin trả lời tự động của chế độ thử kết nối Messenger.`;
}
