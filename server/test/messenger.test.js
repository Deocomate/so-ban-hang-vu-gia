// Kiểm thử kết nối Facebook Messenger: chỉ chủ sổ cấu hình, không lộ mã truy cập, Meta xác minh địa chỉ, chữ ký webhook,
// nhật ký tin, chế độ thử chỉ trả lời tin có từ khóa — chạy: node test/messenger.test.js
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

Object.assign(process.env, { NODE_ENV: 'test', JWT_SECRET: 'test-secret', DATA_DIR: path.join(os.tmpdir(), 'gomsu-messenger-test') });
const { freshDb, makeApi, suite, finish } = await import('./harness.js');
const { createServer } = await import('../src/http.js');
const { repliesSettled, flushMessengerSoon, syncMessengerSoon, syncSettled, adsMessengerSoon, adsSettled } = await import('../src/services/messenger.js');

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
const mkt = await api.user('mkt@gomsu.vn');
await api.call('admin_save_user', { id: mkt, books: { [VG]: { access: 'staff', role_id: ov.roles.find((r) => r.name === 'Nhân viên marketing').id } } });
const kho = await api.user('kho@gomsu.vn');
await api.call('admin_save_user', { id: kho, books: { [VG]: { access: 'staff', role_id: ov.roles.find((r) => r.name === 'Thủ kho').id } } });
api.as(owner);

// Meta Graph giả: ghi lại các lần gửi; các địa chỉ khác (máy chủ thử) đi thật
const sent = [];
let graphFails = false;
const realFetch = globalThis.fetch;
// Hội thoại cũ của Page (Conversations API) cho phần đồng bộ
const t = (d) => `${d}+0000`;
const GRAPH_GET = {
  conversations: { '': { data: [{ id: 'c1', participants: { data: [{ id: '9001', name: 'Trần Thị Cũ' }, { id: '331384057623901', name: 'Gốm Vũ Gia' }] } },
    { id: 'c2', participants: { data: [{ id: '333', name: 'Nguyễn Văn An' }, { id: '331384057623901' }] } }], paging: { cursors: { after: 'P2' }, next: 'x' } },
    P2: { data: [{ id: 'c3', participants: { data: [{ id: '331384057623901' }, { id: '9002', name: 'Lê Văn Mới' }] } }], paging: { cursors: { after: 'P3' } } } },
  c1: { '': { data: [{ id: 'mc1b', message: 'Dạ còn ạ', from: { id: '331384057623901' }, created_time: t('2026-11-01T03:30:00') },
    { id: 'mc1a', message: 'Còn hàng không shop', from: { id: '9001' }, created_time: t('2026-11-01T03:00:00') }], paging: { cursors: { after: 'M2' }, next: 'x' } },
    M2: { data: [{ id: 'mc1c', message: 'sđt 0987 654 321', from: { id: '9001' }, created_time: t('2026-11-01T04:00:00') }], paging: { cursors: { after: 'M3' } } } },
  c2: { '': { data: [{ id: 'mc2a', message: 'Tin cũ tháng 10', from: { id: '333' }, created_time: t('2026-10-01T02:00:00') }] } },
  c3: { '': { data: [{ id: 'mc3a', sticker: 'https://x/sticker.png', from: { id: '9002' }, created_time: t('2026-11-20T08:00:00') }] } },
};
let failConvAfter = null;
function graphGet(u, auth) {
  const parts = u.pathname.split('/').filter(Boolean);   // ['v23.0', id, edge]
  const after = u.searchParams.get('after') || '';
  if (parts[2] === 'conversations' && u.searchParams.get('user_id')) {
    const id = u.searchParams.get('user_id');
    return { body: { data: Object.values(GRAPH_GET.conversations).flatMap((p) => p.data).filter((c) => c.participants.data.some((x) => x.id === id && x.name)) } };
  }
  if (parts[2] === 'conversations') {
    if (failConvAfter === after) { failConvAfter = null; return { status: 400, body: { error: { code: 613, message: 'Calls to this api have exceeded the rate limit.' } } }; }
    return { body: GRAPH_GET.conversations[after] || { data: [] } };
  }
  if (parts[2] === 'messages') return { body: GRAPH_GET[parts[1]]?.[after] || { data: [] } };
  if (parts[1] === 'me' && !parts[2]) return { body: { id: auth === 'Bearer user-token' ? 'u1' : '331384057623901' } };
  if (parts[1] === 'app') return { body: { id: '1947009763144992' } };
  if (parts[1] === 'oauth') return { body: u.searchParams.get('client_secret') === SECRET ? { access_token: 'long-user-token' } : {} };
  if (parts[1] === 'm_old' && !parts[2]) return { body: { id: 'm_old', attachments: { data: [{ mime_type: 'image/jpeg', image_data: { url: 'https://cdn/anh.jpg', preview_url: 'https://cdn/nho.jpg' } }] } } };
  if (parts[1] === 'me' && parts[2] === 'adaccounts') return { body: { data: auth === 'Bearer long-user-token' ? [{ id: 'act_77', name: 'TK Vũ Gia', currency: 'VND' }] : [] } };
  if (parts[1] === 'act_77' && parts[2] === 'ads') return { body: { data: [
    { id: '120000000001', name: 'QC lộc bình', effective_status: 'ACTIVE', campaign: { name: 'Tin nhắn T12' }, adset: { name: 'Hà Nội 30-55' },
      creative: { body: 'Bộ lộc bình men lam', image_url: 'https://cdn/qc.jpg', effective_object_story_id: '331384057623901_555', actor_id: '331384057623901' } },
    { id: '120000000009', name: 'Reel bàn thờ', effective_status: 'PAUSED', creative: { object_story_spec: { page_id: '331384057623901', video_data: { message: 'Bàn thờ', image_url: 'https://cdn/v.jpg' } } } },
    { id: '120000000005', name: 'Page khác', effective_status: 'ACTIVE', creative: { actor_id: '999' } }] } };
  if (parts[1] === 'act_77' && parts[2] === 'insights') return { body: { data: [{ ad_id: '120000000001', spend: '150000', impressions: '1000', clicks: '20',
    actions: [{ action_type: 'onsite_conversion.messaging_conversation_started_7d', value: '12' }] }] } };
  if (parts[1] === 'me' && parts[2] === 'accounts') return { body: auth === 'Bearer long-user-token' ? { data: [{ id: '1' }, { id: '331384057623901', access_token: 'page-from-user' }] } : { data: [] } };
  return null;
}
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
await E('Mã Page dán nhầm khóa bí mật bị chặn', () => api.as(owner).call('messenger_save', { book_id: VG, page_id: PAGE, page_token: 'a1b2c3d4e5f6a7b8c9d0a1b2c3d4e5f6' }), 'khóa bí mật');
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
C('Tin ảnh ghi loại tệp', (await settings()).events[0].text, '[Ảnh]');
C('Tin ảnh lưu địa chỉ ảnh để hiện trong hội thoại', JSON.parse((await api.sql(`select attachments from fb_messages where psid = '111' order by id desc limit 1`))[0].attachments), [{ type: 'image', url: 'https://x' }]);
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

G('Kịch bản quảng cáo');
const AD = '120000000001';
await api.as(owner).call('import_products', { book_id: VG, rows: [
  { sku: 'LB01', name: 'Lộc bình lam vẽ vàng H57', category: 'Lộc bình', size: 'H57', color: 'Lam vẽ vàng 24k', unit: 'Cặp', price1: 5500000 },
  { sku: 'BH18', name: 'Bát hương rồng Ø18', category: 'Bát hương', color: 'Men lam', unit: 'Cái', price1: 550000 }] });
await api.sql(`update products set images = ? where book_id = ? and sku = 'LB01'`, [JSON.stringify(['data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==']), VG]);
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==';
const say = (text, delay = 0) => ({ type: 'text', text, delay });
const script = (x = {}) => ({ book_id: VG, ad_id: AD, name: 'Bộ lộc bình lam vàng', steps: [say('Dạ em chào anh/chị ạ. Mẫu anh/chị đang xem đây ạ:'),
  { type: 'image', images: [{ src: PNG }], delay: 0 }, say('Lộc bình lam vẽ vàng H57\nGiá: 5.500.000đ / Cặp'), say('Bát hương rồng Ø18'), say('Anh/chị cần em tư vấn thêm gì ạ?')],
  replies: [{ q: 'Giá bao nhiêu ạ?', steps: [say('Dạ giá đã gồm đóng gói chống vỡ ạ.')] }, { q: 'Giao hàng thế nào?', steps: [say('Dạ bên em giao toàn quốc ạ.')] }], ...x });
script.greeting = 'Dạ em chào anh/chị ạ. Mẫu anh/chị đang xem đây ạ:';
await E('Nhân viên bán hàng không sửa được kịch bản', () => api.as(sale).call('fb_script_save', script()), 'Sửa kịch bản');
await E('Mã quảng cáo phải là số', () => api.as(owner).call('fb_script_save', script({ ad_id: 'abc' })), 'chữ số');
await E('Nút câu hỏi tối đa 20 ký tự', () => api.as(owner).call('fb_script_save', script({ replies: [{ q: 'Câu hỏi này dài quá hai mươi ký tự', steps: [say('x')] }] })), '20 ký tự');
await E('Kịch bản cần ít nhất một tin', () => api.as(owner).call('fb_script_save', script({ steps: [] })), 'ít nhất một tin');
await E('Thời gian chờ tối đa 60 giây', () => api.as(owner).call('fb_script_save', script({ steps: [say('Chào', 90)] })), '0–60 giây');
await E('Ảnh phải đúng định dạng', () => api.as(owner).call('fb_script_save', script({ steps: [{ type: 'image', images: [{ src: 'data:text/html;base64,PHA+' }] }] })), 'JPG, PNG');
await E('Câu trả lời của nút cần ít nhất một tin', () => api.as(owner).call('fb_script_save', script({ replies: [{ q: 'Giá?', steps: [] }] })), 'ít nhất một tin');
let sc = await api.as(owner).call('fb_script_save', script());
const S1 = sc.scripts[0];
C('Lưu kịch bản: chuỗi tin, ảnh lưu thành mã ảnh, các nút câu hỏi', [sc.scripts.length, S1.nodes[0].steps.map((s) => s.type), typeof S1.nodes[0].steps[1].images[0], S1.nodes[0].buttons.length, S1.active, S1.natural],
  [1, ['text', 'image', 'text', 'text', 'text'], 'string', 2, true, true]);
let full = await api.as(sale).call('fb_script_get', { book_id: VG, id: S1.id });
C('Mở kịch bản: ảnh kèm dữ liệu để xem', full.nodes[0].steps[1].images[0].src, PNG);
await api.as(owner).call('fb_script_save', { ...script(), id: S1.id, steps: [...script().steps.slice(0, 1), { type: 'image', images: [{ id: full.nodes[0].steps[1].images[0].id }], delay: 0 }, ...script().steps.slice(2)] });
C('Lưu lại giữ nguyên ảnh cũ theo mã', (await api.sql(`select count(*) n from fb_script_images where script_id = ?`, [S1.id]))[0].n, 1);
C('Nhân viên xem được kịch bản, không sửa', (await api.as(sale).call('fb_scripts', { book_id: VG })).can_edit, false);
C('Nhân viên marketing sửa được kịch bản', (await api.as(mkt).call('fb_scripts', { book_id: VG })).can_edit, true);
await api.as(mkt).call('fb_script_save', { ...script(), id: S1.id });
await E('Nhân viên marketing không vào được thiết lập Page', () => api.as(mkt).call('messenger_settings', { book_id: VG }), 'Quản lý sổ');
await E('Thủ kho không xem được khách Messenger', () => api.as(kho).call('fb_leads', { book_id: VG }), 'chưa được cấp quyền');
await E('Một quảng cáo chỉ một kịch bản', () => api.as(owner).call('fb_script_save', script({ name: 'Trùng' })), 'đã có kịch bản');

// Meta giả: phân loại theo đường dẫn
const uploads = []; const profiles = [];
globalThis.fetch = async (url, opts) => {
  const u = String(url);
  if (!u.startsWith('https://graph.facebook.com/')) return realFetch(url, opts);
  const ok = (b) => new Response(JSON.stringify(b), { status: 200 });
  if ((opts.method || 'GET') === 'GET') {
    const r = graphGet(new URL(u), opts.headers?.Authorization);
    if (r) return new Response(JSON.stringify(r.body), { status: r.status || 200 });
    profiles.push(u); return ok({ name: 'Nguyễn Văn An', id: '1' });
  }
  if (u.endsWith('/me/message_attachments')) { uploads.push(opts.body.get('message')); return ok({ attachment_id: `att-${uploads.length}` }); }
  sent.push({ url: u, auth: opts.headers.Authorization, body: JSON.parse(opts.body) });
  return graphFails ? new Response(JSON.stringify({ error: { code: 10, message: 'Không có quyền' } }), { status: 400 }) : ok({ message_id: 'm' });
};
const adMsg = (sender, text = 'Tôi muốn biết thêm', ad = AD) => msg(sender, text, { referral: { source: 'ADS', type: 'OPEN_THREAD', ad_id: ad, ads_context_data: { ad_title: 'Bộ đồ thờ men lam' } } });
const sentTo = (id) => sent.filter((x) => x.body.recipient.id === id && x.body.message).map((x) => x.body.message);

await hook(adMsg('333'));
C('Chế độ tắt: khách bấm quảng cáo chỉ được ghi nhận, không gửi kịch bản', sentTo('333').length, 0);
await api.as(owner).call('messenger_save', { book_id: VG, mode: 'bat' });
await api.sql(`update fb_leads set script_sent_at = null, script_ad_id = null`);
await hook(adMsg('333', 'Cho em hỏi mẫu này'));
let out = sentTo('333');
C('Bật: gửi lần lượt chuỗi tin đã soạn, tin cuối kèm câu hỏi gợi ý',
  out.map((m) => (m.attachment ? 'anh' : m.quick_replies ? 'ket' : m.text === script.greeting ? 'chao' : 'tt')), ['chao', 'anh', 'tt', 'tt', 'ket']);
C('Tin chữ gửi đúng nội dung đã soạn', out[2].text, 'Lộc bình lam vẽ vàng H57\nGiá: 5.500.000đ / Cặp');
C('Ảnh tải lên Meta một lần, gửi bằng mã ảnh', [uploads.length, out[1].attachment.payload.attachment_id], [1, 'att-1']);
C('Mọi tin sổ gửi gắn metadata riêng', out.every((m) => m.metadata === 'so-ban-hang'), true);
C('Nút câu hỏi trỏ về đúng kịch bản', out[4].quick_replies.map((q) => [q.title, q.payload]), [['Giá bao nhiêu ạ?', `faq:${S1.id}:start:0`], ['Giao hàng thế nào?', `faq:${S1.id}:start:1`]]);
let leads = await api.as(sale).call('fb_leads', { book_id: VG });
let L = leads.rows.find((l) => l.psid === '333');
C('Khách Messenger: đến từ quảng cáo, tên đọc từ Meta, chưa tư vấn', [L.ad_id, L.ad_title, L.name, L.status, L.script_name, L.in_count], [AD, 'Bộ đồ thờ men lam', 'Nguyễn Văn An', 'moi', 'Bộ lộc bình lam vàng', 2]);
await hook(adMsg('333', 'Còn hàng không ạ'));
C('Cùng quảng cáo trong ngày: không gửi lại kịch bản', sentTo('333').length, 5);
await hook(adMsg('444'));
C('Khách khác: dùng lại ảnh đã tải, không tải lại', [sentTo('444').length, uploads.length], [5, 1]);
await hook(msg('333', 'Giá bao nhiêu ạ?', { quick_reply: { payload: `faq:${S1.id}:0` } }));
out = sentTo('333');
C('Khách bấm câu hỏi gợi ý: gửi câu trả lời, giữ các nút', [out.length, out[5].text, out[5].quick_replies.length], [6, 'Dạ giá đã gồm đóng gói chống vỡ ạ.', 2]);
await hook(msg('333', 'sđt em 0912 345 678 nhé'));
C('SĐT trong tin khách: tự điền', (await api.as(sale).call('fb_lead', { book_id: VG, id: L.id })).phone, '0912345678');
await hook({ object: 'page', entry: [{ id: PAGE, messaging: [{ sender: { id: PAGE }, recipient: { id: '333' }, message: { is_echo: true, metadata: 'so-ban-hang', text: 'tin tự động' } }] }] });
C('Tin sổ tự gửi không tính là tư vấn', (await api.as(sale).call('fb_lead', { book_id: VG, id: L.id })).status, 'moi');
const echo = (text, timestamp) => hook({ object: 'page', entry: [{ id: PAGE, messaging: [{ sender: { id: PAGE }, recipient: { id: '333' }, timestamp, message: { is_echo: true, app_id: 263902037430900, text } }] }] });
await echo('Dạ bên em có thể điều chỉnh theo kích thước ban thờ ạ', Date.now() + 1500);
L = await api.as(sale).call('fb_lead', { book_id: VG, id: L.id });
C('Page tự trả lời ngay sau tin khách (AI / trả lời tự động của Meta): không tính là tư vấn', [L.status, !!L.last_out_at, L.items.at(-1).who], ['moi', false, 'tu_dong']);
await echo('Dạ em gửi chị báo giá ạ', Date.now() + 60_000);
L = await api.as(sale).call('fb_lead', { book_id: VG, id: L.id });
C('Nhân viên trả lời trong hộp thư Meta: tự chuyển đã tư vấn', [L.status, !!L.last_out_at], ['da_tu_van', true]);
C('Xem lại tin nhắn của khách theo thứ tự', L.items.filter((m) => m.dir === 'in').map((m) => m.text).slice(-2), ['Giá bao nhiêu ạ?', 'sđt em 0912 345 678 nhé']);

G('Lọc, cập nhật khách');
await E('Trạng thái lạ bị chặn', () => api.as(sale).call('fb_lead_update', { book_id: VG, id: L.id, status: 'xyz' }), 'không hợp lệ');
await api.as(sale).call('fb_lead_update', { book_id: VG, id: L.id, status: 'tiem_nang', note: 'Ban thờ 2m16' });
leads = await api.as(sale).call('fb_leads', { book_id: VG, status: 'tiem_nang' });
await api.as(mkt).call('fb_lead_update', { book_id: VG, id: L.id, note: 'Ban thờ 2m16, hẹn gọi lại' });
C('Nhân viên marketing cập nhật được khách Messenger', (await api.as(mkt).call('fb_lead', { book_id: VG, id: L.id })).note, 'Ban thờ 2m16, hẹn gọi lại');
C('Lọc theo trạng thái, đếm từng trạng thái', [leads.rows.map((l) => l.psid), leads.counts.tiem_nang, leads.counts.moi], [['333'], 1, leads.counts.moi]);
C('Tìm không dấu theo tên', (await api.as(sale).call('fb_leads', { book_id: VG, q: 'nguyen van an' })).rows.length >= 1, true);
C('Lọc theo quảng cáo', (await api.as(sale).call('fb_leads', { book_id: VG, ad_id: AD })).rows.map((l) => l.psid).sort(), ['333', '444']);
C('Danh sách quảng cáo có số khách', leads.ads.find((a) => a.ad_id === AD)?.n, 2);
const made = await api.as(owner).call('fb_lead_to_customer', { book_id: VG, id: L.id });
const cust = (await api.sql(`select name, phone, stage from customers where id = ?`, [made.customer_id]))[0];
C('Tạo khách hàng trong sổ từ khách Messenger', cust, { name: 'Nguyễn Văn An', phone: '0912345678', stage: 'tu_van' });
C('Khách Messenger gắn với khách hàng', made.customer_code != null, true);

G('Gửi tay, thử, lỗi');
const sentBefore = sentTo('333').length;
await api.as(sale).call('fb_lead_send_script', { book_id: VG, id: L.id });
flushMessengerSoon();   // máy chủ thật: http.js đẩy hàng đợi sau mỗi lần ghi
await repliesSettled();
C('Nhân viên gửi lại kịch bản cho khách', sentTo('333').length - sentBefore, 5);
await api.as(owner).call('messenger_save', { book_id: VG, mode: 'thu' });
await hook(msg('555', `#thu ${AD}`));
C('Chế độ thử: "<từ khóa> <mã quảng cáo>" chạy thử kịch bản', sentTo('555').length, 5);
await hook(adMsg('666'));
C('Chế độ thử: khách thật bấm quảng cáo không nhận kịch bản', sentTo('666').length, 0);
await api.as(owner).call('messenger_save', { book_id: VG, mode: 'bat' });
graphFails = true;
await hook(adMsg('777'));
graphFails = false;
const L7 = (await api.as(sale).call('fb_leads', { book_id: VG, q: '' })).rows.find((l) => l.psid === '777');
const ev7 = (await api.as(sale).call('fb_lead', { book_id: VG, id: L7.id })).items.find((m) => m.dir === 'sys' && m.err);
C('Meta báo lỗi khi gửi kịch bản: ghi lỗi, cho gửi lại lần sau', [!!ev7, L7.script_sent_at], [true, null]);
await hook({ object: 'page', entry: [{ id: PAGE, messaging: [{ sender: { id: '888' }, recipient: { id: PAGE }, referral: { source: 'ADS', type: 'OPEN_THREAD', ad_id: AD } }] }] });
C('Khách cũ bấm lại quảng cáo (chưa nhắn gì): vẫn gửi kịch bản', sentTo('888').length, 5);
await api.as(owner).call('fb_script_save', { ...script(), id: S1.id, active: false });
await hook(adMsg('999'));
C('Kịch bản đang tắt: không gửi', sentTo('999').length, 0);
const AD2 = '120000000002';
const S2 = (await api.as(owner).call('fb_script_save', { book_id: VG, ad_id: AD2, name: 'Chờ như người thật', natural: false,
  steps: [say('Dạ em chào anh/chị ạ'), say('Em gửi anh/chị mẫu ạ', 1)], replies: [] })).scripts.find((x) => x.ad_id === AD2);
let t0 = Date.now();
await hook(adMsg('1212', 'Tư vấn giúp em', AD2));
const typing = sent.filter((x) => x.body.recipient.id === '1212').map((x) => x.body.sender_action || 'tin');
C('Tin có thời gian chờ: hiện "đang soạn tin…" rồi mới gửi', [typing, Date.now() - t0 >= 1000, S2.natural], [['tin', 'typing_on', 'tin'], true, false]);
await api.sql(`insert into fb_ad_scripts (id, book_id, ad_id, name, greeting, closing, replies, created_at, updated_at) values ('cu', ?, '120000000003', 'Kiểu cũ', 'Chào cũ', 'Kết cũ', ?, 'x', 'x')`,
  [VG, JSON.stringify([{ q: 'Giá?', a: 'Giá cũ' }])]);
full = await api.as(owner).call('fb_script_get', { book_id: VG, id: 'cu' });
C('Kịch bản soạn kiểu cũ đọc thành chuỗi tin', [full.nodes[0].steps.map((s) => s.text), full.nodes[1].steps[0].text], [['Chào cũ', 'Kết cũ'], 'Giá cũ']);
await api.as(owner).call('fb_script_delete', { book_id: VG, id: S1.id });
C('Xóa kịch bản xóa luôn ảnh', (await api.sql(`select count(*) n from fb_script_images where script_id = ?`, [S1.id]))[0].n, 0);

G('Kịch bản rẽ nhánh');
const node = (id, title, text, buttons = [], x = {}) => ({ id, title, steps: [say(text)], buttons, ...x });
const flow = [
  node('start', 'Hỏi men', 'Anh/chị quan tâm dòng men nào ạ?', [{ q: 'Men lam', to: 'size' }, { q: 'Men hoàng thổ', to: 'size' }]),
  node('size', 'Hỏi kích thước', 'Ban thờ nhà mình cỡ nào ạ?', [{ q: 'Ban thờ chung cư', to: 'phone' }, { q: 'Ban thờ lớn', to: 'phone' }]),
  node('phone', 'Xin SĐT', 'Anh/chị cho em xin SĐT để gửi báo giá ạ', [], { ask: 'phone', after: 'thanks' }),
  node('thanks', 'Cảm ơn', 'Em cảm ơn, em gửi báo giá ngay ạ')];
await E('Nút phải trỏ tới bước có trong kịch bản', () => api.as(owner).call('fb_script_save', { book_id: VG, ad_id: 'page', name: 'Lỗi',
  nodes: [node('start', 'Đầu', 'Chào', [{ q: 'Men lam', to: 'khong_co' }])] }), 'chưa chọn bước tiếp theo');
const PS = (await api.as(owner).call('fb_script_save', { book_id: VG, ad_id: 'page', name: 'Tư vấn ban thờ', natural: false, nodes: flow })).page_script;
await hook(msg('2020', 'Chào shop'));
let o = sentTo('2020');
C('Khách nhắn thẳng vào Page lần đầu: gửi kịch bản chung kèm nút chọn', [o.length, o[0].text, o[0].quick_replies.map((q) => q.title)], [1, 'Anh/chị quan tâm dòng men nào ạ?', ['Men lam', 'Men hoàng thổ']]);
await hook(msg('2020', 'Men lam', { quick_reply: { payload: o[0].quick_replies[0].payload } }));
o = sentTo('2020');
C('Khách chọn một nhánh: gửi bước tiếp theo', o.at(-1).text, 'Ban thờ nhà mình cỡ nào ạ?');
await hook(msg('2020', 'Ban thờ chung cư', { quick_reply: { payload: o.at(-1).quick_replies[0].payload } }));
o = sentTo('2020');
C('Bước xin SĐT có nút gửi số điện thoại của Messenger', [o.at(-1).text, o.at(-1).quick_replies[0].content_type], ['Anh/chị cho em xin SĐT để gửi báo giá ạ', 'user_phone_number']);
await hook(msg('2020', '0987654321', { quick_reply: { payload: '0987654321' } }));
o = sentTo('2020');
const L20 = (await api.as(sale).call('fb_leads', { book_id: VG, q: '' })).rows.find((l) => l.psid === '2020');
const D20 = await api.as(sale).call('fb_lead', { book_id: VG, id: L20.id });
C('Khách để lại SĐT: ghi SĐT, chuyển tiềm năng, gửi bước cảm ơn, ghi các lựa chọn', [o.at(-1).text, D20.phone, D20.status, D20.choices.map((c) => c.q)],
  ['Em cảm ơn, em gửi báo giá ngay ạ', '0987654321', 'tiem_nang', ['Men lam', 'Ban thờ chung cư', 'Để lại SĐT 0987654321']]);
await hook(msg('2020', 'Còn mẫu khác không ạ'));
C('Khách nhắn tiếp: không gửi lại kịch bản chung', sentTo('2020').length, o.length);
const vnH = (d) => `${String((new Date(Date.now() + 7 * 3600e3).getUTCHours() + d + 24) % 24).padStart(2, '0')}:00`;
const away = (x) => api.as(owner).call('fb_script_save', { book_id: VG, ad_id: 'away', name: 'Ngoài giờ', natural: false, nodes: [node('start', 'Ngoài giờ', 'Dạ hiện đã ngoài giờ làm việc ạ')], ...x });
await E('Giờ làm việc sai dạng', () => away({ hours: '8h-21h' }), 'Giờ làm việc');
const AW = (await away({ hours: `${vnH(1)}-${vnH(2)}` })).away_script;
C('Lưu tin ngoài giờ kèm giờ làm việc, không lẫn vào danh sách quảng cáo', [AW.hours, (await api.as(sale).call('fb_scripts', { book_id: VG })).ads.some((a) => a.ad_id === 'away')], [`${vnH(1)}-${vnH(2)}`, false]);
await hook(msg('2020', 'Shop ơi'));
C('Khách nhắn ngoài giờ, không kịch bản nào trả lời: gửi tin ngoài giờ', sentTo('2020').at(-1).text, 'Dạ hiện đã ngoài giờ làm việc ạ');
const n20 = sentTo('2020').length;
await hook(msg('2020', 'Alo'));
C('Nhắn tiếp trong 12 giờ: không gửi lại tin ngoài giờ', sentTo('2020').length, n20);
await api.sql(`update fb_outbox set created_at = '2000-01-01T00:00:00.000Z' where ref = ?`, [AW.id]);
await away({ id: AW.id, hours: `${vnH(-1)}-${vnH(1)}` });
await hook(msg('2020', 'Còn hàng không ạ'));
C('Trong giờ làm việc: không gửi tin ngoài giờ', sentTo('2020').length, n20);
await api.as(owner).call('fb_script_delete', { book_id: VG, id: AW.id });
await api.as(owner).call('fb_script_delete', { book_id: VG, id: PS.id });
await E('Nhân viên không xóa được dữ liệu khách', () => api.as(sale).call('fb_lead_delete', { book_id: VG, id: L7.id }), 'Quản lý sổ');
const del = await api.as(owner).call('fb_lead_delete', { book_id: VG, id: L7.id });
const left = (await api.as(sale).call('fb_leads', { book_id: VG, q: '' })).rows.some((l) => l.psid === '777');
C('Khách yêu cầu xóa dữ liệu: xóa khách và nhật ký tin nhắn', [del.events > 0, left, (await settings()).events.some((e) => e.sender_id === '777'),
  (await api.sql(`select count(*) n from fb_messages where psid = '777'`))[0].n], [true, false, false, 0]);

G('Hộp thư');
let inbox = await api.as(sale).call('fb_leads', { book_id: VG, status: 'cho_tra_loi' });
C('Lọc khách đang chờ trả lời', [inbox.rows.length > 0, inbox.rows.every((l) => l.waiting), inbox.waiting], [true, true, inbox.rows.length]);
C('Dòng khách có tin cuối để xem trước', !!inbox.rows[0].preview?.text, true);

G('Đồng bộ hội thoại cũ');
await api.as(owner).call('messenger_save', { book_id: VG, page_token: 'user-token' });
await E('Thủ kho không đồng bộ được', () => api.as(kho).call('fb_sync_start', { book_id: VG }), 'chưa được cấp quyền');
await api.sql(`insert into fb_messages (book_id, psid, mid, dir, who, text, created_at) values (?, '9002', 'ev:1', 'in', 'khach', '[Nhãn dán]', '2026-11-20T08:00:30.000Z')`, [VG]);
C('Bấm đồng bộ: xếp việc', (await api.as(sale).call('fb_sync_start', { book_id: VG })).status, 'cho');
syncMessengerSoon(); await syncSettled();
inbox = await api.as(sale).call('fb_leads', { book_id: VG, q: '' });
C('Đồng bộ xong: đủ 3 hội thoại qua 2 trang', [inbox.sync.status, inbox.sync.count], ['xong', 3]);
C('Dán nhầm mã người dùng: tự đổi sang mã Page và lưu lại', (await api.sql(`select page_token from messenger_pages where book_id = ?`, [VG]))[0].page_token, 'page-from-user');
const o1 = inbox.rows.find((l) => l.psid === '9001');
C('Khách cũ: tên, SĐT trong tin, đã được trả lời, số tin', [o1.name, o1.phone, o1.status, o1.in_count], ['Trần Thị Cũ', '0987654321', 'da_tu_van', 2]);
C('Khách cũ: đủ tin hai chiều theo thời gian (kéo nhiều trang tin)', (await api.as(sale).call('fb_lead', { book_id: VG, id: o1.id })).items.map((m) => [m.dir, m.text]),
  [['in', 'Còn hàng không shop'], ['out', 'Dạ còn ạ'], ['in', 'sđt 0987 654 321']]);
const o2 = inbox.rows.find((l) => l.psid === '9002');
C('Khách chỉ gửi nhãn dán, chưa ai trả lời', [o2.status, o2.waiting, o2.preview.text], ['moi', true, '[Nhãn dán]']);
C('Tin chép từ nhật ký cũ trùng tin kéo về: chỉ giữ một bản', (await api.sql(`select mid from fb_messages where psid = '9002'`)).map((m) => m.mid), ['mc3a']);
const a333 = inbox.rows.find((l) => l.psid === '333');
C('Khách đã có: giữ trạng thái, thêm tin cũ, ngày nhắn đầu lùi về', [a333.status, a333.first_at.slice(0, 10)], ['tiem_nang', '2026-10-01']);
await api.as(sale).call('fb_sync_start', { book_id: VG });
failConvAfter = 'P2';
syncMessengerSoon(); await syncSettled();
let sy = (await api.as(sale).call('fb_leads', { book_id: VG })).sync;
C('Meta giới hạn số lần đọc: tạm dừng, hẹn chạy tiếp', [sy.status, !!sy.next_at, /giới hạn/.test(sy.note)], ['cho', true, true]);
await api.sql(`update messenger_pages set sync_next_at = '2000-01-01'`);
await api.sql(`insert into fb_messages (book_id, psid, mid, dir, who, text, created_at) select book_id, psid, 'ev:2', dir, 'nhan_vien', text, created_at from fb_messages where psid = '9001' and mid = 'mc1b'`);
syncMessengerSoon(); await syncSettled();
sy = (await api.as(sale).call('fb_leads', { book_id: VG })).sync;
C('Chạy tiếp từ trang dở, đồng bộ lại không nhân đôi tin', [sy.status, (await api.sql(`select count(*) n from fb_messages where psid = '9001'`))[0].n], ['xong', 3]);
C('Kéo xong: dọn cả bản chép trùng ở khách đã kéo lượt trước, giữ người gửi', (await api.sql(`select mid, who from fb_messages where psid = '9001' and dir = 'out'`)).map((m) => [m.mid, m.who]), [['mc1b', 'nhan_vien']]);

G('Ảnh trong hội thoại');
const thread = async (psid) => { const l = (await api.as(sale).call('fb_leads', { book_id: VG })).rows.find((x) => x.psid === psid); return api.as(sale).call('fb_lead', { book_id: VG, id: l.id }); };
C('Nhãn dán kéo về có địa chỉ ảnh', (await thread('9002')).items.find((m) => m.dir === 'in').atts, [{ type: 'sticker', url: 'https://x/sticker.png' }]);
await api.sql(`insert into fb_messages (book_id, psid, mid, dir, who, text, created_at, source) values (?, '9001', 'm_old', 'in', 'khach', '[Ảnh]', '2026-11-01T05:00:00.000Z', 'dong_bo')`, [VG]);
let th = await thread('9001');
C('Tin ảnh kéo về trước đây (chỉ có chữ [Ảnh]): báo cần đọc ảnh', th.items.find((m) => m.text === '[Ảnh]').pending, true);
C('Mở hội thoại: xếp đọc lại ảnh từ Meta', (await api.as(sale).call('fb_media_load', { book_id: VG, id: th.id })).queued, 1);
flushMessengerSoon(); await repliesSettled();
th = await thread('9001');
const img = th.items.find((m) => m.text === '[Ảnh]');
C('Đọc xong: có ảnh và ảnh nhỏ, hết chờ', [img.atts, !!img.pending], [[{ type: 'image', url: 'https://cdn/anh.jpg', preview: 'https://cdn/nho.jpg' }], false]);
C('Ảnh hết hạn: đọc lại lần nữa', (await api.as(sale).call('fb_media_load', { book_id: VG, id: th.id, again: true })).queued, 1);
flushMessengerSoon(); await repliesSettled();

await api.sql(`insert into fb_messages (book_id, psid, mid, dir, who, text, created_at) values (?, '9001', 'ev:99', 'out', 'nhan_vien', '[image, fallback]', '2026-11-01T06:00:00.000Z')`, [VG]);
C('Tin ghi kiểu cũ "[image, fallback]" hiện bằng tiếng Việt', (await thread('9001')).items.find((m) => m.k && m.at === '2026-11-01T06:00:00.000Z').text, '[Ảnh] [Chia sẻ]');

await api.sql(`update fb_leads set name = null where psid = '9002'`);
await api.sql(`insert into fb_outbox (book_id, lead_id, psid, kind, created_at) select book_id, id, psid, 'profile', '2026-12-09T00:00:00Z' from fb_leads where psid = '9002'`);
flushMessengerSoon(); await repliesSettled();
C('Tên khách đọc trong hội thoại của Page (không cần duyệt quyền hồ sơ)', (await api.sql(`select name from fb_leads where psid = '9002'`))[0].name, 'Lê Văn Mới');

G('Quảng cáo của Page');
let ads = await api.as(mkt).call('fb_scripts', { book_id: VG });
C('Quảng cáo khách đã bấm có trong danh sách, kèm tiêu đề khách thấy', [ads.ads.find((a) => a.ad_id === AD)?.title, ads.ads_sync.ready], ['Bộ đồ thờ men lam', false]);
await E('Chưa có mã đọc quảng cáo', () => api.as(mkt).call('fb_ads_sync', { book_id: VG }), 'mã đọc quảng cáo');
await E('Mã đọc quảng cáo dán nhầm khóa bí mật bị chặn', () => api.as(owner).call('messenger_save', { book_id: VG, ads_token: 'a1b2c3d4e5f6a7b8c9d0a1b2c3d4e5f6' }), 'khóa bí mật');
s = await api.as(owner).call('messenger_save', { book_id: VG, ads_token: 'ads-short' });
C('Lưu mã đọc quảng cáo: xếp kéo, không trả mã về', [s.has_ads_token, s.ads.status, JSON.stringify(s).includes('ads-short')], [true, 'cho', false]);
adsMessengerSoon(); await adsSettled();
s = await settings();
C('Kéo xong quảng cáo của Page (bỏ quảng cáo Page khác)', [s.ads.status, s.ads.count, /TK Vũ Gia/.test(s.ads.note)], ['xong', 2, true]);
C('Mã ngắn hạn đổi sang mã dài hạn và lưu lại', (await api.sql(`select ads_token from messenger_pages where book_id = ?`, [VG]))[0].ads_token, 'long-user-token');
ads = await api.as(mkt).call('fb_scripts', { book_id: VG });
const qa = ads.ads.find((a) => a.ad_id === AD);
C('Quảng cáo đầy đủ: tên, chiến dịch, nhóm, nội dung, ảnh, bài viết, chi tiêu, lượt trò chuyện, khách trong sổ, giữ tiêu đề khách thấy',
  [qa.name, qa.campaign_name, qa.adset_name, qa.body, qa.image_url, qa.post_id, qa.spend, qa.msg_starts, qa.leads > 0, qa.title, qa.status, qa.from_meta],
  ['QC lộc bình', 'Tin nhắn T12', 'Hà Nội 30-55', 'Bộ lộc bình men lam', 'https://cdn/qc.jpg', '555', 150000, 12, true, 'Bộ đồ thờ men lam', 'ACTIVE', true]);
const qv = ads.ads.find((a) => a.ad_id === '120000000009');
C('Quảng cáo chưa có khách nhắn cũng có (ảnh bìa video, nội dung)', [qv.name, qv.status, qv.image_url, qv.body, qv.leads, qv.script], ['Reel bàn thờ', 'PAUSED', 'https://cdn/v.jpg', 'Bàn thờ', 0, null]);
C('Quảng cáo của Page khác không lấy', ads.ads.some((a) => a.ad_id === '120000000005'), false);
C('Quảng cáo đang chạy xếp trước', ads.ads[0].status, 'ACTIVE');
const l333 = (await api.as(sale).call('fb_leads', { book_id: VG })).rows.find((x) => x.psid === '333');
C('Hộp thư: khách hiện tên quảng cáo, chiến dịch', [l333.ad_name, l333.ad_campaign], ['QC lộc bình', 'Tin nhắn T12']);
C('Hồ sơ khách: chi tiết quảng cáo', (await api.as(sale).call('fb_lead', { book_id: VG, id: l333.id })).ad.msg_starts, 12);
C('Bấm cập nhật: xếp kéo lại', (await api.as(mkt).call('fb_ads_sync', { book_id: VG })).status, 'cho');
adsMessengerSoon(); await adsSettled();
await E('Thủ kho không kéo quảng cáo', () => api.as(kho).call('fb_ads_sync', { book_id: VG }), 'chưa được cấp quyền');

G('Phân tích');
const fst = await api.as(sale).call('fb_stats', { book_id: VG, days: 90 });
C('Phân tích 90 ngày: chuỗi ngày, bản đồ giờ, tỉ lệ trả lời, thời gian trả lời', [fst.series.length, fst.heat.length, fst.heat[0].length, fst.kpi.reply_rate > 0, fst.kpi.responses > 0, fst.kpi.new_leads > 0],
  [90, 7, 24, true, true, true]);
C('Phân tích: khách theo quảng cáo', fst.ads.some((a) => a.ad_id === AD), true);
await E('Thủ kho không xem phân tích', () => api.as(kho).call('fb_stats', { book_id: VG }), 'chưa được cấp quyền');

G('Khách cần chăm sóc lại');
const ago_ = (d) => new Date(Date.now() - d * 86400e3).toISOString();
const care = async (psid, quiet) => { const r = await api.as(sale).call('fb_leads', { book_id: VG, status: 'cham_soc', ...(quiet ? { quiet } : {}) }); return [r.care, r.rows.some((l) => l.psid === psid)]; };
await api.sql(`insert into fb_leads (id, book_id, psid, name, status, first_at, last_in_at, last_out_at, in_count, updated_at) values ('care1', ?, '5050', 'Khách im lặng', 'da_tu_van', ?, ?, ?, 1, ?)`, [VG, ago_(4), ago_(4), ago_(2), ago_(2)]);
await api.sql(`insert into fb_messages (book_id, psid, mid, dir, who, text, created_at) values (?, '5050', 'cc1', 'in', 'khach', 'Bàn thờ 1m97 giá sao ạ', ?), (?, '5050', 'cc2', 'out', 'nhan_vien', 'Dạ cho em xin SĐT ạ', ?)`, [VG, ago_(4), VG, ago_(2)]);
C('Page nhắn cuối, khách im 2 ngày: vào danh sách chăm sóc lại', (await care('5050'))[1], true);
C('Chọn im lặng từ 3 ngày: chưa tới', (await care('5050', 3))[1], false);
await api.sql(`update fb_messages set created_at = ? where mid = 'cc2'`, [ago_(31)]);
C('Page nhắn cuối quá 30 ngày: không nhắc nữa', (await care('5050'))[1], false);
await api.sql(`update fb_messages set created_at = ? where mid = 'cc2'`, [ago_(2)]);
const c1 = await api.as(sale).call('fb_lead', { book_id: VG, id: 'care1' });
C('Hồ sơ khách: cần chăm sóc, mốc tin cuối của Page, còn nhắn được trên Meta', [c1.care, c1.quiet_at.slice(0, 10), c1.agent_open], [true, ago_(2).slice(0, 10), true]);
await api.as(sale).call('fb_lead_care', { book_id: VG, id: 'care1' });
C('Bấm đã chăm sóc: rời danh sách', (await care('5050'))[1], false);
await api.sql(`update fb_leads set care_at = ? where id = 'care1'`, [ago_(1.8)]);
await api.sql(`insert into fb_messages (book_id, psid, mid, dir, who, text, created_at) values (?, '5050', 'cc3', 'out', 'nhan_vien', 'Anh/chị còn quan tâm mẫu ban thờ không ạ', ?)`, [VG, ago_(1.5)]);
C('Page nhắn lại mà khách vẫn im: quay lại danh sách', (await care('5050'))[1], true);
await api.sql(`insert into fb_messages (book_id, psid, mid, dir, who, text, created_at) values (?, '5050', 'cc4', 'in', 'khach', 'Để mình xem đã', ?)`, [VG, ago_(1.2)]);
C('Khách trả lời: không còn cần chăm sóc lại', (await care('5050'))[1], false);
await api.sql(`insert into fb_messages (book_id, psid, mid, dir, who, text, created_at) values (?, '5050', 'cc5', 'out', 'nhan_vien', 'Dạ vâng ạ', ?)`, [VG, ago_(1.1)]);
await api.sql(`update fb_leads set status = 'chot_don' where id = 'care1'`);
C('Khách đã chốt đơn: không nhắc chăm sóc', (await care('5050'))[1], false);
await E('Thủ kho không đánh dấu được', () => api.as(kho).call('fb_lead_care', { book_id: VG, id: 'care1' }), 'chưa được cấp quyền');

G('Tự động hóa');
await api.as(owner).call('messenger_save', { book_id: VG, mode: 'bat' });
const anode = (id, title, text, buttons = []) => ({ id, title, steps: text ? [say(text)] : [], buttons });
const kwScript = (x = {}) => ({ book_id: VG, ad_id: 'kw:new', name: 'Địa chỉ cửa hàng', keywords: ['địa chỉ', 'ở đâu', 'Địa Chỉ'], steps: [say('Dạ cửa hàng ở 18 Cao Giang, Bát Tràng ạ.')], ...x });
await E('Từ khóa: cần ít nhất một từ khóa', () => api.as(owner).call('fb_script_save', kwScript({ keywords: [' '] })), 'ít nhất một từ khóa');
await E('Nhân viên bán hàng không thêm được từ khóa', () => api.as(sale).call('fb_script_save', kwScript()), 'Sửa kịch bản');
let auto = await api.as(owner).call('fb_script_save', kwScript());
const kw1 = auto.keyword_scripts[0];
C('Lưu mục từ khóa: tự đặt mã, bỏ từ khóa trùng (không dấu, hoa thường)', [auto.keyword_scripts.length, kw1.keywords, auto.ads.some((a) => a.ad_id.startsWith('kw:'))], [1, ['địa chỉ', 'ở đâu'], false]);
let n0 = sent.length;
await hook(msg('7001', 'Shop ở đâu vậy ạ'));
C('Tin chứa từ khóa: gửi câu trả lời của mục từ khóa', sent.slice(n0).map((x) => x.body.message?.text).filter(Boolean), ['Dạ cửa hàng ở 18 Cao Giang, Bát Tràng ạ.']);
n0 = sent.length;
await hook(msg('7001', 'ở đâu thế'));
await hook(msg('7002', 'Đâu rồi'));
await hook(msg('7002', 'diachi'));
await hook(msg('7002', 'Shop ở đâu, gọi em số 0987 654 321'));
C('Cùng khách nhắn lại trong 10 phút: không gửi lặp; chỉ khớp trọn từ khóa; tin có SĐT không tính', sent.slice(n0).filter((x) => x.body.message?.text).length, 0);
auto = await api.as(owner).call('fb_script_active', { book_id: VG, id: kw1.id, active: false });
n0 = sent.length;
await hook(msg('7003', 'địa chỉ shop'));
C('Tắt mục từ khóa: không gửi nữa', [auto.keyword_scripts[0].active, sent.slice(n0).filter((x) => x.body.message?.text).length], [false, 0]);
await api.as(owner).call('messenger_save', { book_id: VG, mode: 'thu' });
n0 = sent.length;
await hook(msg('7004', '#thu cho xin địa chỉ'));
C('Chế độ thử: "#thu <câu>" chạy cả mục từ khóa đang tắt', sent.slice(n0).map((x) => x.body.message?.text).filter(Boolean), ['Dạ cửa hàng ở 18 Cao Giang, Bát Tràng ạ.']);
await api.as(owner).call('messenger_save', { book_id: VG, mode: 'bat' });

const ice = (buttons) => ({ book_id: VG, ad_id: 'ice', name: 'Câu hỏi thường gặp', nodes: [anode('start', 'Câu hỏi', '', buttons),
  anode('a', 'Địa chỉ', 'Dạ 18 Cao Giang, Bát Tràng ạ.'), anode('g', 'Giờ', 'Dạ bên em mở cửa 8h–21h ạ.')] });
await E('Câu hỏi thường gặp tối đa 4 câu', () => api.as(owner).call('fb_script_save', ice(['1', '2', '3', '4', '5'].map((q) => ({ q: `Câu ${q}`, to: 'a' })))), 'tối đa 4');
n0 = sent.length;
auto = await api.as(owner).call('fb_script_save', ice([{ q: 'Cửa hàng Gốm Vũ Gia ở đâu ạ, em muốn qua xem hàng?', to: 'a' }, { q: 'Giờ mở cửa?', to: 'g' }]));
flushMessengerSoon(); await repliesSettled();
let prof = sent.slice(n0).find((x) => x.url.includes('/me/messenger_profile'));
const iceIds = prof?.body.ice_breakers?.[0]?.call_to_actions || [];
C('Lưu câu hỏi thường gặp (câu dài hơn nút thường): đẩy lên Messenger Profile của Page', [iceIds.map((x) => x.question), (await api.as(owner).call('fb_scripts', { book_id: VG })).ice_sync.status],
  [['Cửa hàng Gốm Vũ Gia ở đâu ạ, em muốn qua xem hàng?', 'Giờ mở cửa?'], 'xong']);
n0 = sent.length;
await hook({ object: 'page', entry: [{ id: PAGE, messaging: [{ sender: { id: '7005' }, recipient: { id: PAGE }, timestamp: Date.now(), postback: { mid: 'pb1', title: 'Giờ mở cửa?', payload: iceIds[1]?.payload } }] }] });
C('Khách bấm câu hỏi thường gặp: gửi câu trả lời', sent.slice(n0).map((x) => x.body.message?.text).filter(Boolean), ['Dạ bên em mở cửa 8h–21h ạ.']);
n0 = sent.length;
await api.as(owner).call('fb_script_delete', { book_id: VG, id: auto.ice_script.id });
flushMessengerSoon(); await repliesSettled();
prof = sent.slice(n0).find((x) => x.url.includes('/me/messenger_profile'));
C('Xóa câu hỏi thường gặp: gỡ khỏi Page', prof?.body, { fields: ['ice_breakers'] });

await E('Không giao khách cho người không xem được Messenger', () => api.as(owner).call('fb_assign_save', { book_id: VG, user_id: kho }), 'chưa được xem Messenger');
auto = await api.as(owner).call('fb_assign_save', { book_id: VG, user_id: owner });
await hook(msg('7006', 'Chào shop'));
const mine = await api.as(owner).call('fb_leads', { book_id: VG, mine: true });
C('Khách mới giao cho người phụ trách, lọc "Khách của tôi"', [auto.assign_to === owner, mine.rows.map((l) => l.psid), mine.mine], [true, ['7006'], 1]);
const l7006 = mine.rows[0];
await api.as(owner).call('fb_lead_update', { book_id: VG, id: l7006.id, assignee: null });
C('Đổi người phụ trách của một khách', (await api.as(owner).call('fb_leads', { book_id: VG, mine: true })).mine, 0);
await api.as(owner).call('fb_assign_save', { book_id: VG, user_id: null });

const pageSc = await api.as(owner).call('fb_script_save', { book_id: VG, ad_id: 'page', name: 'Tin trả lời tự động', steps: [say('Dạ Gốm Vũ Gia chào anh/chị ạ.')] });
n0 = sent.length;
await hook(msg('7007', 'Alo'));
C('Bot tư vấn tắt: khách nhắn lần đầu nhận tin trả lời tự động', sent.slice(n0).map((x) => x.body.message?.text).filter(Boolean), ['Dạ Gốm Vũ Gia chào anh/chị ạ.']);
C('Danh sách tự động hóa đếm số lần chạy 7 ngày', [pageSc.page_script.runs, (await api.as(owner).call('fb_scripts', { book_id: VG })).page_script.runs], [0, 1]);

finish('Messenger');
