// Webhook Facebook Messenger: https://<tên-miền>/api/hooks/messenger
//   GET  — Meta xác minh địa chỉ (hub.verify_token phải khớp mã xác minh của một sổ, xem Thiết lập → Messenger)
//   POST — tin nhắn của Page (chữ ký X-Hub-Signature-256 bằng khóa bí mật ứng dụng); trả 200 ngay rồi mới gửi tin trả lời
// Gửi tin: lấy việc trong hàng đợi fb_outbox (kịch bản quảng cáo, câu trả lời gợi ý, tin thử, đọc tên khách), gửi qua Graph API.
// Việc của cùng một khách gửi lần lượt; khách khác nhau gửi song song (kịch bản có thời gian chờ giữa các tin không làm khách khác phải đợi).
import { callService } from '../domain/rpc.js';
import { messengerIngest, messengerVerify, outboxTake, outboxDone, BOT_META, syncTake, syncApply, syncFail, syncNextAt, savePageToken,
  attText, mediaTake, mediaDone, adsTake, adsApply, adsFail, saveAdsToken, iceTake, iceDone } from '../domain/messenger.js';
import { flushAiSoon } from './ai-consult.js';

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
const MEDIA_PARALLEL = 8;   // đọc ảnh của một hội thoại: 8 tin một lượt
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
          for (const j of jobs) startJob(j);
        }
        // Ảnh / tệp của hội thoại đang mở: đọc lại từ Meta
        for (;;) {
          const items = callService(mediaTake, { limit: 40 });
          if (!items.length) break;
          for (let i = 0; i < items.length; i += MEDIA_PARALLEL) await Promise.all(items.slice(i, i + MEDIA_PARALLEL).map(runMedia));
        }
        // Câu hỏi thường gặp vừa sửa: đẩy lên Messenger Profile của Page
        for (let j = callService(iceTake); j; j = callService(iceTake)) await runIce(j);
      } while (again);
    } catch (e) { console.error(new Date().toISOString(), 'messenger outbox', e); }
    finally { flushing = null; }
  })();
  syncMessengerSoon();
  adsMessengerSoon();
  flushAiSoon();
  return flushing;
}
// Mỗi khách một chuỗi việc: việc sau chờ việc trước gửi xong
const chains = new Map();
export function chainFor(psid, fn) {
  const p = (chains.get(psid) || Promise.resolve()).then(fn).finally(() => { if (chains.get(psid) === p) chains.delete(psid); });
  chains.set(psid, p);
  return p;
}
const startJob = (j) => chainFor(j.psid, () => runJob(j));
// Kiểm thử chờ hàng đợi gửi xong
export async function repliesSettled() { while (flushing || chains.size) await Promise.all([flushing, ...chains.values()]); }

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

// Gửi lần lượt các tin cho một khách (chữ / ảnh, kèm nút ở tin cuối). Ảnh chưa có trên Meta thì tải lên; lỗi giữa chừng vẫn trả mã ảnh đã tải (e.attachments).
// Dùng chung cho hàng đợi kịch bản và bot tư vấn AI (services/ai-consult.js).
export async function deliverSteps(j, steps) {
  const attachments = []; let name = null;
  try {
    if (j.page_id) j.token = await pageToken(j.book_id, j.page_id, j.token, j.secret);
    for (const s of steps) {
      if (s.profile) { name = await fetchName(j.token, j.psid, j.page_id); continue; }
      const qr = s.quick_replies?.length ? { quick_replies: s.quick_replies } : {};
      if (s.images) {
        // Nhiều ảnh trong một tin (Messenger hiện dạng lưới, tối đa 30 ảnh); Meta không nhận thì gửi lần lượt từng ảnh
        const ids = [];
        for (const img of s.images) {
          let id = img.attachment_id;
          if (!id) { id = await uploadImage(j.token, img); attachments.push({ k: img.k, attachment_id: id }); }
          ids.push(id);
        }
        await typingWait(j.token, j.psid, s.delay);
        try {
          await send(j.token, j.psid, { attachments: ids.slice(0, 30).map((id) => ({ type: 'image', payload: { attachment_id: id } })), ...qr });
        } catch {
          for (const [n, id] of ids.entries()) await send(j.token, j.psid, { attachment: { type: 'image', payload: { attachment_id: id } }, ...(n === ids.length - 1 ? qr : {}) });
        }
      } else if (s.image) {
        let id = s.image.attachment_id;
        if (!id) { id = await uploadImage(j.token, s.image); attachments.push({ k: s.image.k, attachment_id: id }); }
        await typingWait(j.token, j.psid, s.delay);
        await send(j.token, j.psid, { attachment: { type: 'image', payload: { attachment_id: id } }, ...qr });
      } else {
        await typingWait(j.token, j.psid, s.delay);
        await send(j.token, j.psid, { text: s.text, ...qr });
      }
    }
  } catch (e) { e.attachments = attachments; throw e; }
  return { attachments, name };
}
// Câu hỏi thường gặp hiện trên hộp thư trống của khách (ice_breakers); hết câu hỏi thì xóa khỏi Page
async function runIce(j) {
  try {
    if (j.items.length) await graph('/me/messenger_profile', { token: j.token, json: { ice_breakers: [{ locale: 'default', call_to_actions: j.items }] } });
    else await graph('/me/messenger_profile', { token: j.token, method: 'DELETE', json: { fields: ['ice_breakers'] } });
    callService(iceDone, { book_id: j.book_id, ok: true });
  } catch (e) { callService(iceDone, { book_id: j.book_id, ok: false, note: e.message }); }
}

async function runJob(j) {
  try {
    const { attachments, name } = await deliverSteps(j, j.steps);
    callService(outboxDone, { id: j.id, ok: true, attachments, name });
  } catch (e) {
    callService(outboxDone, { id: j.id, ok: false, note: e.message, attachments: e.attachments || [] });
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

// Chờ trước khi gửi tin: khách thấy "đang soạn tin…" (Meta tắt sau ~20 giây nên nhắc lại mỗi 15 giây)
async function typingWait(token, psid, sec) {
  for (let left = sec || 0; left > 0; left -= 15) {
    await graph('/me/messages', { token, json: { recipient: { id: psid }, sender_action: 'typing_on' } }).catch(() => {});
    await new Promise((r) => setTimeout(r, Math.min(left, 15) * 1000));
  }
}

async function uploadImage(token, img) {
  const form = new FormData();
  form.append('message', JSON.stringify({ attachment: { type: 'image', payload: { is_reusable: true } } }));
  form.append('filedata', new Blob([Buffer.from(img.data, 'base64')], { type: img.mime }), `anh.${img.mime.split('/')[1] || 'jpg'}`);
  const b = await graph('/me/message_attachments', { token, form });
  if (!b.attachment_id) throw new Error('Meta không trả về mã ảnh');
  return b.attachment_id;
}

// Tên khách (cần tính năng Business Asset User Profile Access); không đọc được thì bỏ qua
// Tên khách: lấy trong người tham gia hội thoại của Page (đủ với quyền nhắn tin của Page); không được thì hỏi hồ sơ khách
// (cần tính năng Business Asset User Profile Access)
async function fetchName(token, psid, pageId) {
  if (pageId) {
    try {
      const q = new URLSearchParams({ platform: 'messenger', user_id: psid, fields: 'participants' });
      const b = await graph(`/${encodeURIComponent(pageId)}/conversations?${q}`, { token, method: 'GET' });
      const n = (b.data?.[0]?.participants?.data || []).find((x) => String(x.id) === String(psid))?.name;
      if (n) return n;
    } catch { /* hỏi hồ sơ khách */ }
  }
  return fetchProfileName(token, psid);
}
async function fetchProfileName(token, psid) {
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

// Đính kèm của tin đọc qua Graph API → [{type, url, preview, name}] (cùng dạng với tin webhook)
const MSG_FIELDS = 'id,message,from,created_time,sticker,attachments.limit(50){mime_type,name,file_url,image_data,video_data},shares{link,name,description}';
function convAtts(m) {
  const out = [];
  if (m.sticker) out.push({ type: 'sticker', url: m.sticker });
  for (const a of m.attachments?.data || []) {
    const t = String(a.mime_type || '');
    if (a.image_data?.url) out.push({ type: a.image_data.render_as_sticker ? 'sticker' : 'image', url: a.image_data.url, preview: a.image_data.preview_url || null });
    else if (a.video_data?.url) out.push({ type: 'video', url: a.video_data.url, preview: a.video_data.preview_url || null });
    else out.push({ type: t.startsWith('audio/') ? 'audio' : t.startsWith('image/') ? 'image' : t.startsWith('video/') ? 'video' : 'file', url: a.file_url || null, name: a.name || null });
  }
  for (const s of m.shares?.data || []) if (s.link || s.name) out.push({ type: 'share', url: s.link || null, name: s.name || s.description || null });
  return out;
}
const msgText = (m) => m.message || attText(convAtts(m));

async function runMedia(it) {
  try {
    const token = await pageToken(it.book_id, it.page_id, it.token, it.secret);
    const m = await graph(`/${encodeURIComponent(it.mid)}?fields=${MSG_FIELDS}`, { token, method: 'GET' });
    callService(mediaDone, { id: it.id, atts: convAtts(m) });
  } catch { callService(mediaDone, { id: it.id, atts: null }); }
}

async function convMessages(token, convId) {
  const out = []; let after = null;
  do {
    const q = new URLSearchParams({ fields: MSG_FIELDS, limit: String(MSG_PAGE) });
    if (after) q.set('after', after);
    const b = await graph(`/${encodeURIComponent(convId)}/messages?${q}`, { token, method: 'GET' });
    for (const m of b.data || []) out.push({ mid: m.id, from: String(m.from?.id ?? ''), text: msgText(m), at: isoTime(m.created_time), atts: convAtts(m) });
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

// ---------- Quảng cáo của Page (Marketing API, mã người dùng có quyền ads_read) ----------
// Mọi tài khoản quảng cáo mã đó xem được → mọi quảng cáo của Page (kể cả đã tạm dừng, lưu trữ) kèm chiến dịch, nội dung, ảnh,
// và số liệu từ khi chạy (chi tiêu, lượt hiển thị, lượt bắt đầu trò chuyện)
const AD_FIELDS = 'id,name,effective_status,created_time,updated_time,campaign{name,objective},adset{name},'
  + 'creative{title,body,image_url,thumbnail_url,effective_object_story_id,actor_id,object_story_spec{page_id,link_data{message,name,picture},video_data{message,title,image_url}}}';
const AD_STATUSES = ['ACTIVE', 'PAUSED', 'CAMPAIGN_PAUSED', 'ADSET_PAUSED', 'ARCHIVED', 'DISAPPROVED', 'PENDING_REVIEW', 'WITH_ISSUES', 'IN_PROCESS', 'PREAPPROVED', 'PENDING_BILLING_INFO'];
const MSG_START = 'onsite_conversion.messaging_conversation_started_7d';
let adsRunning = null;

export function adsMessengerSoon() {
  if (adsRunning) return adsRunning;
  adsRunning = (async () => {
    await null;
    try {
      for (;;) {
        const j = callService(adsTake);
        if (!j) break;
        await runAds(j);
      }
    } catch (e) { console.error(new Date().toISOString(), 'messenger ads', e); }
    finally { adsRunning = null; }
  })();
  return adsRunning;
}
// Kiểm thử chờ kéo quảng cáo xong
export async function adsSettled() { while (adsRunning) await adsRunning; }

async function allPages(path, params, token, max = 5000) {
  const out = []; let after = null;
  do {
    const q = new URLSearchParams({ ...params, limit: '100' });
    if (after) q.set('after', after);
    const b = await graph(`${path}?${q}`, { token, method: 'GET' });
    out.push(...(b.data || []));
    after = b.paging?.next ? b.paging?.cursors?.after || null : null;
  } while (after && out.length < max);
  return out;
}

// Mã ngắn hạn (1–2 giờ) → mã dài hạn 60 ngày (cần khóa bí mật ứng dụng), lưu lại thay mã cũ
const adsLong = new Set();
async function longToken(j) {
  if (!j.secret || adsLong.has(j.token)) return j.token;
  try {
    const app = await graph('/app?fields=id', { token: j.token, method: 'GET' });
    const q = new URLSearchParams({ grant_type: 'fb_exchange_token', client_id: app.id, client_secret: j.secret, fb_exchange_token: j.token });
    const t = (await graph(`/oauth/access_token?${q}`, { token: j.token, method: 'GET' })).access_token;
    if (t && t !== j.token) { callService(saveAdsToken, { book_id: j.book_id, from: j.token, token: t }); adsLong.add(t); return t; }
  } catch { /* mã hệ thống / mã đã dài hạn: dùng nguyên */ }
  adsLong.add(j.token);
  return j.token;
}

const num = (v) => (v == null || v === '' ? null : Number(v));
function adRow(a, acc, s) {
  const c = a.creative || {}; const os = c.object_story_spec || {};
  const act = (k) => num(s?.actions?.find((x) => x.action_type === k)?.value) || 0;
  const story = String(c.effective_object_story_id || '');
  return {
    ad_id: String(a.id), name: a.name || null, status: a.effective_status || null,
    campaign_name: a.campaign?.name || null, objective: a.campaign?.objective || null, adset_name: a.adset?.name || null,
    account_id: String(acc.id).replace(/^act_/, ''), account_name: acc.name || null, currency: acc.currency || null,
    title: c.title || os.link_data?.name || os.video_data?.title || null,
    body: c.body || os.link_data?.message || os.video_data?.message || null,
    image_url: c.image_url || os.video_data?.image_url || os.link_data?.picture || c.thumbnail_url || null,
    post_id: story ? story.split('_').pop() : null,
    created_time: a.created_time ? isoTime(a.created_time) : null, updated_time: a.updated_time ? isoTime(a.updated_time) : null,
    spend: s ? num(s.spend) || 0 : null, impressions: s ? num(s.impressions) || 0 : null, clicks: s ? num(s.clicks) || 0 : null,
    msg_starts: s ? act(MSG_START) : null,
  };
}
// Quảng cáo của Page khác (cùng tài khoản quảng cáo) thì bỏ; không rõ Page thì giữ
const pageOf = (a) => { const c = a.creative || {}; return String(c.actor_id || c.object_story_spec?.page_id || String(c.effective_object_story_id || '').split('_')[0] || ''); };

async function runAds(j) {
  try {
    const token = await longToken(j);
    const accounts = await allPages('/me/adaccounts', { fields: 'id,name,currency,account_status' }, token, 200);
    if (!accounts.length) throw new Error('Mã này không xem được tài khoản quảng cáo nào: cần mã của người quản lý tài khoản quảng cáo, có quyền ads_read');
    const ads = []; const names = [];
    for (const acc of accounts) {
      const list = await allPages(`/${acc.id}/ads`, { fields: AD_FIELDS, filtering: JSON.stringify([{ field: 'effective_status', operator: 'IN', value: AD_STATUSES }]) }, token);
      const mine = list.filter((a) => { const p = pageOf(a); return !p || !j.page_id || p === String(j.page_id); });
      if (!mine.length) continue;
      const stats = new Map();
      try {
        for (const s of await allPages(`/${acc.id}/insights`, { level: 'ad', date_preset: 'maximum', fields: 'ad_id,spend,impressions,clicks,actions' }, token)) stats.set(String(s.ad_id), s);
      } catch { /* không đọc được số liệu: vẫn lưu quảng cáo */ }
      for (const a of mine) ads.push(adRow(a, acc, stats.get(String(a.id))));
      names.push(acc.name || acc.id);
      await pause(200);
    }
    callService(adsApply, { book_id: j.book_id, ads, accounts: names });
  } catch (e) {
    callService(adsFail, { book_id: j.book_id, note: e.message });
  }
}
