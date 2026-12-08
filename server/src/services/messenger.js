// Webhook Facebook Messenger: https://<tên-miền>/api/hooks/messenger
//   GET  — Meta xác minh địa chỉ (hub.verify_token phải khớp mã xác minh của một sổ, xem Thiết lập → Messenger)
//   POST — tin nhắn của Page (chữ ký X-Hub-Signature-256 bằng khóa bí mật ứng dụng); trả 200 ngay rồi mới gửi tin trả lời
// Gửi tin: lấy việc trong hàng đợi fb_outbox (kịch bản quảng cáo, câu trả lời gợi ý, tin thử, đọc tên khách), gửi lần lượt qua Graph API.
import { callService } from '../domain/rpc.js';
import { messengerIngest, messengerVerify, outboxTake, outboxDone, BOT_META } from '../domain/messenger.js';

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
  return flushing;
}
// Kiểm thử chờ hàng đợi gửi xong
export async function repliesSettled() { while (flushing) await flushing; }

async function runJob(j) {
  const attachments = []; let name = null;
  try {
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
  if (!res.ok) throw new Error(b?.error?.message ? `Meta báo lỗi ${b.error.code ?? res.status}: ${b.error.message}` : `Meta báo lỗi HTTP ${res.status}`);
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
