// Kiểm thử kết nối Facebook Messenger: chỉ chủ sổ cấu hình, không lộ mã truy cập, Meta xác minh địa chỉ, chữ ký webhook,
// nhật ký tin, chế độ thử chỉ trả lời tin có từ khóa — chạy: node test/messenger.test.js
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

Object.assign(process.env, { NODE_ENV: 'test', JWT_SECRET: 'test-secret', DATA_DIR: path.join(os.tmpdir(), 'gomsu-messenger-test') });
const { freshDb, makeApi, suite, finish } = await import('./harness.js');
const { createServer } = await import('../src/http.js');
const { repliesSettled } = await import('../src/services/messenger.js');

const { G, C, E } = suite();
freshDb();
const api = makeApi();
const owner = await api.user('chu@gomsu.vn');
api.as(owner);
const books = await api.call('bootstrap');
const VG = books.find((b) => b.short_name === 'VG').id;
const TH = books.find((b) => b.short_name === 'TH').id;
const ov = await api.call('admin_overview');
const sale = await api.user('ban@gomsu.vn');
await api.call('admin_save_user', { id: sale, books: { [VG]: { access: 'staff', role_id: ov.roles.find((r) => r.name === 'Nhân viên bán hàng').id } } });

// Meta Graph giả: ghi lại các lần gửi; các địa chỉ khác (máy chủ thử) đi thật
const sent = [];
let graphFails = false;
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts) => {
  if (!String(url).startsWith('https://graph.facebook.com/')) return realFetch(url, opts);
  sent.push({ url: String(url), auth: opts.headers.Authorization, body: JSON.parse(opts.body) });
  return graphFails ? new Response(JSON.stringify({ error: { code: 10, message: 'Không có quyền' } }), { status: 400 })
    : new Response(JSON.stringify({ recipient_id: '1', message_id: 'm1' }), { status: 200 });
};

const server = createServer();
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/api/hooks/messenger`;
const PAGE = '331384057623901'; const SECRET = 'app-secret-thu'; const TOKEN = 'page-token-thu';
const sign = (raw, secret = SECRET) => 'sha256=' + crypto.createHmac('sha256', secret).update(raw).digest('hex');
const hook = async (body, secret) => {
  const raw = JSON.stringify(body);
  const r = await realFetch(base, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': sign(raw, secret) }, body: raw });
  await repliesSettled();
  return r.status;
};
const msg = (sender, text, extra = {}) => ({ object: 'page', entry: [{ id: PAGE, time: Date.now(), messaging: [{ sender: { id: sender }, recipient: { id: PAGE }, timestamp: Date.now(), message: { mid: 'm' + Math.random(), text, ...extra } }] }] });
const settings = () => api.as(owner).call('messenger_settings', { book_id: VG });

G('Cấu hình');
let s = await settings();
C('Lần đầu mở: tạo sẵn mã xác minh, chế độ tắt, chưa có mã truy cập', [!!s.verify_token, s.mode, s.has_page_token, s.has_app_secret, s.test_keyword], [true, 'tat', false, false, '#thu']);
await E('Nhân viên không xem được', () => api.as(sale).call('messenger_settings', { book_id: VG }), 'Quản lý sổ');
await E('Chưa đủ thông tin thì không bật chế độ thử', () => api.as(owner).call('messenger_save', { book_id: VG, page_id: PAGE, mode: 'thu' }), 'Cần đủ');
await E('Page ID phải là số', () => api.as(owner).call('messenger_save', { book_id: VG, page_id: 'abc' }), 'chữ số');
s = await api.as(owner).call('messenger_save', { book_id: VG, page_id: PAGE, page_token: TOKEN, app_secret: SECRET, mode: 'thu' });
C('Lưu xong: báo đã có mã nhưng không trả mã về', [s.mode, s.has_page_token, s.has_app_secret, JSON.stringify(s).includes(TOKEN) || JSON.stringify(s).includes(SECRET)], ['thu', true, true, false]);
s = await api.as(owner).call('messenger_save', { book_id: VG, test_keyword: '#Thu', page_token: '', app_secret: '' });
C('Để trống ô mã khi lưu lại thì giữ mã cũ', [s.has_page_token, s.has_app_secret, s.test_keyword], [true, true, '#Thu']);
await api.as(owner).call('messenger_settings', { book_id: TH });
await E('Một Page không nối với hai sổ', () => api.as(owner).call('messenger_save', { book_id: TH, page_id: PAGE }), 'sổ khác');

G('Meta xác minh địa chỉ');
const verify = (token) => realFetch(`${base}?hub.mode=subscribe&hub.verify_token=${encodeURIComponent(token)}&hub.challenge=12345`).then(async (r) => [r.status, await r.text()]);
C('Đúng mã xác minh: trả lại challenge', await verify(s.verify_token), [200, '12345']);
C('Sai mã: từ chối', (await verify('sai'))[0], 403);

G('Nhận tin');
C('Chữ ký sai: từ chối, không ghi', [await hook(msg('111', 'xin chào'), 'khoa-khac'), (await settings()).events.length], [403, 0]);
C('Tin khách thường: ghi nhật ký, không trả lời', [await hook(msg('111', 'Cho em hỏi giá bát hương')), sent.length], [200, 0]);
let ev = (await settings()).events[0];
C('Nhật ký ghi người gửi, nội dung, kết quả', [ev.kind, ev.sender_id, ev.text, ev.result], ['tin_khach', '111', 'Cho em hỏi giá bát hương', 'da_ghi']);
await hook(msg('111', '', { text: undefined, attachments: [{ type: 'image', payload: { url: 'https://x' } }] }));
C('Tin ảnh ghi loại tệp', (await settings()).events[0].text, '[image]');
await hook(msg('222', '#thu xin chào'));
C('Tin có từ khóa thử (không phân biệt hoa thường): gửi trả lời đúng người, mã đi trong tiêu đề', [sent.length, sent[0]?.body.recipient.id, sent[0]?.auth, sent[0]?.url.includes(TOKEN)], [1, '222', `Bearer ${TOKEN}`, false]);
C('Trả lời xong: nhật ký ghi đã trả lời', (await settings()).events[0].result, 'da_tra_loi');
graphFails = true;
await hook(msg('222', '#THU lần 2'));
ev = (await settings()).events[0];
C('Meta báo lỗi: nhật ký ghi lỗi và lý do', [ev.result, /Không có quyền/.test(ev.note)], ['loi', true]);
graphFails = false;
await hook({ object: 'page', entry: [{ id: PAGE, messaging: [{ sender: { id: PAGE }, recipient: { id: '111' }, message: { is_echo: true, app_id: 263902037430900, text: 'Dạ em chào chị' } }] }] });
ev = (await settings()).events[0];
C('Tin Page gửi đi (nhân viên / bot) ghi riêng, không trả lời', [ev.kind, ev.sender_id, sent.length], ['tin_page', '111', 2]);
await hook({ object: 'page', entry: [{ id: PAGE, messaging: [{ sender: { id: '111' }, recipient: { id: PAGE }, read: { watermark: 1 } }] }] });
C('Báo đã xem: bỏ qua', (await settings()).events[0].kind, 'tin_page');
await api.as(owner).call('messenger_save', { book_id: VG, mode: 'tat' });
await hook(msg('222', '#thu khi đã tắt'));
C('Chế độ tắt: có từ khóa cũng không trả lời', sent.length, 2);
const raw = JSON.stringify({ object: 'page', entry: [{ id: '999', messaging: [] }] });
const st = (await realFetch(base, { method: 'POST', headers: { 'X-Hub-Signature-256': sign(raw) }, body: raw })).status;
C('Page lạ: nhận 200, không thuộc sổ nào', st, 200);
C('Sổ khác không thấy tin của sổ Vũ Gia', (await api.as(owner).call('messenger_settings', { book_id: TH })).events.length, 0);

finish('Messenger');
