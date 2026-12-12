// Kiểm thử bot tư vấn AI qua Messenger: nút bấm và câu ngắn không gọi model, gõ tự do gọi Jev rồi Agent (RAG), gửi mẫu ban thờ kèm ảnh,
// xin SĐT, ngân sách, nhân viên trả lời thì bot dừng, chuyển nhân viên — chạy: node test/ai-consult.test.js
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

Object.assign(process.env, { NODE_ENV: 'test', JWT_SECRET: 'test-secret', DATA_DIR: path.join(os.tmpdir(), 'gomsu-ai-test') });
const { freshDb, makeApi, suite, finish } = await import('./harness.js');
const { createServer } = await import('../src/http.js');
const { repliesSettled } = await import('../src/services/messenger.js');
const { aiSettled } = await import('../src/services/ai-consult.js');
const { sizeCm, glazeOf, retrieve, cmText, priceAsk: priceAskT } = await import('../src/domain/ai-consult.js');

const { G, C, E } = suite();
freshDb();
const api = makeApi();
const owner = await api.user('chu@gomsu.vn');
api.as(owner);
const books = await api.call('bootstrap');
const VG = books.find((b) => b.short_name === 'VG').id;
const ov = await api.call('admin_overview');
const sale = await api.user('ban@gomsu.vn');
await api.call('admin_save_user', { id: sale, books: { [VG]: { access: 'staff', role_id: ov.roles.find((r) => r.name === 'Nhân viên bán hàng').id } } });
api.as(owner);

G('Luật nhận dạng (không tốn token)');
C('Kích thước khách gõ', ['1m53', 'ban 1m5 a', '1,75m', 'loại 2m', '153cm', 'ban thờ 216', 'sdt 0987654321', '2 mẫu', '88x48 (cm)'].map(sizeCm), [153, 150, 175, 200, 153, 216, null, null, 88]);
C('Viết kích thước', [cmText(153), cmText(200), cmText(105), cmText(88)], ['1m53', '2m', '1m05', '88cm']);
C('Dòng men; chữ "làm" không bị hiểu là men lam', ['men lam vẽ vàng', 'lam vàng', 'Men rạn', 'hoàng thổ viền vàng', 'xanh lam', 'em muốn làm ban thờ', 'vâng ạ'].map(glazeOf),
  ['lam-vang', 'lam-vang', 'ran', 'hoang-tho-vang', 'lam', null, null]);
C('RAG lấy đúng đoạn liên quan, bỏ đoạn không liên quan', retrieve(['Giao hàng toàn quốc, Đà Nẵng 3-4 ngày', 'Bảo hành men 10 năm', 'Cửa hàng mở 8h-21h'], 'giao hàng ra đà nẵng bao lâu'),
  ['Giao hàng toàn quốc, Đà Nẵng 3-4 ngày']);

// ---------- Meta Graph + OpenRouter giả ----------
const sent = []; const uploads = []; const llm = []; const llmReplies = []; let rejectGroup = false;
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts = {}) => {
  const u = String(url);
  if (u.startsWith('https://openrouter.ai/')) {
    const body = JSON.parse(opts.body || '{}');
    llm.push(body);
    const r = llmReplies.shift();
    if (!r) return new Response(JSON.stringify({ error: { code: 500, message: 'hết câu trả lời giả' } }), { status: 500 });
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(r) } }], usage: { prompt_tokens: 400, completion_tokens: 40, cost: 0.0002 } }), { status: 200 });
  }
  if (!u.startsWith('https://graph.facebook.com/')) return realFetch(url, opts);
  if (u.includes('/message_attachments')) { uploads.push(u); return new Response(JSON.stringify({ attachment_id: `att${uploads.length}` }), { status: 200 }); }
  if ((opts.method || 'GET') === 'GET') return new Response(JSON.stringify(u.includes('/me?') ? { id: PAGE } : { data: [] }), { status: 200 });
  const b = JSON.parse(opts.body);
  if (rejectGroup && b.message?.attachments) return new Response(JSON.stringify({ error: { code: 100, message: 'Invalid parameter' } }), { status: 400 });
  if (b.message) sent.push(b);
  return new Response(JSON.stringify({ recipient_id: '1', message_id: 'm1' }), { status: 200 });
};

const server = createServer();
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/api/hooks/messenger`;
const PAGE = '331384057623901'; const SECRET = 'app-secret-thu'; const TOKEN = 'page-token-thu';
const sign = (raw) => 'sha256=' + crypto.createHmac('sha256', SECRET).update(raw).digest('hex');
const settle = async () => { for (let i = 0; i < 3; i++) { await repliesSettled(); await aiSettled(); } };
const hook = async (body) => {
  const raw = JSON.stringify(body);
  await realFetch(base, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': sign(raw) }, body: raw });
  await settle();
};
const msg = (sender, text, extra = {}, ref = null) => ({ object: 'page', entry: [{ id: PAGE, time: Date.now(), messaging: [{ sender: { id: sender }, recipient: { id: PAGE }, timestamp: Date.now(),
  message: { mid: 'm' + Math.random(), text, ...extra }, ...(ref ? { referral: ref } : {}) }] }] });
const btn = (sender, title, payload) => msg(sender, title, { quick_reply: { payload } });
const to = (psid) => sent.filter((x) => x.recipient.id === psid);
const texts = (psid) => to(psid).map((x) => x.message.text).filter(Boolean);
const lastQr = (psid) => (to(psid).filter((x) => x.message.quick_replies).at(-1)?.message.quick_replies || []).map((q) => q.title || q.content_type);
const reset = () => { sent.length = 0; uploads.length = 0; llm.length = 0; };

// ---------- Dữ liệu: hàng hóa, ảnh, mẫu ban thờ ----------
const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const img = (id) => ({ op: 'put', store: 'images', obj: { id, type: 'image/png', w: 1, h: 1, data: PNG } });
const prod = (code, name, size, glaze, group, extra = {}) => ({ op: 'put', store: 'products', obj: { code, name, size, glaze, group, price: 1000000, unit: 'Cái', ...extra } });
const tpl = (id, name, altarSize, category, items, imageId = null) => ({ op: 'put', store: 'records', obj: { id, kind: 'template', name, altarSize, category, imageId, items, updatedAt: '2026-12-01' } });
await api.call('altar_tx', { book_id: VG, ops: [
  img('img_bh'), img('img_line'), img('img_t1'), img('img_t3'),
  prod('BH-LV20', 'Bát hương', 'Ø20', 'Men lam vẽ vàng', 'Bát hương', { images: ['img_bh'] }),
  prod('LB-LV', 'Lộc bình', 'H57', 'Men lam vẽ vàng', 'Lộc bình'),
  prod('BH-R20', 'Bát hương', 'Ø20', 'Men rạn', 'Bát hương'),
  { op: 'put', store: 'kv', obj: { k: 'line:Men lam vẽ vàng|Lộc bình', v: { image: 'img_line', images: ['img_line'] } } },
  tpl('tpl_1', 'Phúc Liên Hoa', '1m53', 'lam-vang', [{ code: 'BH-LV20', name: 'Bát hương', size: 'Ø20', qty: 1 }, { code: 'LB-LV', name: 'Lộc bình', size: 'H57', qty: 2 }], 'img_t1'),
  tpl('tpl_2', 'Song Long', '1M75, 1M27', 'lam-vang', [{ code: 'BH-LV20', name: 'Bát hương', size: 'Ø20', qty: 1 }]),
  tpl('tpl_3', 'Rạn cổ', '1m53', 'ran', [{ code: 'BH-R20', name: 'Bát hương', size: 'Ø20', qty: 1 }], 'img_t3'),
  tpl('tpl_4', 'Phúc Lộc', '1m53', 'lam-vang', [{ code: 'BH-LV20', name: 'Bát hương', size: 'Ø20', qty: 1 }]),
  tpl('tpl_5', 'Phúc Liên Hoa (bản sao)', '1m53', 'lam-vang', [{ code: 'BH-LV20', name: 'Bát hương', size: 'Ø20', qty: 1 }, { code: 'LB-LV', name: 'Lộc bình', size: 'H57', qty: 2 }, { code: 'BH-R20', name: 'Bát hương', size: 'Ø20', qty: 1 }], 'img_t1'),
] });
await api.call('messenger_save', { book_id: VG, page_id: PAGE, page_token: TOKEN, app_secret: SECRET, mode: 'bat' });
await api.sql(`insert into fb_ads (book_id, ad_id, name, title) values (?, '120000000077', 'QC ban thờ men rạn', 'Bộ đồ thờ men rạn cổ')`, [VG]);

G('Cài đặt');
await E('Nhân viên không mở được cài đặt bot', () => api.as(sale).call('ai_settings', { book_id: VG }), 'Quản lý sổ');
await E('Chưa có khóa thì không bật bot', () => api.as(owner).call('ai_save', { book_id: VG, settings: { mode: 'bat' } }), 'khóa OpenRouter');
await E('Khóa sai dạng bị chặn', () => api.as(owner).call('ai_save', { book_id: VG, api_key: 'abc', settings: {} }), 'sk-or-');
const KEY = 'sk-or-v1-thukhoa1234567890';
let s = await api.as(owner).call('ai_save', { book_id: VG, api_key: KEY, settings: { mode: 'bat', gather_sec: 0, budget: { convo: 1, day: 1, week: 5, month: 15 },
  knowledge: 'Gốm Vũ Gia chuyên đồ thờ gốm sứ.\n\nGiao hàng toàn quốc, Đà Nẵng 3-4 ngày, miễn phí lắp đặt.\n\nBảo hành men 10 năm.' } });
C('Lưu khóa: báo đã có khóa nhưng không trả khóa về', [s.settings.has_key, JSON.stringify(s).includes(KEY), s.settings.mode, s.templates.length], [true, false, 'bat', 4]);
C('Mẫu ban thờ đọc đúng kích thước và dòng men', s.templates.map((t) => [t.size, t.glaze, t.image]), [[153, 'lam-vang', true], [175, 'lam-vang', false], [153, 'ran', true], [153, 'lam-vang', false]]);
C('Mẫu "(bản sao)" không bao giờ gửi khách', s.templates.some((t) => /bản sao/.test(t.name)), false);
C('Mẫu ghi nhiều cỡ dùng được cho mọi cỡ đó', s.templates[1].size_text, '1M75, 1M27');
C('Quảng cáo đoán sẵn dòng men từ tên', s.ads.find((a) => a.ad_id === '120000000077')?.auto, 'ran');

G('Luồng nút bấm: không gọi model');
reset();
await hook(msg('501', 'Chào shop'));
C('Khách chào: bot chào, hỏi kích thước kèm nút các cỡ đang có mẫu', [texts('501').length, /chào/i.test(texts('501')[0]), lastQr('501')], [2, true, ['Ban 1m27', 'Ban 1m53', 'Ban 1m75', 'Cỡ khác']]);
await hook(btn('501', 'Ban 1m53', 'ai:size:153'));
C('Chọn cỡ: hỏi dòng men, chỉ hiện men có mẫu cỡ đó', lastQr('501'), ['Lam vẽ vàng', 'Rạn']);
await hook(btn('501', 'Lam vẽ vàng', 'ai:glaze:lam-vang'));
const t501 = texts('501');
C('Chọn men: gửi MỘT mẫu đúng cỡ + men, mẫu nhiều vật phẩm nhất trước', [t501.some((t) => t.includes('Phúc Liên Hoa') && t.includes('Lộc bình H57 x2')), t501.some((t) => /Song Long|Phúc Lộc|bản sao/.test(t))], [true, false]);
C('Ảnh toàn ban gửi riêng, ảnh vật phẩm gom trong một tin (ảnh dòng khi mã chưa có ảnh riêng)', [uploads.length, to('501').filter((x) => x.message.attachment).length, to('501').filter((x) => x.message.attachments).map((x) => x.message.attachments.length)], [3, 1, [2]]);
C('Gửi mẫu xong hỏi khách đã ưng chưa', [/ưng ý chưa/.test(texts('501').at(-1)), lastQr('501')], [true, ['Phù hợp rồi', 'Mẫu ít đồ hơn', 'Gặp nhân viên']]);
const ix501 = (re) => to('501').findIndex((x) => re.test(x.message.text || ''));
C('Sau ảnh chi tiết, trước câu hỏi ưng chưa: nói tay nghề đúng dòng men lam vẽ vàng', [ix501(/tô vàng kim/) > to('501').findIndex((x) => x.message.attachments), ix501(/tô vàng kim/) < ix501(/ưng ý chưa/)], [true, true]);
reset();
await hook(btn('501', 'Mẫu ít đồ hơn', 'ai:more'));
C('Khách muốn ít đồ hơn: gửi mẫu kế tiếp ít vật phẩm hơn, dùng lại ảnh đã tải lên Meta', [texts('501').some((t) => t.includes('Phúc Lộc')), uploads.length, lastQr('501')], [true, 0, ['Phù hợp rồi', 'Mẫu ít đồ hơn', 'Gặp nhân viên']]);
C('Mẫu kế tiếp không nhắc lại đoạn tay nghề', texts('501').some((t) => /tô vàng kim/.test(t)), false);
reset();
await hook(btn('501', 'Mẫu ít đồ hơn', 'ai:more'));
C('Hết mẫu cho cỡ này: báo đã là bộ gọn nhất, xin SĐT', [/gọn nhất/.test(texts('501').join(' ')), lastQr('501')[0]], [true, 'user_phone_number']);
await hook(msg('501', 'sdt em 0987 654 321'));
let lead = (await api.sql(`select * from fb_leads where psid = '501'`))[0];
C('Khách gửi SĐT: ghi vào khách, chuyển tiềm năng, cảm ơn', [lead.phone, lead.status, texts('501').at(-1).includes('0987654321')], ['0987654321', 'tiem_nang', true]);
C('Báo nhân viên khách để lại SĐT', (await api.sql(`select count(*) as n from notifications where book_id = ? and title like '%để lại SĐT%'`, [VG]))[0].n, 1);
C('Cả luồng không gọi model nào', llm.length, 0);
reset();
await hook(msg('511', 'ban 1m53 men lam vẽ vàng'));
reset();
await hook(msg('511', 'có mẫu nào ít đồ hơn không'));
C('Khách nhắn muốn ít đồ hơn: gửi mẫu kế tiếp, không gọi model', [texts('511').some((t) => t.includes('Phúc Lộc')), llm.length], [true, 0]);
reset();
await hook(msg('511', 'ok mẫu này được'));
C('Khách nhắn đồng ý: xin SĐT kèm nút gửi số, không gọi model', [/số điện thoại/.test(texts('511').at(-1)), lastQr('511')[0], llm.length], [true, 'user_phone_number', 0]);
reset(); rejectGroup = true;
await hook(msg('509', 'ban 1m53 men lam vẽ vàng'));
C('Meta không nhận tin nhiều ảnh: gửi lần lượt từng ảnh, không mất ảnh', [to('509').filter((x) => x.message.attachment).length, to('509').some((x) => x.message.attachments)], [3, false]);
rejectGroup = false;
reset();
await hook(msg('510', 'ban 1m27 men lam vẽ vàng'));
C('Khách ban 1m27: chọn mẫu ghi "1M75, 1M27", câu giới thiệu theo cỡ của khách', texts('510').some((t) => t.includes('Song Long') && t.includes('ban 1m27')), true);

G('Khách hỏi giá');
reset();
await hook(msg('520', 'Bộ đồ thờ men lam vẽ vàng giá bao nhiêu?'));
C('Hỏi giá khi chưa biết cỡ ban: báo giá theo cỡ và số món, hỏi kích thước, không gọi model, không im lặng', [/tùy theo kích thước/.test(texts('520').join(' ')), /chiều dài ban thờ/.test(texts('520').join(' ')), llm.length], [true, true, 0]);
C('Ghi nhận dòng men khách nói trong câu hỏi giá', (await api.sql(`select c.glaze from ai_convos c join fb_leads l on l.id = c.lead_id where l.psid = '520'`))[0]?.glaze, 'lam-vang');
reset();
await hook(msg('520', '1m53'));
reset();
await hook(msg('520', 'bộ này giá bao nhiêu shop'));
C('Hỏi giá sau khi đã gửi mẫu: xin SĐT (Zalo) để gửi báo giá, kèm nút gửi số', [/tùy theo kích thước/.test(texts('520')[0]), lastQr('520')[0], llm.length], [true, 'user_phone_number', 0]);
C('Không nhầm "gia đình", "Vũ Gia" là hỏi giá', [priceAskT('gia đình em thích men rạn'), priceAskT('Gốm Vũ Gia ở đâu'), priceAskT('báo giá giúp em'), priceAskT('giá?')], [false, false, true, true]);

G('Dòng men lấy từ quảng cáo, câu ngắn có kích thước');
reset();
await hook(msg('502', 'ban 1m53 a', {}, { ad_id: '120000000077', source: 'ADS', type: 'OPEN_THREAD' }));
C('Quảng cáo men rạn + "ban 1m53": gửi luôn mẫu rạn, không hỏi lại, không gọi model', [texts('502').some((t) => t.includes('Rạn cổ')), llm.length], [true, 0]);

G('Gõ tự do: Jev rồi Agent');
reset();
llmReplies.push({ size_cm: 150, glaze: 'lam-vang', phone: null, route: 'flow', why: 'cho kích thước, men' });
await hook(msg('503', 'Nhà em ban thờ dài chừng một mét rưỡi, thích màu xanh có viền vàng'));
C('Gọi Jev một lần bằng model Jev, hỏi JSON', [llm.length, llm[0]?.model, llm[0]?.response_format?.type], [1, 'qwen/qwen4-35b-a3b', 'json_object']);
C('Jev hiểu 150cm + lam vẽ vàng → gửi mẫu gần nhất (1m53)', texts('503').some((t) => t.includes('Phúc Liên Hoa')), true);
reset();
llmReplies.push({ size_cm: null, glaze: null, phone: null, route: 'agent', why: 'hỏi giao hàng' },
  { reply: 'Dạ bên em giao toàn quốc, ra Đà Nẵng khoảng 3-4 ngày ạ.', size_cm: null, glaze: null, send_templates: false, handoff: false });
await hook(msg('503', 'Giao hàng ra Đà Nẵng mất bao lâu vậy shop?'));
const agentReq = llm[1]?.messages?.[1]?.content || '';
C('Câu hỏi: Jev chuyển Agent, Agent trả lời giọng tự nhiên', [llm.length, llm[1]?.model, texts('503').at(-1)], [2, 'anthropic/claude-haiku-5.5', 'Dạ bên em giao toàn quốc, ra Đà Nẵng khoảng 3-4 ngày ạ.']);
C('RAG: Agent nhận đoạn giao hàng, không nhận đoạn bảo hành', [agentReq.includes('Đà Nẵng 3-4 ngày'), agentReq.includes('Bảo hành men')], [true, false]);
C('Sau câu trả lời vẫn kéo khách về bước chọn mẫu', lastQr('503')[0], 'Phù hợp rồi');
const calls = await api.sql(`select role, cost from ai_calls where book_id = ? order by id`, [VG]);
C('Ghi chi phí từng lần gọi', calls.map((c) => [c.role, c.cost]), [['jev', 0.0002], ['jev', 0.0002], ['agent', 0.0002]]);

G('Model phân loại lỗi');
// Meta gửi lại (echo) các tin bot vừa gửi, như trên Page thật
let echoN = 0;
const echoAll = async (psid) => { for (const x of to(psid)) await hook({ object: 'page', entry: [{ id: PAGE, messaging: [{ sender: { id: PAGE }, recipient: { id: psid }, timestamp: Date.now(), message: { mid: `echo${++echoN}`, is_echo: true, text: x.message.text, metadata: x.message.metadata } }] }] }); };
reset();
await hook(msg('530', 'ban 1m53 men lam vẽ vàng'));
await echoAll('530');
reset();
llmReplies.push(null, { reply: 'Dạ em ghi nhận bát hương 18 và 16, lọ hoa 32, chóe 16 ạ. Anh/chị cho em xin số Zalo để em gửi báo giá đúng các món này nhé.', send_templates: false, handoff: false, skip: false });
await hook(msg('530', 'Bh 18 và 16 lo hoa 32 và choe 16 a'));
C('Jev lỗi: Agent đọc tin khách kê món, không hỏi lại câu cũ; không giới hạn token mỗi lần gọi', [llm.length, 'max_tokens' in llm[0] || 'max_tokens' in llm[1], texts('530').some((t) => t.includes('lọ hoa 32')), texts('530').some((t) => /đã ưng ý chưa/.test(t))], [2, false, true, false]);
await echoAll('530');
reset();
await hook(msg('530', 'Bh 20 và lo hoa 40 nhé'));
C('Jev và Agent đều lỗi: không gửi lặp đúng câu vừa hỏi, báo nhân viên', [to('530').length, (await api.sql(`select count(*) as n from notifications where book_id = ? and body like '%lo hoa 40%'`, [VG]))[0].n], [0, 1]);

G('Câu khó: bot im lặng, để nhân viên trả lời');
reset();
llmReplies.push({ route: 'agent', why: 'hỏi bảo hành' }, { reply: '', skip: true, send_templates: false, handoff: false });
await hook(msg('503', 'Men này dùng lâu có bị bong không, bảo hành mấy năm?'));
let ai503 = (await api.call('fb_lead', { book_id: VG, id: (await api.sql(`select id from fb_leads where psid = '503'`))[0].id })).ai;
C('Agent bỏ qua: không nhắn gì, bot dừng với khách, ghi câu khách hỏi', [to('503').length, !!ai503.paused_until, /bảo hành/.test(ai503.handoff_note)], [0, true, true]);
C('Agent được dặn không lộ là AI, câu khó thì bỏ qua', [/không nhắc tới AI/.test(llm[1]?.messages[0].content), /"skip"/.test(llm[1]?.messages[0].content)], [true, true]);

G('Chuyển nhân viên');
reset();
llmReplies.push({ size_cm: null, glaze: null, phone: null, route: 'human', why: 'muốn đặt cọc' });
await hook(msg('504', 'Mình muốn đặt cọc luôn bộ này, chuyển khoản vào đâu'));
let info = (await api.call('fb_lead', { book_id: VG, id: (await api.sql(`select id from fb_leads where psid = '504'`))[0].id })).ai;
C('Jev chọn nhân viên: bot báo chuyển, tạm dừng, ghi lý do', [texts('504').at(-1).includes('tư vấn'), !!info.paused_until, /đặt cọc/.test(info.handoff_note)], [true, true, true]);
reset();
await hook(msg('504', 'alo'));
C('Đang chuyển nhân viên: bot không nhắn nữa', [to('504').length, llm.length], [0, 0]);
await api.as(sale).call('ai_lead_set', { book_id: VG, id: (await api.sql(`select id from fb_leads where psid = '504'`))[0].id, action: 'resume' });
await hook(msg('504', 'ban 1m75 men lam vẽ vàng'));
C('Nhân viên cho bot tiếp tục: bot trả lời lại', texts('504').some((t) => t.includes('Song Long')), true);

G('Nhân viên trả lời tay thì bot dừng');
reset();
await hook({ object: 'page', entry: [{ id: PAGE, messaging: [{ sender: { id: PAGE }, recipient: { id: '501' }, timestamp: Date.now(), message: { mid: 'staff1', is_echo: true, text: 'Dạ em gọi chị nhé' } }] }] });
await hook(msg('501', 'vâng em'));
C('Khách nhắn sau khi nhân viên trả lời: bot im', to('501').length, 0);

G('Ngân sách');
await api.as(owner).call('ai_save', { book_id: VG, settings: { budget: { convo: 1, day: 0.0005, week: 5, month: 15 } } });
reset();
await hook(msg('505', 'Cho mình hỏi bộ nào hợp với phòng thờ nhỏ ở chung cư'));
C('Vượt ngân sách ngày: không gọi model, vẫn hỏi kích thước bằng nút', [llm.length, lastQr('505').at(-1)], [0, 'Cỡ khác']);
s = await api.as(owner).call('ai_settings', { book_id: VG });
C('Cài đặt hiện chi phí hôm nay (7 lần gọi thành công)', Math.round(s.spend.day * 1e4), 14);

G('Chế độ thử');
await api.as(owner).call('ai_save', { book_id: VG, settings: { mode: 'thu', budget: { convo: 1, day: 1, week: 5, month: 15 } } });
reset();
await hook(msg('506', 'Chào shop'));
C('Chế độ thử: khách thường không nhận tin bot', to('506').length, 0);
await hook(msg('507', '#thu ai'));
C('Gõ "#thu ai": bắt đầu tư vấn thử', lastQr('507').at(-1), 'Cỡ khác');
await hook(btn('507', 'Ban 1m53', 'ai:size:153'));
C('Người thử bấm nút: bot trả lời tiếp', lastQr('507'), ['Lam vẽ vàng', 'Rạn']);

server.close();
finish('Bot tư vấn AI qua Messenger');
