// Webhook Facebook Messenger: https://<tên-miền>/api/hooks/messenger
//   GET  — Meta xác minh địa chỉ (hub.verify_token phải khớp mã xác minh của một sổ, xem Thiết lập → Messenger)
//   POST — tin nhắn của Page (chữ ký X-Hub-Signature-256 bằng khóa bí mật ứng dụng); trả 200 ngay rồi mới gửi tin trả lời
// Gửi tin: lấy việc trong hàng đợi fb_outbox (kịch bản quảng cáo, câu trả lời gợi ý, tin thử, đọc tên khách), gửi lần lượt qua Graph API.
import { callService } from '../domain/rpc.js';
import { messengerIngest, messengerVerify, outboxTake, outboxDone, BOT_META, syncTake, syncApply, syncFail, syncNextAt, savePageToken } from '../domain/messenger.js';

const GRAPH = 'https://graph.facebook.com/v23.0';

export function messengerVerifyHook(url) {
  const q = url.searchParams;
  const token = q.get('hub.verify_token'); const challenge = q.get('hub.challenge');
  if (q.get('hub.mode') === 'subscribe' && token && challenge && callService(messengerVerify, token)) return [200, challenge];
  return [403, 'forbidden'];
}

export function messengerWebhook(headers, raw) {
  const r = callService(messengerIngest, { raw, signature: headers['x-hub-signature-256'] });
  if (r.status === 200) flushMessengerSoon();
  return [r.status, r.body];
}

// ---------- Hàng đợi ----------
let flushing = null; let again = false;
export function flushMessengerSoon() {
  if (flushing) { again = true; return flushing; }
  flushing = (async () => {
    await null;   // chạy sau khi đã gán flushing (không thì finally xóa trước khi gán)
    try {
      do {
        again = false;
        for (;;) {
          const jobs = callService(outboxTake, { limit: 10 });
          if (!jobs.length) break;
          for (const j of jobs) await runJob(j);
        }
      } while (again);
    } catch (e) { console.error(new Date().toISOString(), 'messenger outbox', e); }
    finally { flushing = null; }
  })();
  syncMessengerSoon();
  return flushing;
}
// Kiểm thử chờ hàng đợi gửi xong
export async function repliesSettled() { while (flushing) await flushing; }

// Mã đã lưu là mã người dùng (/me không phải Page): đổi sang mã người dùng dài hạn (cần khóa bí mật ứng dụng), rồi lấy mã của Page đã nối
// trong danh sách Page của người đó (mã Page lấy từ mã người dùng dài hạn không hết hạn) và lưu lại thay mã cũ.
const tokenOk = new Map();
async function pageToken(bookId, pageId, token, secret) {
  if (tokenOk.has(token)) return tokenOk.get(token);
  let t = token;
  try {
    const me = await graph('/me?fields=id', { token, method: 'GET' });
    if (me.id && String(me.id) !== String(pageId)) {
      let user = token;
      if (secret) {
        try {
          const app = await graph('/app?fields=id', { token, method: 'GET' });
          const q = new URLSearchParams({ grant_type: 'fb_exchange_token', client_id: app.id, client_secret: secret, fb_exchange_token: token });
          user = (await graph(`/oauth/access_token?${q}`, { token, method: 'GET' })).access_token || token;
        } catch { /* giữ mã ngắn hạn */ }
      }
      const acc = await graph('/me/accounts?fields=id,access_token&limit=200', { token: user, method: 'GET' });
      const p = (acc.data || []).find((x) => String(x.id) === String(pageId));
      if (p?.access_token) { t = p.access_token; callService(savePageToken, { book_id: bookId, from: token, token: t }); tokenOk.set(t, t); }
    }
  } catch { /* để lần gọi thật báo lỗi */ }
  tokenOk.set(token, t);
  return t;
}

async function runJob(j) {
  const attachments = []; let name = null;
  try {
    if (j.page_id) j.token = await pageToken(j.book_id, j.page_id, j.token, j.secret);
    for (const s of j.steps) {
      if (s.profile) { name = await fetchName(j.token, j.psid); continue; }
      if (s.image) {
        let id = s.image.attachment_id;
        if (!id) { id = await uploadImage(j.token, s.image); attachments.push({ k: s.image.k, attachment_id: id }); }
        await send(j.token, j.psid, { attachment: { type: 'image', payload: { attachment_id: id } } });
      } else {
        await send(j.token, j.psid, { text: s.text, ...(s.quick_replies?.length ? { quick_replies: s.quick_replies } : {}) });
      }
    }
    callService(outboxDone, { id: j.id, ok: true, attachments, name });
  } catch (e) {
    callService(outboxDone, { id: j.id, ok: false, note: e.message, attachments });
  }
}

// ---------- Graph API (mã truy cập Page đi trong tiêu đề Authorization, không nằm trên địa chỉ) ----------
async function graph(path, { token, json, form, method = 'POST' }) {
  const res = await fetch(`${GRAPH}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(json ? { 'Content-Type': 'application/json' } : {}) },
    body: json ? JSON.stringify(json) : form,
    signal: AbortSignal.timeout(30000),
  });
  const b = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = new Error(b?.error?.message ? `Meta báo lỗi ${b.error.code ?? res.status}: ${b.error.message}` : `Meta báo lỗi HTTP ${res.status}`);
    e.code = b?.error?.code;
    throw e;
  }
  return b;
}

// metadata: Meta gửi lại trong tin echo, để sổ phân biệt tin tự động với tin nhân viên trả lời
const send = (token, psid, message) => graph('/me/messages', { token, json: { recipient: { id: psid }, messaging_type: 'RESPONSE', message: { ...message, metadata: BOT_META } } });

async function uploadImage(token, img) {
  const form = new FormData();
  form.append('message', JSON.stringify({ attachment: { type: 'image', payload: { is_reusable: true } } }));
  form.append('filedata', new Blob([Buffer.from(img.data, 'base64')], { type: img.mime }), `anh.${img.mime.split('/')[1] || 'jpg'}`);
  const b = await graph('/me/message_attachments', { token, form });
  if (!b.attachment_id) throw new Error('Meta không trả về mã ảnh');
  return b.attachment_id;
}

// Tên khách (cần tính năng Business Asset User Profile Access); không đọc được thì bỏ qua
async function fetchName(token, psid) {
  try { return (await graph(`/${encodeURIComponent(psid)}?fields=name`, { token, method: 'GET' })).name || null; } catch { return null; }
}

// ---------- Đồng bộ hội thoại cũ (Conversations API): từng trang 25 hội thoại, mỗi hội thoại kéo tối đa 2.000 tin ----------
const CONV_PAGE = 25; const MSG_PAGE = 100; const MAX_CONV_MSGS = 2000;
const RATE_LIMIT = (c) => [4, 17, 32, 613].includes(c) || (c >= 80000 && c < 81000);
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
let syncing = null; let syncTimer = null;

export function syncMessengerSoon() {
  if (syncing) return syncing;
  syncing = (async () => {
    await null;
    try {
      for (;;) {
        const j = callService(syncTake);
        if (!j) break;
        await runSync(j);
      }
    } catch (e) { console.error(new Date().toISOString(), 'messenger sync', e); }
    finally { syncing = null; scheduleSync(); }
  })();
  return syncing;
}
// Kiểm thử chờ đồng bộ xong
export async function syncSettled() { while (syncing) await syncing; }

function scheduleSync() {
  const r = callService(syncNextAt);
  if (!r?.n || !r.t) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(syncMessengerSoon, Math.max(5000, Date.parse(r.t) - Date.now()));
  syncTimer.unref?.();
}

// Mốc thời gian Meta dạng 2026-12-08T09:03:43+0000
const isoTime = (t) => new Date(String(t || '').replace(/([+-]\d\d)(\d\d)$/, '$1:$2')).toISOString();

function msgText(m) {
  if (m.message) return m.message;
  if (m.sticker) return '[Nhãn dán]';
  const att = m.attachments?.data || [];
  if (att.length) {
    return att.map((a) => {
      const t = String(a.mime_type || '');
      return t.startsWith('image/') ? '[Ảnh]' : t.startsWith('video/') ? '[Video]' : t.startsWith('audio/') ? '[Ghi âm]' : `[Tệp${a.name ? `: ${a.name}` : ''}]`;
    }).join(' ');
  }
  if (m.shares?.data?.length) return `[Chia sẻ${m.shares.data[0].name ? `: ${m.shares.data[0].name}` : ''}]`;
  return '';
}

async function convMessages(token, convId) {
  const out = []; let after = null;
  do {
    const q = new URLSearchParams({ fields: 'id,message,from,created_time,sticker,attachments{mime_type,name},shares{name}', limit: String(MSG_PAGE) });
    if (after) q.set('after', after);
    const b = await graph(`/${encodeURIComponent(convId)}/messages?${q}`, { token, method: 'GET' });
    for (const m of b.data || []) out.push({ mid: m.id, from: String(m.from?.id ?? ''), text: msgText(m), at: isoTime(m.created_time) });
    after = b.paging?.next ? b.paging?.cursors?.after : null;
  } while (after && out.length < MAX_CONV_MSGS);
  return out;
}

async function runSync(j) {
  let after = j.cursor || null;
  try {
    j.token = await pageToken(j.book_id, j.page_id, j.token, j.secret);
    for (;;) {
      const q = new URLSearchParams({ platform: 'messenger', fields: 'participants,updated_time', limit: String(CONV_PAGE) });
      if (after) q.set('after', after);
      const page = await graph(`/${encodeURIComponent(j.page_id)}/conversations?${q}`, { token: j.token, method: 'GET' });
      const convs = [];
      for (const c of page.data || []) {
        const user = (c.participants?.data || []).find((x) => String(x.id) !== String(j.page_id));
        if (!user) continue;
        convs.push({ psid: String(user.id), name: user.name || null, messages: await convMessages(j.token, c.id) });
        await pause(100);
      }
      const next = page.paging?.next ? page.paging?.cursors?.after || null : null;
      callService(syncApply, { book_id: j.book_id, convs, cursor: next, done: !next });
      if (!next) return;
      after = next;
    }
  } catch (e) {
    callService(syncFail, { book_id: j.book_id, note: e.message, retry: RATE_LIMIT(e.code) });
  }
}
