// Bot tư vấn ban thờ qua Messenger. Luồng: chào → hỏi kích thước ban thờ → dòng men (suy từ quảng cáo khách bấm, hoặc hỏi) → chọn mẫu trong
// "Mẫu ban thờ" (báo giá đồ thờ) → gửi ảnh toàn ban + ảnh từng vật phẩm → xin SĐT để gửi giá qua Zalo → báo nhân viên.
// Tiết kiệm token theo ba tầng:
//   1. Luật (không gọi model): khách bấm nút, hoặc gõ câu ngắn có kích thước / dòng men / SĐT ("1m53 lam vẽ vàng", "0987…").
//   2. Jev (model rẻ, chỉ trả JSON): khách gõ tự do mà luật không hiểu hết → rút kích thước / men / SĐT và chọn đường:
//      flow (để luồng hỏi tiếp) · agent (cần trả lời tự nhiên) · human (chuyển nhân viên) · none (không cần trả lời).
//   3. Agent (model viết hay, giọng người thật): trả lời câu hỏi dựa trên KIẾN THỨC lấy bằng RAG (tìm theo từ khóa đã bỏ dấu, xếp hạng BM25
//      trên thông tin cửa hàng + mẫu ban thờ + dòng sản phẩm, chỉ gửi vài đoạn liên quan), rồi kéo khách về bước còn thiếu bằng nút.
// Ngân sách (USD, theo chi phí OpenRouter báo về) cho mỗi cuộc trò chuyện / ngày / tuần / tháng; vượt thì chỉ dùng luật + nút.
// Việc gọi model và gửi tin chạy ngoài giao dịch ở services/ai-consult.js; các hàm ở đây đồng bộ, đọc / ghi CSDL.
import { fail, one, all, run, insert, update, nowIso, json, today, monthStart } from '../lib/context.js';
import { requirePerm, can } from './access.js';
import { notify } from './notify.js';
import { findPhone, niceText } from './messenger.js';

export const GLAZES = [['lam-vang', 'Lam vẽ vàng'], ['lam', 'Lam'], ['hoang-tho', 'Hoàng thổ'], ['hoang-tho-vang', 'Hoàng thổ vẽ vàng'], ['ran', 'Rạn'], ['ran-vang', 'Rạn vẽ vàng']];
const GLAZE_LABEL = Object.fromEntries(GLAZES);
const MODES = ['tat', 'thu', 'bat'];
const STAGES = ['size', 'glaze', 'confirm', 'phone', 'done'];
const ROUTES = ['flow', 'agent', 'human', 'none'];
const TEXT_MAX = 1900; const QR_TITLE = 20;

const TEXTS = {
  greet: 'Dạ Gốm Vũ Gia xin chào anh/chị ạ 🙏 Em cảm ơn anh/chị đã quan tâm tới đồ thờ bên em. Sắm sửa ban thờ là việc hệ trọng của gia đình, anh/chị cứ thong thả, em tư vấn kỹ để mình chọn được bộ ưng ý nhất ạ.',
  ask_size: 'Để em chọn đúng cỡ bát hương và bộ đồ cân với ban, anh/chị cho em xin chiều dài ban thờ nhà mình với ạ? Mình bấm chọn nhanh bên dưới hoặc nhắn số đo (ví dụ 1m53) giúp em nhé.',
  other_size: 'Dạ vâng, anh/chị nhắn giúp em chiều dài mặt ban thờ nhà mình (ví dụ 1m27, 1m53, 1m75, 2m17) là em chọn mẫu vừa vặn cho mình ngay ạ.',
  ask_glaze: 'Dạ em cảm ơn anh/chị. Nhà mình thích dòng men nào ạ? Anh/chị chọn giúp em để em gửi đúng mẫu mình cần nhé.',
  intro: 'Dạ em gửi anh/chị tham khảo mẫu {ten_mau}, hợp với ban {kich_thuoc}, dòng {dong_men} ạ.',
  near: 'Dạ với ban {kich_thuoc_khach}, em gửi anh/chị mẫu có cỡ gần nhất để mình xem trước ạ.',
  ask_fit: 'Anh/chị xem giúp em mẫu này đã ưng ý chưa ạ? Nếu nhà mình muốn bộ gọn hơn, ít vật phẩm hơn thì anh/chị cứ nói, em gửi mẫu khác để mình so sánh nhé.',
  ask_phone: 'Anh/chị cho em xin số điện thoại (Zalo) nhé, em gửi báo giá chi tiết từng món qua Zalo để mình xem cho rõ và tiện trao đổi hơn ạ.',
  thanks: 'Dạ em cảm ơn anh/chị nhiều ạ 🙏 Nhân viên Vũ Gia sẽ nhắn Zalo số {sdt} gửi báo giá cho mình sớm nhất. Chúc gia đình mình luôn bình an, mạnh khỏe ạ.',
  no_match: 'Dạ ban {kich_thuoc} {dong_men} em muốn chọn kỹ mẫu cho vừa ý mình ạ. Anh/chị để lại số điện thoại, nhân viên Vũ Gia gửi ảnh và báo giá qua Zalo cho mình nhé.',
  no_more: 'Dạ mẫu vừa rồi là bộ gọn nhất bên em đang có cho ban này ạ. Anh/chị để lại số điện thoại, nhân viên gửi thêm lựa chọn và báo giá qua Zalo để mình cân nhắc nhé.',
  handoff: 'Dạ vâng, anh/chị chờ em một chút, bạn tư vấn bên em sẽ hỗ trợ kỹ hơn cho mình ạ.',
  price: 'Dạ giá bộ đồ thờ bên em tùy theo kích thước ban thờ và số món trong bộ ạ, em hỏi thêm một chút để báo đúng giá cho nhà mình nhé.',
  // Tay nghề theo dòng men: gửi sau ảnh chi tiết của mẫu đầu tiên
  craft_lam_vang: 'Dạ em nói thêm về cách làm để anh/chị dễ hình dung ạ: hoa văn lam được vẽ dưới lớp men rồi nung trên 1.200°C, màu lam chín trong men nên không bong, không phai khi lau chùi. Sau đó thợ mới tô vàng kim lên từng đường viền, cánh sen, vảy rồng và nung thêm một lần nữa cho vàng bám chắc vào men. Anh/chị phóng to ảnh chi tiết sẽ thấy nét lam có chỗ đậm chỗ nhạt theo nét bút, viền vàng đều và sắc, khác hẳn hoa văn in phẳng một màu ạ.',
  craft_lam: 'Dạ em nói thêm về cách làm để anh/chị dễ hình dung ạ: rồng, sen, mây được vẽ bằng men lam dưới lớp men trắng rồi nung trên 1.200°C, màu lam chín cùng men nên bền màu, không bong tróc khi lau chùi hằng ngày. Thợ đi nét đậm nhạt để rồng và cánh sen có khối, có chiều sâu; anh/chị phóng to ảnh chi tiết sẽ thấy rõ nét bút, khác hẳn hoa văn in phẳng một màu ạ.',
  craft_hoang_tho: 'Dạ em nói thêm về dòng men này ạ: men hoàng thổ có sắc vàng nâu đất trầm ấm, men phủ dày và nung trên 1.200°C nên bề mặt mịn, chắc, màu men chuyển đậm nhạt tự nhiên sau khi nung, mỗi món có sắc riêng. Dòng này đặt trên ban gỗ màu trầm nhìn rất cổ kính và ấm cúng ạ.',
  craft_hoang_tho_vang: 'Dạ em nói thêm về cách làm ạ: nền men hoàng thổ vàng nâu đất được nung trên 1.200°C cho men chín mịn, sau đó thợ tô vàng kim lên từng đường viền, họa tiết rồi nung thêm một lần nữa cho vàng bám chắc vào men. Sắc vàng kim trên nền men trầm làm bộ đồ thờ vừa cổ kính vừa sang, anh/chị phóng to ảnh chi tiết sẽ thấy rõ từng nét viền ạ.',
  craft_ran: 'Dạ em nói thêm về men rạn ạ: vết rạn hình thành tự nhiên khi men và cốt gốm co lại khác nhau lúc nguội lò, sau đó thợ đánh màu vào từng đường rạn cho nổi rõ. Vì vậy mỗi món có vân rạn riêng, không món nào giống món nào, nhìn rất cổ và có chiều sâu; anh/chị phóng to ảnh chi tiết sẽ thấy rõ từng mạch rạn ạ.',
  craft_ran_vang: 'Dạ em nói thêm về cách làm ạ: vân rạn hình thành tự nhiên khi men và cốt gốm co lại khác nhau lúc nguội lò, thợ đánh màu vào từng đường rạn cho nổi rõ, rồi tô vàng kim lên viền, họa tiết và nung thêm một lần cho vàng bám chắc. Mỗi món có vân rạn riêng, điểm vàng kim làm bộ đồ thờ vừa cổ vừa sang ạ.',
};
const craftKey = (glaze) => `craft_${String(glaze || '').replace(/-/g, '_')}`;
const PERSONA = 'Bạn là nhân viên tư vấn đồ thờ gốm sứ của Gốm Vũ Gia ở làng gốm Bát Tràng, nhắn tin với khách qua Messenger. Giọng nhẹ nhàng, lễ phép, chân thành, chu đáo như người bán hàng lâu năm, '
  + 'hiểu văn hóa thờ cúng của người Việt. Xưng "em", gọi khách là "anh/chị" (hoặc theo cách khách tự xưng).';

export const AI_DEFAULTS = {
  mode: 'tat',              // tat · thu (chỉ khách gõ "<từ khóa thử> ai") · bat
  priority: 'script',       // script: quảng cáo / tin đầu có kịch bản đang bật thì chạy kịch bản trước · bot: bot tư vấn ngay
  models: { jev: 'qwen/qwen4-35b-a3b', agent: 'anthropic/claude-haiku-5.5' },
  budget: { convo: 0.05, day: 1, week: 5, month: 15 },   // USD; 0 = không giới hạn
  max_photos: 10, pause_hours: 12, gather_sec: 4, history: 8, size_tolerance: 15,
  knowledge: '', persona: '', texts: TEXTS, ad_glaze: {},
};

const clip = (s, n) => String(s ?? '').slice(0, n);
const fold = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
const fill = (t, vars) => String(t || '').replace(/\{(\w+)\}/g, (m, k) => (vars[k] ?? ''));

// ---------- Cài đặt ----------
function settingsOf(book) {
  const r = one(`select data, api_key from ai_settings where book_id = ?`, book);
  const d = json(r?.data, {});
  return { ...AI_DEFAULTS, ...d, models: { ...AI_DEFAULTS.models, ...d.models }, budget: { ...AI_DEFAULTS.budget, ...d.budget },
    texts: { ...TEXTS, ...Object.fromEntries(Object.entries(d.texts || {}).filter(([, v]) => String(v || '').trim())) }, ad_glaze: d.ad_glaze || {}, api_key: r?.api_key || null };
}

// ---------- Kích thước, dòng men ----------
// "1m53" → 153, "1m5" → 150, "1.53m" / "1,53 m" → 153, "2m" → 200, "153cm" → 153, "ban 153" → 153
export function sizeCm(text) {
  const t = fold(text).replace(/(?:\+?84|0)(?:[\s.-]?\d){9}(?!\d)/g, ' ');
  const ok = (n) => (n >= 60 && n <= 400 ? n : null);
  let m = /(?<![\d.,])([1-3])\s*m\s*(\d{1,2})(?!\d)/.exec(t);
  if (m) return ok(Number(m[1]) * 100 + (m[2].length === 1 ? Number(m[2]) * 10 : Number(m[2])));
  m = /(?<![\d.,])([1-3])[.,](\d{1,2})\s*m(?![a-z])/.exec(t);
  if (m) return ok(Number(m[1]) * 100 + (m[2].length === 1 ? Number(m[2]) * 10 : Number(m[2])));
  m = /(?<!\d)(\d{2,3})\s*[x×*]\s*\d{2,3}(?!\d)/.exec(t);   // "88x48 (cm)": chiều dài x chiều sâu
  if (m) return ok(Number(m[1]));
  m = /(?<!\d)(\d{2,3})\s*cm\b/.exec(t);
  if (m) return ok(Number(m[1]));
  m = /(?<![\d.,])([1-3])\s*m(?![a-z\d])/.exec(t);
  if (m) return ok(Number(m[1]) * 100);
  m = /\b(?:ban|kich thuoc|kt|dai|size|co)\D{0,12}?(?<!\d)(\d{3})(?!\d)/.exec(t);
  return m ? ok(Number(m[1])) : null;
}
export const cmText = (cm) => (!cm ? '' : cm < 100 ? `${cm}cm` : `${Math.floor(cm / 100)}m${cm % 100 ? String(cm % 100).padStart(2, '0') : ''}`);

// Dòng men trong câu khách gõ / nội dung quảng cáo. "làm" bỏ dấu cũng là "lam" nên chữ lam phải đi với men / màu / xanh / vẽ / vàng.
export function glazeOf(text) {
  const t = fold(text);
  const gold = /\b(ve|vien|kim|dat|ma) vang\b|\bvang (24k|kim)\b|\b(lam|ran|tho) vang\b/.test(t);
  if (/\bran\b/.test(t)) return gold ? 'ran-vang' : 'ran';
  if (/\bhoang tho\b/.test(t)) return gold ? 'hoang-tho-vang' : 'hoang-tho';
  if (/\b(men|mau|dong|xanh) lam\b|\blam (ve|vien|kim|vang)\b/.test(t)) return gold ? 'lam-vang' : 'lam';
  return null;
}
function glazeFromItems(items, colors) {
  const n = new Map();
  for (const l of items || []) { const g = l.glaze || colors.get(String(l.code || '').toLowerCase()) || ''; if (g) n.set(g, (n.get(g) || 0) + (Number(l.qty) || 0)); }
  const g = fold([...n].sort((a, b) => b[1] - a[1])[0]?.[0] || ''); const gold = /vang/.test(g);
  return /ran/.test(g) ? (gold ? 'ran-vang' : 'ran') : /hoang tho/.test(g) ? (gold ? 'hoang-tho-vang' : 'hoang-tho') : /lam/.test(g) ? (gold ? 'lam-vang' : 'lam') : null;
}

// ---------- Mẫu ban thờ (báo giá đồ thờ → Mẫu) ----------
export function templates(book) {
  const colors = new Map(all(`select sku, color from products where book_id = ?`, book).map((r) => [r.sku.toLowerCase(), r.color || '']));
  return all(`select v from altar_docs where book_id = ? and store = 'records'`, book).map((r) => json(r.v, null))
    .filter((r) => r?.kind === 'template' && r.id && !/\bban sao\b/.test(fold(r.name)))   // mẫu "(bản sao)" là bản nháp chép ra, không gửi khách
    .map((r) => ({ id: r.id, name: r.name || 'Mẫu ban thờ', desc: r.desc || '', size_text: r.altarSize || '', ...sizesOf(r),
      glaze: GLAZE_LABEL[r.category] ? r.category : glazeFromItems(r.items, colors), image: r.imageId || null, updated: r.updatedAt || '',
      items: (r.items || []).map((l) => ({ code: l.code, name: l.name || l.code, size: l.size || '', qty: Number(l.qty) || 1 })) }));
}
// Một mẫu dùng được cho nhiều cỡ ban ("1M53, 1M27"): sizes = mọi cỡ ghi trong ô kích thước ban thờ (không có thì đọc trong tên mẫu)
function sizesOf(r) {
  const sizes = [...new Set(String(r.altarSize || '').split(/[,;/+]|\s(?:va|và|hoac|hoặc)\s/i).map(sizeCm).filter(Boolean))];
  if (!sizes.length && sizeCm(r.name)) sizes.push(sizeCm(r.name));
  return { sizes, size: sizes[0] ?? null };
}
const gap = (t, size) => (t.sizes.length && size ? Math.min(...t.sizes.map((x) => Math.abs(x - size))) : 999);
// Mẫu hợp nhất: đúng dòng men, kích thước gần nhất (trong khoảng sai lệch cho phép), chưa gửi; ưu tiên mẫu có ảnh toàn ban
// Mỗi lần một mẫu. Trong các mẫu khớp cỡ khách nhất: mẫu nhiều vật phẩm trước, khách muốn ít hơn thì giảm dần.
// Không có mẫu nào trong khoảng sai số: gửi một mẫu gần cỡ nhất (near). Đã gửi hết mẫu khớp cỡ: list rỗng.
const itemCount = (t) => t.items.length * 1000 + t.items.reduce((n, i) => n + i.qty, 0);
function pickTemplates(tpls, { size, glaze, shown, tol }) {
  const pool = tpls.filter((t) => t.glaze === glaze);
  if (!pool.length) return { list: [], near: false };
  const best = Math.min(...pool.map((t) => gap(t, size)));
  const order = (a, b) => itemCount(b) - itemCount(a) || (b.image ? 1 : 0) - (a.image ? 1 : 0) || b.updated.localeCompare(a.updated);
  if (best > tol) {
    if (shown.length) return { list: [], near: false };
    return { list: pool.sort((a, b) => gap(a, size) - gap(b, size) || order(a, b)).slice(0, 1), near: true };
  }
  const fit = pool.filter((t) => gap(t, size) <= best + 3).sort(order).filter((t) => !shown.includes(t.id));
  return { list: fit.slice(0, 1), near: false };
}

// ---------- Ảnh gửi khách (tải lên Meta một lần, lưu mã ảnh để dùng lại) ----------
const imgList = (v) => (v?.images?.length ? v.images : v?.image ? [v.image] : []);
function altarImage(book, id) {
  const k = `altar:${id}`;
  const cached = one(`select attachment_id from fb_attachments where book_id = ? and k = ?`, book, k);
  if (cached) return { k, attachment_id: cached.attachment_id };
  const r = one(`select meta, data from altar_images where book_id = ? and id = ?`, book, id);
  const type = r && json(r.meta, {}).type;
  return type && /^image\/(jpeg|png|webp|gif)$/.test(type) ? { k, mime: type, data: Buffer.from(r.data).toString('base64') } : null;
}
// Ảnh chính của từng mã: ảnh riêng của mã, thiếu thì ảnh của dòng sản phẩm (nhóm hàng theo dòng men)
function itemPhotos(book, codes) {
  const views = new Map(all(`select k, v from altar_docs where book_id = ? and store = 'products'`, book).map((r) => [r.k.toLowerCase(), json(r.v, {})]));
  const covers = new Map(all(`select k, v from altar_docs where book_id = ? and store = 'kv' and k like 'line:%'`, book).map((r) => [r.k, imgList(json(r.v, {}).v)]));
  const prods = new Map(all(`select sku, category, color from products where book_id = ?`, book).map((p) => [p.sku.toLowerCase(), p]));
  return codes.map((code) => {
    const key = String(code || '').toLowerCase(); const v = views.get(key); const own = imgList(v);
    if (own.length) return own[0];
    const p = prods.get(key);
    return covers.get(`line:${p?.color || ''}|${v?.group ?? p?.category ?? ''}`)?.[0] || null;
  });
}

// ---------- Nút bấm ----------
const btn = (title, payload) => ({ content_type: 'text', title: clip(title, QR_TITLE), payload });
function sizeButtons(tpls, glaze) {
  const sized = tpls.filter((t) => t.sizes.length); const mine = sized.filter((t) => !glaze || t.glaze === glaze);
  const sizes = [...new Set((mine.length ? mine : sized).flatMap((t) => t.sizes))].sort((a, b) => a - b).slice(0, 9);
  return [...sizes.map((s) => btn(`Ban ${cmText(s)}`, `ai:size:${s}`)), btn('Cỡ khác', 'ai:size:other')];
}
function glazeButtons(tpls, size, tol) {
  const has = new Set(tpls.filter((t) => !size || !t.sizes.length || gap(t, size) <= tol).map((t) => t.glaze).filter(Boolean));
  const list = GLAZES.filter(([k]) => has.has(k));
  return (list.length ? list : GLAZES).map(([k, l]) => btn(l, `ai:glaze:${k}`));
}
const phoneButtons = () => [{ content_type: 'user_phone_number' }, btn('Mẫu ít đồ hơn', 'ai:more'), btn('Gặp nhân viên', 'ai:human')];
const confirmButtons = () => [btn('Phù hợp rồi', 'ai:ok'), btn('Mẫu ít đồ hơn', 'ai:more'), btn('Gặp nhân viên', 'ai:human')];
function stageButtons(x) {
  const { c, tpls, s } = x;
  if (c.stage === 'size') return sizeButtons(tpls, c.glaze);
  if (c.stage === 'glaze') return glazeButtons(tpls, c.size_cm, s.size_tolerance);
  if (c.stage === 'confirm') return confirmButtons();
  if (c.stage === 'phone') return phoneButtons();
  return [];
}

// ---------- Cuộc tư vấn ----------
const convoOf = (leadId) => one(`select * from ai_convos where lead_id = ?`, leadId);
const pausedNow = (c) => !!c?.paused_until && c.paused_until > nowIso();
function adGlaze(book, adId, s) {
  if (!adId) return null;
  if (GLAZE_LABEL[s.ad_glaze[adId]]) return s.ad_glaze[adId];
  const a = one(`select name, title, body, campaign_name, adset_name from fb_ads where book_id = ? and ad_id = ?`, book, String(adId));
  return a ? glazeOf([a.name, a.title, a.body, a.campaign_name, a.adset_name].filter(Boolean).join(' · ')) : null;
}
// Bắt đầu (lại) cuộc tư vấn: dòng men lấy từ quảng cáo khách bấm nếu đoán được
// skip: tin vừa nhận (lệnh thử, bấm quảng cáo) không cần trả lời riêng; không thì tin vừa nhận là câu đầu bot xử lý
function startConvo(book, lead, s, { tester = 0, adId = lead.ad_id, skip = false } = {}) {
  const now = nowIso();
  const q = `select max(id) as id from fb_messages where book_id = ? and psid = ? and dir = 'in'`;
  const lastIn = one(q, book, lead.psid)?.id || 0;
  const from = skip ? lastIn : one(`${q} and id < ?`, book, lead.psid, lastIn)?.id || 0;
  const glaze = adGlaze(book, adId, s);
  run(`insert into ai_convos (lead_id, book_id, stage, glaze, shown, last_msg_id, tester, started_at, updated_at) values (?, ?, 'size', ?, '[]', ?, ?, ?, ?)
    on conflict (lead_id) do update set stage = 'size', size_cm = null, glaze = excluded.glaze, shown = '[]', last_msg_id = excluded.last_msg_id,
      paused_until = null, handoff_at = null, handoff_note = null, tester = max(ai_convos.tester, excluded.tester), turns = 0, started_at = excluded.started_at, updated_at = excluded.updated_at`,
  lead.id, book, glaze, from, tester ? 1 : 0, now, now);
  return convoOf(lead.id);
}
const botOn = (page, s, c) => page.mode !== 'tat' && s.mode !== 'tat' && (!!c?.tester || (s.mode === 'bat' && page.mode === 'bat'));
// Bot có đang trả lời khách này không (bật cho Page, khách không bị tạm dừng): tin chào tự động của Page chỉ gửi khi bot không trả lời
export function aiWillReply(page, lead) { const s = settingsOf(page.book_id); const c = convoOf(lead.id); return botOn(page, s, c) && !pausedNow(c); }
export function aiSummary(book) { const s = settingsOf(book); return { mode: s.mode, priority: s.priority, has_key: !!s.api_key }; }
export const aiFirst = (page) => { const s = settingsOf(page.book_id); return s.mode === 'bat' && page.mode === 'bat' && s.priority === 'bot'; };

function queueJob(page, lead, kind, ref, eventId) {
  if (kind === 'msg' && one(`select 1 from ai_jobs where lead_id = ? and kind = 'msg' and status = 'cho'`, lead.id)) return true;
  insert('ai_jobs', { book_id: page.book_id, lead_id: lead.id, psid: lead.psid, kind, ref: ref ?? null, created_at: nowIso() });
  if (eventId) run(`update messenger_events set result = 'dang_tra_loi', note = coalesce(note, 'Bot tư vấn') where id = ?`, eventId);
  return true;
}

// ---------- Gọi từ webhook Messenger (trong giao dịch) ----------
// Khách bấm nút của bot ("ai:...")
export function aiButton(page, lead, payload, eventId) {
  if (typeof payload !== 'string' || !payload.startsWith('ai:')) return false;
  const s = settingsOf(page.book_id); const c = convoOf(lead.id);
  if (!c || !botOn(page, s, c) || pausedNow(c)) return false;
  return queueJob(page, lead, 'btn', payload, eventId);
}
// Bắt đầu tư vấn: khách bấm quảng cáo (khi bot được ưu tiên) hoặc gõ "<từ khóa thử> ai"
export function aiStart(page, lead, eventId, { tester = false, adId } = {}) {
  const s = settingsOf(page.book_id);
  if (page.mode === 'tat' || s.mode === 'tat' || (!tester && !(s.mode === 'bat' && page.mode === 'bat'))) return false;
  startConvo(page.book_id, lead, s, { tester, adId: adId ?? lead.ad_id, skip: true });
  return queueJob(page, lead, 'start', null, eventId);
}
// Khách gõ tin (không phải nút, không có kịch bản nào trả lời): tiếp / bắt đầu tư vấn
export function aiMessage(page, lead, eventId) {
  const s = settingsOf(page.book_id); let c = convoOf(lead.id);
  if (!botOn(page, s, c) || pausedNow(c)) return false;
  if (!c) c = startConvo(page.book_id, lead, s);
  return queueJob(page, lead, 'msg', null, eventId);
}
// Nhân viên trả lời tay trong hộp thư Meta: bot thôi nhắn khách này trong N giờ
export function aiStaffReplied(book, leadId) {
  const c = convoOf(leadId);
  if (!c) return;
  const h = Number(settingsOf(book).pause_hours) || 0;
  if (h > 0) update('ai_convos', { lead_id: leadId }, { paused_until: new Date(Date.now() + h * 3600e3).toISOString(), updated_at: nowIso() });
}

// ---------- Ngân sách ----------
const vnStartIso = (d) => new Date(`${d}T00:00:00+07:00`).toISOString();
function weekStart(d) { const t = new Date(`${d}T00:00:00Z`); t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7)); return t.toISOString().slice(0, 10); }
function spending(book, leadId) {
  const d = today();
  const sum = (from) => one(`select coalesce(sum(cost), 0) as c from ai_calls where book_id = ? and created_at >= ?`, book, from).c;
  return { day: sum(vnStartIso(d)), week: sum(vnStartIso(weekStart(d))), month: sum(vnStartIso(monthStart(d))),
    convo: leadId ? one(`select coalesce(sum(cost), 0) as c from ai_calls where lead_id = ?`, leadId).c : 0 };
}
const PERIOD = { convo: 'cuộc trò chuyện', day: 'ngày', week: 'tuần', month: 'tháng' };
function overBudget(book, leadId, s) {
  const sp = spending(book, leadId);
  const k = Object.keys(PERIOD).find((x) => Number(s.budget[x]) > 0 && sp[x] >= Number(s.budget[x]));
  return k ? `Hết ngân sách AI của ${PERIOD[k]}` : null;
}
// Model của vai trò này có dùng được không (có khóa, có tên model, còn ngân sách); không thì trả lý do
function modelBlock(x, role) {
  if (!x.s.api_key) return 'Chưa có khóa OpenRouter';
  if (!x.s.models[role]) return `Chưa chọn model ${role === 'jev' ? 'Jev' : 'Agent'}`;
  return overBudget(x.book, x.lead.id, x.s);
}

// ---------- RAG: kiến thức gửi kèm cho Agent ----------
const STOP = new Set('a ah a/c anh chi em minh shop ad oi a. ạ va voi cua cho la co khong ko k nhe nha nhi vay the thi ma de duoc dc roi da u uh ok vang dang can muon hoi xem gi nao bao lau nhieu ra vao di toi sao the nao'.split(' '));
const tokens = (s) => fold(s).split(/[^a-z0-9]+/).filter((w) => w && !STOP.has(w));
const grams = (s) => { const w = tokens(s); return [...w, ...w.slice(1).map((x, i) => `${w[i]}_${x}`)]; };
export function retrieve(chunks, query, k = 6, maxChars = 1800) {
  const docs = chunks.map((text) => ({ text, g: grams(text) }));
  if (!docs.length) return [];
  const avg = docs.reduce((n, d) => n + d.g.length, 0) / docs.length || 1;
  const df = new Map();
  for (const d of docs) for (const g of new Set(d.g)) df.set(g, (df.get(g) || 0) + 1);
  const q = [...new Set(grams(query))];
  const scored = docs.map((d) => {
    const tf = new Map(); for (const g of d.g) tf.set(g, (tf.get(g) || 0) + 1);
    let sc = 0;
    for (const g of q) {
      const f = tf.get(g); if (!f) continue;
      const idf = Math.log(1 + (docs.length - df.get(g) + 0.5) / (df.get(g) + 0.5));
      sc += idf * (f * 2.2) / (f + 1.2 * (0.25 + 0.75 * d.g.length / avg)) * (g.includes('_') ? 1.5 : 1);
    }
    return { text: d.text, sc };
  }).filter((d) => d.sc > 0).sort((a, b) => b.sc - a.sc);
  // Chỉ giữ đoạn có điểm gần đoạn tốt nhất: bỏ dấu làm nhiều từ trùng nhau (bảo / bao, hàng / hàng), đoạn chỉ trùng lẻ một từ là nhiễu
  const top = scored[0]?.sc || 0;
  const out = []; let n = 0;
  for (const d of scored.slice(0, k)) { if (d.sc < top * 0.35 || (n + d.text.length > maxChars && out.length)) break; out.push(d.text); n += d.text.length; }
  return out;
}
function knowledgeChunks(book, s, tpls) {
  const own = String(s.knowledge || '').split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean).map((x) => x.slice(0, 800));
  const tpl = tpls.map((t) => `Mẫu "${t.name}" · ban ${t.size_text || cmText(t.size) || 'chưa ghi cỡ'} · ${GLAZE_LABEL[t.glaze] || 'chưa rõ dòng men'}${t.desc ? ` · ${t.desc}` : ''}`
    + ` · gồm: ${t.items.map((i) => [i.name, i.size].filter(Boolean).join(' ') + (i.qty > 1 ? ` x${i.qty}` : '')).join(', ')}`);
  const lines = new Map();
  for (const p of all(`select name, category, color, size from products where book_id = ? and active = 1 and product_type <> 'dich_vu'`, book)) {
    const key = `${p.category || 'Khác'} · ${p.color || 'chưa rõ men'}`;
    if (!lines.has(key)) lines.set(key, new Set());
    lines.get(key).add(p.size || p.name);
  }
  const prod = [...lines].map(([k, v]) => `Dòng sản phẩm ${k}: ${[...v].slice(0, 30).join(', ')}`);
  const craft = GLAZES.filter(([k]) => s.texts?.[craftKey(k)]).map(([k, l]) => `Cách làm dòng men ${l.toLowerCase()}: ${s.texts[craftKey(k)]}`);
  return { first: own[0] || '', chunks: [...own.slice(1), ...craft, ...tpl, ...prod] };
}

// ---------- Lời nhắc cho model ----------
const GLAZE_CODES = GLAZES.map(([k, l]) => `${k} (${l})`).join(', ');
const JEV_SYS = `Bạn là Jev, bộ phân loại tin nhắn Messenger của cửa hàng đồ thờ gốm Gốm Vũ Gia. Bot đang tư vấn theo luồng: hỏi kích thước ban thờ → hỏi dòng men → gửi ảnh mẫu → xin số điện thoại để gửi giá qua Zalo.
Chỉ trả về MỘT đối tượng JSON, không giải thích: {"size_cm": số hoặc null, "glaze": mã hoặc null, "phone": chuỗi hoặc null, "route": "flow" | "agent" | "human" | "none", "why": "tối đa 10 chữ"}
- size_cm: chiều dài ban thờ khách nói, đổi ra cm (1m53 → 153, 1m5 → 150, 2m → 200). Khách không nói thì null.
- glaze: một mã trong ${GLAZE_CODES}. "lam vàng" là lam-vang. Khách không nói thì null.
- phone: số điện thoại khách gửi, không có thì null.
- route: flow = khách chào, đồng ý, trả lời câu hỏi của bot hoặc cho thông tin (để luồng hỏi tiếp); agent = khách hỏi điều cần trả lời bằng lời (giá, chất liệu, kích thước từng món, giao hàng, địa chỉ, so sánh, phong thủy, cách bày…) hoặc cần trò chuyện tự nhiên; human = khách muốn đặt mua / đặt cọc ngay, khiếu nại, bực bội, đòi gọi điện hoặc gặp người, hay việc bot không làm được; none = khách chỉ cảm ơn / chào kết thúc, không cần trả lời.`;
function agentSys(s) {
  return `${String(s.persona || '').trim() || PERSONA}
Quy tắc:
- Viết tiếng Việt tự nhiên như người thật nhắn tin, 1–3 câu ngắn, không gạch đầu dòng, không markdown, tối đa một biểu tượng cảm xúc (thường là 🙏).
- Lễ phép, ấm áp: mở đầu bằng "Dạ", cuối câu có "ạ" / "nhé" tự nhiên; gọi "nhà mình", "gia đình mình" thay cho "bạn".
- Ghi nhận điều khách nói trước rồi mới trả lời: cảm ơn khi khách cho biết thông tin, khách băn khoăn thì nói "dạ em hiểu ạ" và trấn an, khách khen thì cảm ơn chân thành.
- Trân trọng việc thờ cúng gia tiên; không thúc ép mua, khách còn cân nhắc thì mời khách thong thả tham khảo. Không dùng lời quảng cáo khoa trương ("tuyệt vời nhất", "số 1", "giá rẻ nhất").
- Trả lời đúng điều khách hỏi trước, sau đó mới hỏi tiếp một điều và nói lý do hỏi (ví dụ: để em chọn đúng cỡ bát hương cho ban nhà mình).
- Khách cảm ơn, chào tạm biệt: đáp lễ và chúc gia đình bình an. Không lặp lại nguyên văn câu đã nhắn trước đó.
- Bạn là người thật của cửa hàng. Tuyệt đối không nhắc tới AI, bot, trợ lý ảo, hệ thống, dữ liệu; không viết những câu như "em chưa biết", "em không có thông tin", "em không chắc", "theo thông tin em có", "em sẽ kiểm tra lại".
- Chỉ nói điều có trong KIẾN THỨC và TRẠNG THÁI, không bịa giá, chính sách, thời gian giao hàng, bảo hành.
- Khách hỏi giá, báo giá: KHÔNG im lặng. Nói giá tùy kích thước ban thờ và số món, rồi hỏi điều còn thiếu (kích thước, dòng men) hoặc xin số điện thoại (Zalo) để gửi báo giá chi tiết.
- Câu hỏi KIẾN THỨC không trả lời được, hoặc khó (giao hàng, bảo hành, đổi trả, kỹ thuật, phong thủy, khiếu nại, mặc cả) thì KHÔNG trả lời: đặt "skip": true, "reply": "" để nhân viên của cửa hàng tự nhắn khách. Thà im lặng còn hơn trả lời gượng.
- Không báo giá cụ thể trên Messenger: mời khách để lại số điện thoại (Zalo) để nhận báo giá chi tiết.
- Khách tự kê món hoặc cỡ từng món (ví dụ "bát hương 18, lọ hoa 32, chóe 16"): nhắc lại đúng các món khách chọn để khách yên tâm em đã ghi nhận, rồi xin số điện thoại (Zalo) để gửi báo giá bộ theo đúng các món đó.
- Mục tiêu: biết kích thước ban thờ và dòng men để gửi ảnh mẫu, sau đó xin số điện thoại. Hỏi tối đa một điều mỗi lần.
Chỉ trả về MỘT đối tượng JSON: {"reply": "câu trả lời gửi khách", "size_cm": số hoặc null, "glaze": mã hoặc null, "send_templates": true | false, "handoff": true | false, "skip": true | false}
- size_cm, glaze: kích thước (cm) và dòng men khách vừa cho biết, không có thì null. Mã dòng men: ${GLAZE_CODES}.
- send_templates: true khi khách muốn xem mẫu, hoặc (bước=confirm, đã gửi mẫu) muốn xem mẫu khác / mẫu ít vật phẩm hơn. handoff: true khi cần nhân viên thật xử lý.`;
}
function history(book, psid, n, uptoId) {
  const rows = all(`select dir, text from fb_messages where book_id = ? and psid = ? and id <= ? order by created_at desc, id desc limit ?`, book, psid, uptoId, n).reverse();
  return rows.map((m) => `${m.dir === 'in' ? 'Khách' : 'Shop'}: ${clip(niceText(m.text) || '', 220)}`).join('\n') || '(chưa có)';
}
const stateLine = (c) => `bước=${c.stage}; kích thước=${c.size_cm ? cmText(c.size_cm) : 'chưa biết'}; dòng men=${GLAZE_LABEL[c.glaze] || 'chưa biết'}; đã gửi mẫu=${json(c.shown, []).length ? 'có' : 'chưa'}`;
function jevRequest(x, text) {
  const user = `Trạng thái: ${stateLine(x.c)}\nHội thoại gần đây:\n${history(x.book, x.lead.psid, 4, x.upto)}\nTin mới của khách:\n${clip(text, 1200)}`;
  return { role: 'jev', model: x.s.models.jev, json: true, temperature: 0, messages: [{ role: 'system', content: JEV_SYS }, { role: 'user', content: user }] };
}
function agentRequest(x, text) {
  const { first, chunks } = knowledgeChunks(x.book, x.s, x.tpls);
  const found = retrieve(chunks, [text, GLAZE_LABEL[x.c.glaze] || '', x.c.size_cm ? cmText(x.c.size_cm) : ''].join(' '));
  const sizes = [...new Set(x.tpls.flatMap((t) => t.sizes))].sort((a, b) => a - b).map(cmText).join(', ') || 'chưa có';
  const user = `KIẾN THỨC:\n${[first, ...found].filter(Boolean).map((k) => `- ${k}`).join('\n') || '(trống)'}\n\nTRẠNG THÁI: ${stateLine(x.c)}\nCác cỡ ban đang có mẫu: ${sizes}\n\n`
    + `HỘI THOẠI:\n${history(x.book, x.lead.psid, Math.max(2, Number(x.s.history) || 8), x.upto)}\n\nKHÁCH VỪA NHẮN:\n${clip(text, 1500)}`;
  return { role: 'agent', model: x.s.models.agent, json: true, temperature: 0.6, messages: [{ role: 'system', content: agentSys(x.s) }, { role: 'user', content: user }] };
}
// Kết quả model đã qua kiểm tra (model trả bậy thì coi như không có)
const cleanSize = (v) => { const n = Math.round(Number(v)); return n >= 60 && n <= 400 ? n : null; };
const cleanGlaze = (v) => (GLAZE_LABEL[v] ? v : null);
function cleanJev(o) {
  if (!o || typeof o !== 'object') return null;
  return { size: cleanSize(o.size_cm), glaze: cleanGlaze(o.glaze), phone: findPhone(String(o.phone ?? '')), route: ROUTES.includes(o.route) ? o.route : 'flow', why: clip(o.why, 80) };
}
function cleanAgent(o) {
  if (o && typeof o === 'object' && o.skip === true) return { skip: true, size: cleanSize(o.size_cm), glaze: cleanGlaze(o.glaze) };
  if (!o || typeof o !== 'object' || !String(o.reply || '').trim()) return null;
  return { reply: clip(String(o.reply).trim(), TEXT_MAX), size: cleanSize(o.size_cm), glaze: cleanGlaze(o.glaze), send: o.send_templates !== false, more: o.send_templates === true, handoff: o.handoff === true };
}

// ---------- Trả lời ----------
const say = (text, delay = 1) => ({ text: clip(text, TEXT_MAX), delay });
function withButtons(steps, qr) {
  if (qr.length && steps.length) { const last = [...steps].reverse().find((x) => x.text); if (last) last.quick_replies = qr; else steps.push({ ...say('Anh/chị chọn giúp em ạ'), quick_replies: qr }); }
  return steps;
}
function addChoice(lead, q) {
  const list = json(one(`select choices from fb_leads where id = ?`, lead.id)?.choices, null) || [];
  list.push({ q: clip(q, 60), at: nowIso() });
  update('fb_leads', { id: lead.id }, { choices: JSON.stringify(list.slice(-30)) });
}
const leadName = (lead) => one(`select name from fb_leads where id = ?`, lead.id)?.name || 'Khách Messenger';
function nextStage(c) { return !c.size_cm ? 'size' : !c.glaze ? 'glaze' : json(c.shown, []).length ? (['done', 'confirm'].includes(c.stage) ? c.stage : 'phone') : 'show'; }

// Gửi mẫu: giới thiệu + danh sách vật phẩm, ảnh toàn ban, ảnh từng vật phẩm; cuối cùng xin SĐT
function showTemplates(x, steps) {
  const { c, s, tpls, book } = x;
  const shown = json(c.shown, []);
  const { list, near } = pickTemplates(tpls, { size: c.size_cm, glaze: c.glaze, shown, tol: Number(s.size_tolerance) || 15 });
  const vars = { kich_thuoc: cmText(c.size_cm), kich_thuoc_khach: cmText(c.size_cm), dong_men: `men ${(GLAZE_LABEL[c.glaze] || '').toLowerCase()}` };
  if (!list.length) {
    steps.push(say(fill(shown.length ? s.texts.no_more : s.texts.no_match, vars)));
    c.stage = 'phone';
    if (!shown.length) notifyStaff(x, 'Bot chưa có mẫu phù hợp', `Ban ${vars.kich_thuoc} · ${GLAZE_LABEL[c.glaze] || ''}: chưa có mẫu trong Mẫu ban thờ.`, 'nomatch');
    return withButtons(steps, [{ content_type: 'user_phone_number' }, btn('Gặp nhân viên', 'ai:human')]);
  }
  if (near) steps.push(say(fill(s.texts.near, vars)));
  const maxPhotos = Math.max(0, Number(s.max_photos) || 0);
  for (const t of list) {
    const items = t.items.map((i, n) => `${n + 1}. ${[i.name, i.size].filter(Boolean).join(' ')}${i.qty > 1 ? ` x${i.qty}` : ''}`);
    steps.push(say(`${fill(s.texts.intro, { ...vars, ten_mau: t.name, kich_thuoc: gap(t, c.size_cm) <= (Number(s.size_tolerance) || 15) ? vars.kich_thuoc : t.size_text || cmText(t.size) || vars.kich_thuoc })}${items.length ? `\nBộ gồm:\n${items.join('\n')}` : ''}`, 2));
    const whole = t.image && altarImage(book, t.image);
    if (whole) steps.push({ image: whole, delay: 1 });
    // Ảnh vật phẩm gom thành một tin (Messenger hiện dạng lưới), theo thứ tự danh sách; ảnh toàn ban gửi riêng cho to
    const seen = new Set(); const group = [];
    for (const id of itemPhotos(book, t.items.map((i) => i.code))) {
      if (!id || seen.has(id) || group.length >= maxPhotos) continue;
      seen.add(id);
      const im = altarImage(book, id);
      if (im) group.push(im);
    }
    if (group.length === 1) steps.push({ image: group[0], delay: 0 });
    else if (group.length) steps.push({ images: group, delay: 0 });
    shown.push(t.id);
  }
  // Mẫu đầu tiên của cuộc tư vấn: nói về tay nghề của dòng men sau ảnh chi tiết (mẫu kế tiếp không nhắc lại)
  const craft = !json(c.shown, []).length && s.texts[craftKey(list[0].glaze || c.glaze)];
  if (craft) steps.push(say(craft, 3));
  c.shown = JSON.stringify(shown);
  c.stage = 'confirm';
  steps.push(say(s.texts.ask_fit, 2));
  return withButtons(steps, confirmButtons());
}

// Tiếp luồng: hỏi điều còn thiếu, hoặc gửi mẫu khi đã đủ kích thước + dòng men
function flowReply(x, steps = [], { greet = x.c.turns === 0 } = {}) {
  const { c, s, tpls } = x;
  if (greet && !steps.length) steps.push(say(s.texts.greet, 1));
  const st = nextStage(c);
  if (st === 'show') return showTemplates(x, steps);
  c.stage = st;
  if (st === 'size') steps.push(say(s.texts.ask_size));
  else if (st === 'glaze') steps.push(say(s.texts.ask_glaze));
  else if (st === 'confirm') steps.push(say(s.texts.ask_fit));
  else if (st === 'phone') steps.push(say(s.texts.ask_phone));
  return withButtons(steps, st === 'done' ? [] : stageButtons({ c, tpls, s }));
}

function notifyStaff(x, title, body, tag) {
  notify(x.book, 'don_hang', tag === 'phone' ? 'good' : 'warn', `💬 ${title}: ${leadName(x.lead)}`, body, 'page:khach-fb', `ai:${tag}:${x.lead.id}:${today()}`);
}
// Bot dừng với khách này (đủ giờ tạm dừng), báo chuông nhân viên
function pauseFor(x, note) {
  const h = Math.max(1, Number(x.s.pause_hours) || 12);
  Object.assign(x.c, { paused_until: new Date(Date.now() + h * 3600e3).toISOString(), handoff_at: nowIso(), handoff_note: clip(note, 200) });
  notifyStaff(x, 'Khách cần nhân viên', note, 'handoff');
  addChoice(x.lead, 'Bot chuyển nhân viên');
}
function handoff(x, note, steps = []) {
  pauseFor(x, note);
  steps.push(say(x.s.texts.handoff));
  return steps;
}
function gotPhone(x, phone, steps = []) {
  const l = one(`select status, phone from fb_leads where id = ?`, x.lead.id);
  update('fb_leads', { id: x.lead.id }, { phone, status: ['moi', 'da_tu_van'].includes(l.status) ? 'tiem_nang' : l.status, updated_at: nowIso() });
  addChoice(x.lead, `Để lại SĐT ${phone}`);
  x.c.stage = 'done';
  const what = [x.c.size_cm && `ban ${cmText(x.c.size_cm)}`, GLAZE_LABEL[x.c.glaze]].filter(Boolean).join(' · ');
  notifyStaff(x, 'Khách để lại SĐT', `${phone}${what ? ` · ${what}` : ''} · gửi báo giá qua Zalo`, 'phone');
  steps.push(say(fill(x.s.texts.thanks, { sdt: phone })));
  return steps;
}
// Khách ưng mẫu vừa gửi: ghi lại mẫu, xin SĐT
function fitOk(x) {
  const id = json(x.c.shown, []).at(-1);
  const t = x.tpls.find((r) => r.id === id);
  if (t) addChoice(x.lead, `Ưng mẫu ${t.name}`);
  x.c.stage = 'phone';
  return withButtons([say(x.s.texts.ask_phone)], phoneButtons());
}
function setSlots(x, { size, glaze }) {
  if (size && size !== x.c.size_cm) { x.c.size_cm = size; x.c.shown = '[]'; addChoice(x.lead, `Ban ${cmText(size)}`); }
  if (glaze && glaze !== x.c.glaze) { x.c.glaze = glaze; x.c.shown = '[]'; addChoice(x.lead, GLAZE_LABEL[glaze]); }
  if ((size || glaze) && x.c.stage === 'done') x.c.stage = 'show';
}

// Khách bấm nút
function buttonReply(x, payload) {
  const [, kind, val] = String(payload).split(':');
  if (kind === 'size' && val === 'other') { x.c.stage = 'size'; return [say(x.s.texts.other_size)]; }
  if (kind === 'size') setSlots(x, { size: cleanSize(val) });
  else if (kind === 'glaze') setSlots(x, { glaze: cleanGlaze(val) });
  else if (kind === 'more') return showTemplates(x, []);
  else if (kind === 'ok') return fitOk(x);
  else if (kind === 'human') return handoff(x, 'Khách bấm "Gặp nhân viên"');
  return flowReply(x, [], { greet: false });
}

// Câu ngắn luật hiểu hết (chỉ có kích thước / men / SĐT / lời chào, đồng ý) thì không cần hỏi Jev
const FILLER = new Set('chao xin hello hi alo shop ad admin oi a ah em anh chi minh toi cho hoi tu van giup voi nhe nha nhe a vang da u uh ok oke okay duoc dc co roi ban ban tho bo do tho men mau dong loai kich thuoc kt co size khoang tam la can muon lay xem cai nay thoi'.split(' '));
// Khách hỏi giá (câu ngắn): trả lời ngay bằng luật, không để model coi là câu khó rồi im lặng
const PRICE_RE = /\b(bao gia|xin gia|hoi gia|gia (bao nhieu|bn|nhieu|the nao|sao|ra sao|nhu nao|ca|ban|bo|ca bo|1 bo|mot bo|tien)|bao nhieu tien|het bao nhieu|bn tien|tam bao nhieu|khoang bao nhieu)\b|\bgia\s*\??\s*$/;
export function priceAsk(text) { const f = fold(text); return PRICE_RE.test(f) && f.split(/[^a-z0-9]+/).filter(Boolean).length <= 20; }
function plainEnough(text, found) {
  let t = fold(text).replace(/(?:\+?84|0)(?:[\s.-]?\d){9}(?!\d)/g, ' ');
  t = t.replace(/\d+\s*(m|cm)?\s*\d*/g, ' ').replace(/\b(lam|ran|hoang tho|ve vang|vien vang|vang)\b/g, ' ');
  const rest = t.split(/[^a-z]+/).filter((w) => w && !FILLER.has(w));
  return found ? rest.length <= 2 : rest.length === 0;
}

// ---------- Xử lý một việc (service gọi lặp lại: lần đầu có thể xin gọi Jev / Agent, lần sau truyền kết quả vào) ----------
// results: {upto, jev, agent} — jev / agent: undefined = chưa gọi, null = gọi không được (hết ngân sách, lỗi), object = kết quả.
// Trả {need: 'jev' | 'agent', request, upto} hoặc {steps, note} (đã ghi trạng thái cuộc tư vấn).
export function aiStep({ id, results = {} }) {
  const j = one(`select * from ai_jobs where id = ?`, id);
  if (!j) return { steps: [], note: 'Việc đã bị xóa' };
  const lead = one(`select * from fb_leads where id = ?`, j.lead_id);
  const c = convoOf(j.lead_id);
  if (!lead || !c) return { steps: [], note: 'Không còn cuộc tư vấn' };
  if (pausedNow(c)) return { steps: [], note: 'Bot đang tạm dừng với khách này' };
  const x = { s: settingsOf(j.book_id), lead, c: { ...c }, tpls: templates(j.book_id), book: j.book_id };
  const lastIn = one(`select max(id) as id from fb_messages where book_id = ? and psid = ? and dir = 'in'`, j.book_id, lead.psid)?.id || 0;
  x.upto = results.upto ?? lastIn;
  const done = (steps, note = null) => {
    const turns = c.turns + (steps.length ? 1 : 0);
    update('ai_convos', { lead_id: c.lead_id }, { stage: STAGES.includes(x.c.stage) ? x.c.stage : 'size', size_cm: x.c.size_cm ?? null, glaze: x.c.glaze ?? null, shown: x.c.shown,
      last_msg_id: Math.max(c.last_msg_id, x.upto), paused_until: x.c.paused_until ?? null, handoff_at: x.c.handoff_at ?? null, handoff_note: x.c.handoff_note ?? null, turns, updated_at: nowIso() });
    return { steps, note };
  };
  if (j.kind === 'start') return done(flowReply(x, [], { greet: true }));
  if (j.kind === 'btn') return done(buttonReply(x, j.ref));

  const msgs = all(`select id, text from fb_messages where book_id = ? and psid = ? and dir = 'in' and id > ? and id <= ? order by id`, j.book_id, lead.psid, c.last_msg_id, x.upto);
  if (!msgs.length) return { steps: [], note: 'Không có tin mới' };
  const text = msgs.map((m) => niceText(m.text) || '').filter(Boolean).join('\n');
  const onlyMedia = /^(\s*\[[^\]]*\]\s*)+$/.test(text);
  const rule = { phone: findPhone(text), size: sizeCm(text), glaze: glazeOf(text) };
  const found = !!(rule.phone || rule.size || rule.glaze);

  // Tầng 1: luật
  if (onlyMedia) {
    if (c.turns === 0) return done(flowReply(x));
    notifyStaff(x, 'Khách gửi ảnh / tệp', 'Bot không đọc ảnh, nhân viên xem giúp.', 'media');
    return done([], 'Khách gửi ảnh, đã báo nhân viên');
  }
  // Đang hỏi "mẫu này phù hợp chưa": câu ngắn đồng ý / muốn ít đồ hơn thì luật xử lý luôn
  if (c.stage === 'confirm' && !found) {
    const f = fold(text); const short = f.split(/[^a-z]+/).filter(Boolean).length <= 8;
    if (short && /\b(it|bot|gon|nho hon|don gian hon|mau khac|khong (phu hop|hop|thich|ung)|chua (phu hop|ung))\b/.test(f)) return done(showTemplates(x, []));
    if (short && /\b(ok|oke|okay|duoc|phu hop|hop ly|dep|ung|thich|chot|lay mau nay|on)\b/.test(f)) return done(fitOk(x));
  }
  // Hỏi giá khi còn đang tư vấn (chưa có SĐT): giá theo cỡ ban và số món, hỏi tiếp điều còn thiếu; đã gửi mẫu thì xin SĐT để gửi báo giá
  if (priceAsk(text) && c.stage !== 'done') {
    setSlots(x, rule);
    const steps = [say(x.s.texts.price, 1)];
    if (['confirm', 'phone'].includes(x.c.stage) && json(x.c.shown, []).length) { x.c.stage = 'phone'; steps.push(say(x.s.texts.ask_phone)); return done(withButtons(steps, stageButtons(x))); }
    return done(flowReply(x, steps));
  }
  let route = 'flow'; let slots = rule;
  if (!plainEnough(text, found)) {
    // Tầng 2: Jev
    if (results.jev === undefined) {
      const why = modelBlock(x, 'jev');
      if (!why) return { need: 'jev', request: jevRequest(x, text), upto: x.upto };
      results.jev = null; x.blocked = why;
    }
    const jv = cleanJev(results.jev);
    if (jv) { route = jv.route; slots = { phone: rule.phone || jv.phone, size: rule.size || jv.size, glaze: rule.glaze || jv.glaze }; }
    // Jev lỗi (model trả rỗng / không phải JSON): tin không đơn giản nên để Agent đọc, không quay về hỏi lại câu cũ
    else if (!x.blocked) route = 'agent';
  }
  setSlots(x, slots);
  if (slots.phone) return done(gotPhone(x, slots.phone));
  if (route === 'human') return done(handoff(x, `Jev: ${cleanJev(results.jev)?.why || 'cần nhân viên'} · "${clip(text, 120)}"`));
  if (route === 'none') return done([], 'Không cần trả lời');
  if (route === 'agent') {
    // Tầng 3: Agent
    if (results.agent === undefined) {
      const why = modelBlock(x, 'agent');
      if (!why) return { need: 'agent', request: agentRequest(x, text), upto: x.upto };
      results.agent = null; x.blocked = why;
    }
    const ag = cleanAgent(results.agent);
    if (ag) {
      setSlots(x, ag);
      // Câu khó / ngoài kiến thức: bot im lặng, dừng với khách này, báo nhân viên trả lời (khách không thấy câu "em chưa biết" kiểu máy)
      if (ag.skip) { pauseFor(x, `Để nhân viên trả lời: "${clip(text, 150)}"`); return done([], 'Câu khó, để nhân viên trả lời'); }
      if (ag.handoff) { handoff(x, `Agent chuyển nhân viên · "${clip(text, 120)}"`); return done([say(ag.reply)]); }
      const steps = [say(ag.reply)];
      if (nextStage(x.c) === 'show' && ag.send) return done(showTemplates(x, steps));
      if (x.c.stage === 'confirm' && ag.more) return done(showTemplates(x, steps));
      if (nextStage(x.c) !== 'show') x.c.stage = nextStage(x.c);
      return done(withButtons(steps, x.c.stage === 'done' ? [] : stageButtons(x)));
    }
  }
  const steps = flowReply(x);
  // Không hiểu tin mà luồng chỉ hỏi lại câu đã hỏi trong mấy tin gần đây: không gửi lặp, báo nhân viên trả lời
  const recent = new Set(all(`select text from fb_messages where book_id = ? and psid = ? and dir = 'out' order by id desc limit 6`, x.book, lead.psid).map((m) => m.text));
  if (!found && steps.length && steps.every((st) => st.text && recent.has(st.text))) {
    notifyStaff(x, 'Bot cần nhân viên', `Bot chưa hiểu tin của khách · "${clip(text, 120)}"`, 'blocked');
    return done([], 'Không gửi lặp câu vừa hỏi, đã báo nhân viên');
  }
  // Hết ngân sách / model lỗi mà luồng không còn gì để hỏi (đã có SĐT): không tự trả lời được → báo nhân viên
  if (x.blocked && !steps.length) notifyStaff(x, 'Bot cần nhân viên', `${x.blocked} · "${clip(text, 120)}"`, 'blocked');
  return done(steps, x.blocked || null);
}

// Ghi một lần gọi model
export function aiCall({ book_id, lead_id, role, model, tokens_in = 0, tokens_out = 0, cost = 0, ok = true, note = null, ms = null }) {
  insert('ai_calls', { book_id, lead_id, role, model: clip(model, 120), tokens_in: Math.round(tokens_in) || 0, tokens_out: Math.round(tokens_out) || 0,
    cost: Number(cost) || 0, ok: ok ? 1 : 0, note: note ? clip(note, 300) : null, ms, created_at: nowIso() });
}

// Lấy việc đang chờ kèm mã truy cập Page, khóa OpenRouter và thời gian gom tin
export function aiTake({ limit = 10 } = {}) {
  const rows = all(`select j.*, m.page_token, m.page_id, m.app_secret from ai_jobs j left join messenger_pages m on m.book_id = j.book_id where j.status = 'cho' order by j.id limit ?`, limit);
  return rows.map((r) => {
    run(`update ai_jobs set status = 'dang_gui' where id = ?`, r.id);
    const s = settingsOf(r.book_id);
    return { id: r.id, kind: r.kind, psid: r.psid, book_id: r.book_id, lead_id: r.lead_id, page_id: r.page_id, token: r.page_token, secret: r.app_secret,
      api_key: s.api_key, gather: r.kind === 'msg' ? Math.min(20, Math.max(0, Number(s.gather_sec) || 0)) : 0 };
  });
}
export function aiDone({ id, ok, note, attachments = [] }) {
  const j = one(`select * from ai_jobs where id = ?`, id);
  if (!j) return;
  const now = nowIso();
  run(`update ai_jobs set status = ?, note = ?, done_at = ? where id = ?`, ok ? 'da_gui' : 'loi', note ? clip(note, 500) : null, now, id);
  for (const a of attachments) {
    run(`insert into fb_attachments (book_id, k, attachment_id, created_at) values (?, ?, ?, ?) on conflict (book_id, k) do update set attachment_id = excluded.attachment_id`, j.book_id, a.k, a.attachment_id, now);
  }
  const ev = one(`select id from messenger_events where book_id = ? and sender_id = ? and result = 'dang_tra_loi' order by id desc limit 1`, j.book_id, j.psid);
  if (ev) run(`update messenger_events set result = ?, note = ? where id = ?`, ok ? 'da_tra_loi' : 'loi', clip(ok ? `Bot tư vấn${note ? `: ${note}` : ''}` : `Bot tư vấn không gửi được: ${note}`, 500), ev.id);
  else if (!ok) run(`insert into messenger_events (book_id, received_at, kind, sender_id, text, result, note) values (?, ?, 'khac', ?, 'Bot tư vấn không gửi được', 'loi', ?)`, j.book_id, now, j.psid, clip(note, 500));
}

// ---------- Chủ sổ: cài đặt, chi phí ----------
const settingsOut = (s) => { const { api_key, ...rest } = s; return { ...rest, has_key: !!api_key, key_tail: api_key ? api_key.slice(-4) : null }; };
export function ai_settings(p) {
  const b = p.book_id;
  requirePerm(b, 'owner');
  const s = settingsOf(b);
  const tpls = templates(b);
  const spend = spending(b, null);
  const total = one(`select coalesce(sum(cost), 0) as c, count(*) as n from ai_calls where book_id = ?`, b);
  const byRole = all(`select role, model, count(*) as n, sum(tokens_in) as tin, sum(tokens_out) as tout, sum(cost) as cost from ai_calls where book_id = ? and created_at >= ? group by role, model order by cost desc`,
    b, vnStartIso(monthStart(today())));
  const calls = all(`select a.id, a.role, a.model, a.tokens_in, a.tokens_out, a.cost, a.ok, a.note, a.ms, a.created_at, l.name as lead_name, l.psid
    from ai_calls a left join fb_leads l on l.id = a.lead_id where a.book_id = ? order by a.id desc limit 40`, b);
  const convos = all(`select c.lead_id, c.stage, c.size_cm, c.glaze, c.turns, c.paused_until, c.handoff_at, c.handoff_note, c.tester, c.updated_at, l.name, l.phone,
      (select coalesce(sum(cost), 0) from ai_calls a where a.lead_id = c.lead_id) as cost
    from ai_convos c join fb_leads l on l.id = c.lead_id where c.book_id = ? order by c.updated_at desc limit 30`, b);
  const ads = all(`select ad_id, coalesce(name, title) as name, status, title, body, campaign_name from fb_ads where book_id = ? order by coalesce(updated_time, seen_at, '') desc limit 60`, b)
    .map((a) => ({ ad_id: a.ad_id, name: a.name || a.title || a.ad_id, status: a.status, auto: glazeOf([a.name, a.title, a.body, a.campaign_name].filter(Boolean).join(' · ')), set: s.ad_glaze[a.ad_id] || '' }));
  const page = one(`select mode, test_keyword from messenger_pages where book_id = ?`, b);
  return { settings: settingsOut(s), defaults: { texts: TEXTS, persona: PERSONA, models: AI_DEFAULTS.models }, glazes: GLAZES, page: page || { mode: 'tat', test_keyword: '#thu' },
    spend: { ...spend, total: total.c, calls: total.n }, by_model: byRole, calls, convos, ads,
    templates: tpls.map((t) => ({ id: t.id, name: t.name, size: t.size, size_text: t.size_text, glaze: t.glaze, image: !!t.image, items: t.items.length })) };
}

const num = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
export function ai_save(p) {
  const b = p.book_id;
  requirePerm(b, 'owner');
  const cur = settingsOf(b);
  const i = p.settings || {};
  if (i.mode !== undefined && !MODES.includes(i.mode)) fail('Chế độ bot không hợp lệ');
  if (i.priority !== undefined && !['script', 'bot'].includes(i.priority)) fail('Thứ tự ưu tiên không hợp lệ');
  const model = (v, d) => { const m = String(v ?? d).trim(); if (m && !/^[\w.\-/:]{3,120}$/.test(m)) fail(`Tên model không hợp lệ: ${m}`); return m; };
  const texts = {};
  for (const k of Object.keys(TEXTS)) { const v = String(i.texts?.[k] ?? cur.texts[k] ?? '').trim(); if (v.length > 1000) fail('Mỗi câu soạn sẵn tối đa 1.000 ký tự'); if (v && v !== TEXTS[k]) texts[k] = v; }
  const knowledge = String(i.knowledge ?? cur.knowledge ?? '');
  if (knowledge.length > 30000) fail('Kiến thức cửa hàng tối đa 30.000 ký tự');
  const persona = String(i.persona ?? cur.persona ?? '').trim();
  if (persona.length > 3000) fail('Giọng tư vấn tối đa 3.000 ký tự');
  const adGlaze = Object.fromEntries(Object.entries(i.ad_glaze ?? cur.ad_glaze ?? {}).filter(([k, v]) => /^\d{5,25}$/.test(k) && GLAZE_LABEL[v]));
  const bud = i.budget || cur.budget;
  const data = {
    mode: i.mode ?? cur.mode, priority: i.priority ?? cur.priority,
    models: { jev: model(i.models?.jev, cur.models.jev), agent: model(i.models?.agent, cur.models.agent) },
    budget: Object.fromEntries(Object.keys(PERIOD).map((k) => [k, num(bud[k], 0, 10000, AI_DEFAULTS.budget[k])])),
    max_photos: num(i.max_photos ?? cur.max_photos, 0, 30, 10),
    pause_hours: num(i.pause_hours ?? cur.pause_hours, 0, 168, 12), gather_sec: num(i.gather_sec ?? cur.gather_sec, 0, 20, 4),
    history: num(i.history ?? cur.history, 2, 30, 8), size_tolerance: num(i.size_tolerance ?? cur.size_tolerance, 0, 100, 15),
    knowledge, persona, texts, ad_glaze: adGlaze,
  };
  const key = String(p.api_key ?? '').trim();
  if (key && !/^sk-or-[\w-]{10,}$/.test(key)) fail('Khóa OpenRouter bắt đầu bằng "sk-or-"');
  const apiKey = p.clear_key ? null : key || cur.api_key;
  if (data.mode !== 'tat' && !apiKey) fail('Cần khóa OpenRouter trước khi bật bot');
  run(`insert into ai_settings (book_id, data, api_key, updated_at) values (?, ?, ?, ?)
    on conflict (book_id) do update set data = excluded.data, api_key = excluded.api_key, updated_at = excluded.updated_at`, b, JSON.stringify(data), apiKey, nowIso());
  return ai_settings(p);
}

// ---------- Nhân viên: trạng thái bot của một khách trong hộp thư ----------
export function aiLeadInfo(book, leadId) {
  const c = convoOf(leadId);
  if (!c) return null;
  const cost = one(`select coalesce(sum(cost), 0) as c, count(*) as n from ai_calls where lead_id = ?`, leadId);
  return { stage: c.stage, size: c.size_cm ? cmText(c.size_cm) : null, glaze: GLAZE_LABEL[c.glaze] || null, shown: json(c.shown, []).length, paused_until: pausedNow(c) ? c.paused_until : null,
    handoff_at: c.handoff_at, handoff_note: c.handoff_note, tester: !!c.tester, turns: c.turns, cost: cost.c, calls: cost.n, updated_at: c.updated_at };
}
export function ai_lead_set(p) {
  const b = p.book_id;
  requirePerm(b, 'messenger');
  const l = one(`select * from fb_leads where book_id = ? and id = ?`, b, String(p.id ?? ''));
  if (!l) fail('Không tìm thấy khách Messenger');
  const now = nowIso();
  if (p.action === 'pause') {
    if (!convoOf(l.id)) startConvo(b, l, settingsOf(b));
    update('ai_convos', { lead_id: l.id }, { paused_until: '9999-12-31T00:00:00.000Z', updated_at: now });
  } else if (p.action === 'resume') {
    if (!convoOf(l.id)) fail('Khách này chưa có cuộc tư vấn của bot');
    update('ai_convos', { lead_id: l.id }, { paused_until: null, handoff_at: null, handoff_note: null, updated_at: now });
  } else fail('Thao tác không hợp lệ');
  return { ai: aiLeadInfo(b, l.id), can: can(b, 'messenger') };
}
