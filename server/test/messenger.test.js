// Kiểm thử kết nối Facebook Messenger: chỉ chủ sổ cấu hình, không lộ mã truy cập, Meta xác minh địa chỉ, chữ ký webhook,
// nhật ký tin, chế độ thử chỉ trả lời tin có từ khóa — chạy: node test/messenger.test.js
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

Object.assign(process.env, { NODE_ENV: 'test', JWT_SECRET: 'test-secret', DATA_DIR: path.join(os.tmpdir(), 'gomsu-messenger-test') });
const { freshDb, makeApi, suite, finish } = await import('./harness.js');
const { createServer } = await import('../src/http.js');
const { repliesSettled, flushMessengerSoon } = await import('../src/services/messenger.js');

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

G('Kịch bản quảng cáo');
const AD = '120000000001';
await api.as(owner).call('import_products', { book_id: VG, rows: [
  { sku: 'LB01', name: 'Lộc bình lam vẽ vàng H57', category: 'Lộc bình', size: 'H57', color: 'Lam vẽ vàng 24k', unit: 'Cặp', price1: 5500000 },
  { sku: 'BH18', name: 'Bát hương rồng Ø18', category: 'Bát hương', color: 'Men lam', unit: 'Cái', price1: 550000 }] });
await api.sql(`update products set images = ? where book_id = ? and sku = 'LB01'`, [JSON.stringify(['data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==']), VG]);
const script = (x = {}) => ({ book_id: VG, ad_id: AD, name: 'Bộ lộc bình lam vàng', greeting: 'Dạ em chào anh/chị ạ. Mẫu anh/chị đang xem đây ạ:',
  products: ['LB01', 'bh18'], replies: [{ q: 'Giá bao nhiêu ạ?', a: 'Dạ giá đã gồm đóng gói chống vỡ ạ.' }, { q: 'Giao hàng thế nào?', a: 'Dạ bên em giao toàn quốc ạ.' }], ...x });
await E('Nhân viên bán hàng không sửa được kịch bản', () => api.as(sale).call('fb_script_save', script()), 'Sửa kịch bản');
await E('Mã quảng cáo phải là số', () => api.as(owner).call('fb_script_save', script({ ad_id: 'abc' })), 'chữ số');
await E('Nút câu hỏi tối đa 20 ký tự', () => api.as(owner).call('fb_script_save', script({ replies: [{ q: 'Câu hỏi này dài quá hai mươi ký tự', a: 'x' }] })), '20 ký tự');
await E('Mã hàng phải có trong sổ', () => api.as(owner).call('fb_script_save', script({ products: ['KHONG_CO'] })), 'KHONG_CO');
let sc = await api.as(owner).call('fb_script_save', script());
const S1 = sc.scripts[0];
C('Lưu kịch bản: mã hàng theo đúng Hàng hóa', [sc.scripts.length, S1.products, S1.replies.length, S1.active], [1, ['LB01', 'BH18'], 2, true]);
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
  if ((opts.method || 'GET') === 'GET') { profiles.push(u); return ok({ name: 'Nguyễn Văn An', id: '1' }); }
  if (u.endsWith('/me/message_attachments')) { uploads.push(opts.body.get('message')); return ok({ attachment_id: `att-${uploads.length}` }); }
  sent.push({ url: u, auth: opts.headers.Authorization, body: JSON.parse(opts.body) });
  return graphFails ? new Response(JSON.stringify({ error: { code: 10, message: 'Không có quyền' } }), { status: 400 }) : ok({ message_id: 'm' });
};
const adMsg = (sender, text = 'Tôi muốn biết thêm', ad = AD) => msg(sender, text, { referral: { source: 'ADS', type: 'OPEN_THREAD', ad_id: ad, ads_context_data: { ad_title: 'Bộ đồ thờ men lam' } } });
const sentTo = (id) => sent.filter((x) => x.body.recipient.id === id).map((x) => x.body.message);

await hook(adMsg('333'));
C('Chế độ tắt: khách bấm quảng cáo chỉ được ghi nhận, không gửi kịch bản', sentTo('333').length, 0);
await api.as(owner).call('messenger_save', { book_id: VG, mode: 'bat' });
await api.sql(`update fb_leads set script_sent_at = null, script_ad_id = null`);
await hook(adMsg('333', 'Cho em hỏi mẫu này'));
let out = sentTo('333');
C('Bật: gửi lời chào → ảnh → thông tin từng hàng → lời kết kèm câu hỏi gợi ý',
  out.map((m) => (m.attachment ? 'anh' : m.quick_replies ? 'ket' : m.text === script().greeting ? 'chao' : 'tt')), ['chao', 'anh', 'tt', 'tt', 'ket']);
C('Thông tin lấy từ Hàng hóa, có giá', out[2].text, 'Lộc bình lam vẽ vàng H57\nKích thước: H57\nMen: Lam vẽ vàng 24k\nGiá: 5.500.000đ / Cặp');
C('Ảnh tải lên Meta một lần, gửi bằng mã ảnh', [uploads.length, out[1].attachment.payload.attachment_id], [1, 'att-1']);
C('Mọi tin sổ gửi gắn metadata riêng', out.every((m) => m.metadata === 'so-ban-hang'), true);
C('Nút câu hỏi trỏ về đúng kịch bản', out[4].quick_replies.map((q) => [q.title, q.payload]), [['Giá bao nhiêu ạ?', `faq:${S1.id}:0`], ['Giao hàng thế nào?', `faq:${S1.id}:1`]]);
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
C('Page tự trả lời ngay sau tin khách (AI / trả lời tự động của Meta): không tính là tư vấn', [L.status, !!L.last_out_at, L.messages.at(-1).note], ['moi', false, 'Page trả lời tự động']);
await echo('Dạ em gửi chị báo giá ạ', Date.now() + 60_000);
L = await api.as(sale).call('fb_lead', { book_id: VG, id: L.id });
C('Nhân viên trả lời trong hộp thư Meta: tự chuyển đã tư vấn', [L.status, !!L.last_out_at], ['da_tu_van', true]);
C('Xem lại tin nhắn của khách theo thứ tự', L.messages.filter((m) => m.kind === 'tin_khach').map((m) => m.text).slice(-2), ['Giá bao nhiêu ạ?', 'sđt em 0912 345 678 nhé']);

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
const ev7 = (await api.as(sale).call('fb_lead', { book_id: VG, id: L7.id })).messages.find((m) => m.kind === 'tin_khach');
C('Meta báo lỗi khi gửi kịch bản: ghi lỗi, cho gửi lại lần sau', [ev7.result, L7.script_sent_at], ['loi', null]);
await hook({ object: 'page', entry: [{ id: PAGE, messaging: [{ sender: { id: '888' }, recipient: { id: PAGE }, referral: { source: 'ADS', type: 'OPEN_THREAD', ad_id: AD } }] }] });
C('Khách cũ bấm lại quảng cáo (chưa nhắn gì): vẫn gửi kịch bản', sentTo('888').length, 5);
await api.as(owner).call('fb_script_save', { ...script(), id: S1.id, active: false });
await hook(adMsg('999'));
C('Kịch bản đang tắt: không gửi', sentTo('999').length, 0);
await E('Nhân viên không xóa được dữ liệu khách', () => api.as(sale).call('fb_lead_delete', { book_id: VG, id: L7.id }), 'Quản lý sổ');
const del = await api.as(owner).call('fb_lead_delete', { book_id: VG, id: L7.id });
const left = (await api.as(sale).call('fb_leads', { book_id: VG, q: '' })).rows.some((l) => l.psid === '777');
C('Khách yêu cầu xóa dữ liệu: xóa khách và nhật ký tin nhắn', [del.events > 0, left, (await settings()).events.some((e) => e.sender_id === '777')], [true, false, false]);

finish('Messenger');
