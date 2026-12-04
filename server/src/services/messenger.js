// Webhook Facebook Messenger: https://<tên-miền>/api/hooks/messenger
//   GET  — Meta xác minh địa chỉ (hub.verify_token phải khớp mã xác minh của một sổ, xem Thiết lập → Messenger)
//   POST — tin nhắn của Page (chữ ký X-Hub-Signature-256 bằng khóa bí mật ứng dụng); trả 200 ngay rồi mới gửi trả lời
import { callService } from '../domain/rpc.js';
import { messengerIngest, messengerVerify, messengerReplyDone, testReplyText } from '../domain/messenger.js';

const GRAPH = 'https://graph.facebook.com/v23.0';
let inflight = Promise.resolve();
// Kiểm thử chờ các lần gửi trả lời chạy xong
export const repliesSettled = () => inflight;

export function messengerVerifyHook(url) {
  const q = url.searchParams;
  const token = q.get('hub.verify_token'); const challenge = q.get('hub.challenge');
  if (q.get('hub.mode') === 'subscribe' && token && challenge && callService(messengerVerify, token)) return [200, challenge];
  return [403, 'forbidden'];
}

export function messengerWebhook(headers, raw) {
  const r = callService(messengerIngest, { raw, signature: headers['x-hub-signature-256'] });
  if (r.jobs.length) inflight = inflight.then(() => sendReplies(r.jobs)).catch((e) => console.error(new Date().toISOString(), 'messenger reply', e));
  return [r.status, r.body];
}

async function sendReplies(jobs) {
  for (const j of jobs) {
    try {
      await sendText(j.page_token, j.recipient, testReplyText());
      callService(messengerReplyDone, { event_id: j.event_id, ok: true });
    } catch (e) {
      callService(messengerReplyDone, { event_id: j.event_id, ok: false, note: e.message });
    }
  }
}

// Mã truy cập Page đi trong tiêu đề Authorization, không nằm trên địa chỉ (không lọt vào nhật ký)
async function sendText(token, recipient, text) {
  const res = await fetch(`${GRAPH}/me/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ recipient: { id: recipient }, messaging_type: 'RESPONSE', message: { text } }),
    signal: AbortSignal.timeout(15000),
  });
  const b = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(b?.error?.message ? `Meta báo lỗi ${b.error.code ?? res.status}: ${b.error.message}` : `Meta báo lỗi HTTP ${res.status}`);
  return b;
}
