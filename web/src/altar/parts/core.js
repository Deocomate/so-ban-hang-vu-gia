/* Báo giá đồ thờ – phần lõi: tiện ích, trạng thái, gọi máy chủ của sổ, ảnh, hộp thoại, tải file.
   Các tệp trong parts/ dùng chung một phạm vi (gộp thành một module, xem ../app.js và vite.config.js). */
// Đường dẫn tính từ src/altar/app.js (nơi các phần được nối lại)
import "./altar.css";
import LOGO_BROWN from "./assets/logo_brown.png";
import LOGO_CREAM from "./assets/logo_cream.png";
import TEMPLATE_XLSX_URL from "./assets/bang-gia-mau.xlsx?url";
/* ===================== Tiện ích ===================== */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = n => (n == null || n === "" || isNaN(n)) ? "" : (n < 0 ? "-" : "") + Math.abs(Math.round(n)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
const money = n => fmt(n) + "\u00a0đ";
const uid = p => p + "_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const clone = o => JSON.parse(JSON.stringify(o));
const noDia = s => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D");
const norm = s => noDia(s).toLowerCase().replace(/[ø⌀∅]/g, "d").replace(/\s+/g, " ").trim();
const todayISO = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
const fmtDate = iso => { if (!iso) return ""; const d = new Date(iso); if (isNaN(d)) { const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : iso; } return String(d.getDate()).padStart(2, "0") + "/" + String(d.getMonth() + 1).padStart(2, "0") + "/" + d.getFullYear(); };
const fmtDay = s => { const m = String(s || "").match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? `${m[3]}/${m[2]}/${m[1]}` : fmtDate(s); };
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const ICON = {
  plus: '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  up: '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 15l6-6 6 6"/></svg>',
  down: '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 9l6 6 6-6"/></svg>',
  x: '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  swap: '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4L3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7"/></svg>',
  edit: '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/></svg>',
  img: '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 17l-5-5-9 8"/></svg>',
  upload: '<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a1 1 0 001 1h14a1 1 0 001-1v-3"/></svg>',
  vase: '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 3h6M10 3v3c-3 2-5 5-5 9a7 7 0 0014 0c0-4-2-7-5-9V3"/></svg>',
  more: '<svg class="icon" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>',
  share: '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V3M8 7l4-4 4 4"/><path d="M5 11v8a2 2 0 002 2h10a2 2 0 002-2v-8"/></svg>',
  dl: '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7 10l5 5 5-5"/><path d="M4 19h16"/></svg>',
  addsq: '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="3.5" y="3.5" width="17" height="17" rx="4"/><path d="M12 8v8M8 12h8"/></svg>',
  set: '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M9 3h6M10 3v3c-3 2-5 5-5 9a7 7 0 0014 0c0-4-2-7-5-9V3"/><path d="M12 11v6M9 14h6"/></svg>',
  doc: '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/></svg>',
  grid: '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/></svg>',
  tag: '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12V4a1 1 0 011-1h8l9 9-9 9z"/><circle cx="8" cy="8" r="1.5"/></svg>',
  save: '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M5 3h11l3 3v13a2 2 0 01-2 2H7a2 2 0 01-2-2z"/><path d="M8 3v5h7M8 21v-7h8v7"/></svg>',
  out: '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M15 4h3a2 2 0 012 2v12a2 2 0 01-2 2h-3M10 17l5-5-5-5M15 12H4"/></svg>',
  filter: '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5h16l-6 8v6l-4-2v-4z"/></svg>'
};
/* Giao diện điện thoại (cùng ngưỡng với CSS): nút gom vào thanh dưới và bảng thao tác */
const isPhone = () => matchMedia("(max-width:820px)").matches;

/* Giá tiền: trả về {ok, value} — value null nghĩa là “Chưa có giá”. Không bao giờ đổi ô trống thành 0. */
function parsePrice(v) {
  if (v == null) return { ok: true, value: null };
  if (typeof v === "number") {
    if (!isFinite(v) || v < 0) return { ok: false, raw: String(v), reason: "Giá âm hoặc không hợp lệ" };
    if (Math.abs(v - Math.round(v)) > 1e-6) return { ok: false, raw: String(v), reason: "Giá có phần lẻ" };
    if (Math.round(v) === 0) return { ok: false, raw: "0", reason: "Giá bằng 0", zero: true };
    return { ok: true, value: Math.round(v) };
  }
  let s = String(v).trim();
  if (!s) return { ok: true, value: null };
  s = s.replace(/\s+/g, "").replace(/(vnđ|vnd|đồng|đ|₫)$/i, "");
  if (/^-/.test(s)) return { ok: false, raw: String(v), reason: "Giá âm" };
  let n = null;
  if (/^\d+$/.test(s)) n = +s;
  else if (/^\d{1,3}(\.\d{3})+$/.test(s) || /^\d{1,3}(,\d{3})+$/.test(s)) n = +s.replace(/[.,]/g, "");
  else if (/^\d{1,3}(\.\d{3})+,0+$/.test(s)) n = +s.split(",")[0].replace(/\./g, "");
  else if (/^\d{1,3}(,\d{3})+\.0+$/.test(s)) n = +s.split(".")[0].replace(/,/g, "");
  if (n == null || !isFinite(n)) return { ok: false, raw: String(v), reason: "Không đọc được giá" };
  if (n === 0) return { ok: false, raw: String(v), reason: "Giá bằng 0", zero: true };
  return { ok: true, value: n };
}
const parseMoneyInput = s => { const d = String(s ?? "").replace(/[^\d]/g, ""); return d ? +d : 0; };

/* ===================== Trạng thái ===================== */
const DEFAULT_GROUPS = ["Bát hương", "Lọ lộc bình", "Chóe", "Mâm bồng", "Kỷ chén", "Nậm rượu", "Ống hương", "Đèn dầu", "Chân nến", "Bộ trà", "Tam cấp/kệ bát hương", "Phụ kiện khác"];
const DEFAULT_GLAZES = ["Men lam", "Men lam vẽ vàng"];
const DEFAULT_UNITS = ["chiếc", "đôi", "bộ", "cái"];
const S = {
  dbOK: true, products: new Map(), records: new Map(), meta: null,
  draft: null, draftBase: "", view: "prices", imgURL: new Map(), imgMeta: new Map(),
  pe: null, peFilter: { q: "", group: "", glaze: "", size: "", status: "active" }, peFiltersOpen: false,
  cat: { q: "", group: "", glaze: "" }, cardSel: new Map(), catOpen: false, catHidden: false,
  tplQ: "", tplCat: "", plQ: "", plLine: "lam", wholesale: new Map(), tplSel: new Set(), quoteQ: "", user: ""
};
/* Quyền của người đang dùng trong sổ này (máy chủ kiểm lại từng thao tác):
   edit – lưu mẫu / báo giá, ảnh ban thờ · prices – sửa bảng giá · owner – Quản lý sổ: sao lưu, khôi phục */
const CAN = { edit: false, prices: false, owner: false, wholesale: false };
const NEED_MSG = {
  edit: "Bạn chưa được cấp quyền tạo / sửa mẫu và báo giá đồ thờ. Nhờ Quản lý sổ cấp quyền trong Thiết lập → Người dùng.",
  prices: "Bạn chưa được cấp quyền sửa bảng giá đồ thờ. Nhờ Quản lý sổ cấp quyền trong Thiết lập → Người dùng.",
  owner: "Chỉ Quản lý sổ được sao lưu và khôi phục dữ liệu đồ thờ."
};
function setRights(c) {
  Object.assign(CAN, { edit: !!c?.edit, prices: !!c?.prices, owner: !!c?.owner, wholesale: !!c?.wholesale });
  for (const k of Object.keys(CAN)) document.documentElement.classList.toggle("no-" + k, !CAN[k]);
}
/* Kiểm quyền trước một thao tác; thiếu quyền thì báo, không làm gì */
function need(k) { if (CAN[k]) return true; toast(NEED_MSG[k], "bad", 6500); return false; }

/* ===================== Dữ liệu trên máy chủ của sổ =====================
   Dùng chung đăng nhập với sổ bán hàng (mã đăng nhập lưu trong trình duyệt) và dữ liệu của sổ đang mở (?book=…).
   DB.run gom các thao tác put/delete/clear rồi gửi một lần (altar_tx), máy chủ kiểm quyền và ghi trong một giao dịch. */
function blobToDataURL(b) { return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(b); }); }
function dataURLToBlob(u) { const [h, d] = u.split(","); const type = (h.match(/data:([^;]+)/) || [])[1] || "application/octet-stream"; const bin = atob(d); const a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return new Blob([a], { type }); }
const BOOK = new URLSearchParams(location.search).get("book") || "";
const EMBEDDED = window.parent !== window;
/* Trong sổ: menu Đồ thờ của sổ đã có các mục, nên ẩn thanh mục riêng (máy tính) */
if (EMBEDDED) document.documentElement.classList.add("embedded");
const authToken = () => { try { return sessionStorage.getItem("gomsu.token") ?? localStorage.getItem("gomsu.token"); } catch { return null; } };
/* Báo cho trang sổ bán hàng bao ngoài (cùng tên miền) */
const toShell = msg => { if (EMBEDDED) window.parent.postMessage(msg, location.origin); };
/* Hết phiên đăng nhập: mở lại trang sổ để đăng nhập */
const reLogin = () => { if (EMBEDDED) window.parent.location.reload(); else location.replace("/"); };
const DB = {
  async rpc(fn, p = {}) {
    let r;
    try {
      r = await fetch("/api/rpc/" + fn, { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json", Authorization: "Bearer " + authToken() }, body: JSON.stringify({ book_id: BOOK, ...p }) });
    } catch { throw new Error("Không kết nối được máy chủ – kiểm tra mạng rồi thử lại"); }
    const j = await r.json().catch(() => null);
    if (r.status === 401) { reLogin(); throw new Error("Phiên đăng nhập đã hết hạn – hãy đăng nhập lại"); }
    if (!r.ok) throw new Error((j && j.error) || `Máy chủ báo lỗi ${r.status}`);
    return j;
  },
  /* fn nhận t.objectStore(tên) với put(obj, {auto}) / delete(key) / clear() như IndexedDB cũ */
  async run(stores, mode, fn) {
    const ops = [];
    const t = { objectStore: store => ({ put: (obj, extra) => ops.push({ op: "put", store, obj, ...extra }), delete: key => ops.push({ op: "del", store, key }), clear: () => ops.push({ op: "clear", store }) }) };
    const out = fn(t);
    const send = [];
    for (const o of ops) {
      if (o.store === "images" && o.op === "put" && o.obj.blob) { const { blob, ...rest } = o.obj; send.push({ ...o, obj: { ...rest, data: await blobToDataURL(blob) } }); }
      else send.push(o);
    }
    const res = await this.rpc("altar_tx", { ops: send, confirm: ops.some(o => o.op === "clear") || undefined });
    // Phần máy chủ đặt cho bản ghi vừa lưu: người lập, người sửa cuối, mã báo giá (đổi khi mã vừa có người khác dùng)
    for (const o of ops) if (o.op === "put" && o.store === "records" && res.stamps?.[o.obj.id]) Object.assign(o.obj, res.stamps[o.obj.id]);
    return out;
  },
  imgIn(o) { if (!o || !o.data) return o; const { data, ...rest } = o; return { ...rest, blob: dataURLToBlob(data) }; },
  async get(store, key) { if (store !== "images") throw new Error("Chỉ đọc lẻ được ảnh"); return this.imgIn(await this.rpc("altar_image", { id: key })); },
  put(store, objs) { const list = Array.isArray(objs) ? objs : [objs]; return this.run([store], "readwrite", t => { const os = t.objectStore(store); list.forEach(o => os.put(o)); }); },
  del(store, key) { return this.run([store], "readwrite", t => t.objectStore(store).delete(key)); }
};
const errMsg = e => (e && (e.message || e.name)) || String(e);

async function saveMeta() { await DB.put("kv", { k: "meta", v: S.meta }); }

/* ===================== Ảnh ===================== */
async function imageURL(id) {
  if (!id) return null;
  if (S.imgURL.has(id)) return S.imgURL.get(id);
  try {
    const rec = await DB.get("images", id);
    if (!rec || !rec.blob) return null;
    const u = URL.createObjectURL(rec.blob);
    S.imgURL.set(id, u); S.imgMeta.set(id, { w: rec.w, h: rec.h });
    return u;
  } catch { return null; }
}
function loadImg(src) { return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("Không đọc được ảnh")); i.src = src; }); }
/* Thu nhỏ ảnh lớn (giữ đúng tỷ lệ) rồi lưu lên máy chủ */
async function storeImageFile(file, maxSide = 2400) {
  if (!CAN.edit) throw new Error(NEED_MSG.edit);
  if (!file || !/^image\//.test(file.type)) throw new Error("File không phải ảnh");
  const src = URL.createObjectURL(file);
  let img;
  try { img = await loadImg(src); } finally { URL.revokeObjectURL(src); }
  let w = img.naturalWidth, h = img.naturalHeight;
  const k = Math.min(1, maxSide / Math.max(w, h));
  let blob = file, type = file.type;
  if (k < 1 || !/jpe?g|png|webp/.test(file.type)) {
    const cw = Math.round(w * k), ch = Math.round(h * k);
    const c = document.createElement("canvas"); c.width = cw; c.height = ch;
    const keepAlpha = /png|webp|gif/.test(file.type); // giữ nền trong suốt của ảnh PNG
    const g = c.getContext("2d"); if (!keepAlpha) { g.fillStyle = "#fff"; g.fillRect(0, 0, cw, ch); } g.drawImage(img, 0, 0, cw, ch);
    type = keepAlpha ? "image/png" : "image/jpeg";
    blob = await new Promise(r => c.toBlob(r, type, 0.9)); w = cw; h = ch;
    if (!blob) throw new Error("Không xử lý được ảnh");
  }
  const id = uid("img");
  await DB.put("images", { id, blob, type, w, h, createdAt: new Date().toISOString() });
  S.imgURL.set(id, URL.createObjectURL(blob)); S.imgMeta.set(id, { w, h });
  return id;
}
async function imageMeta(id) { if (!S.imgMeta.has(id)) await imageURL(id); return S.imgMeta.get(id); }

/* ===================== Thông báo, hộp thoại ===================== */
/* action = {text, run}: nút trong thông báo, ví dụ “Hoàn tác” */
function toast(msg, kind = "ok", ms = 3200, action) {
  const el = document.createElement("div");
  el.className = "toast " + kind; el.setAttribute("role", kind === "bad" ? "alert" : "status");
  el.innerHTML = `<div class="grow">${esc(msg)}</div>${action ? `<button type="button">${esc(action.text)}</button>` : ""}`;
  if (action) $("button", el).onclick = () => { el.remove(); action.run(); };
  $("#toasts").appendChild(el);
  setTimeout(() => el.remove(), kind === "bad" ? Math.max(ms, 6500) : ms);
}
let busyEl = null;
function busy(msg) {
  if (!msg) { busyEl && busyEl.remove(); busyEl = null; return; }
  if (!busyEl) { busyEl = document.createElement("div"); busyEl.className = "busy"; document.body.appendChild(busyEl); }
  busyEl.innerHTML = `<div><span class="spin"></span><span>${esc(msg)}</span></div>`;
}
/* modal({title, body(html|node), foot(html), size, onMount(el, close)}) → close() */
function modal({ title, body, foot = "", size = "", onMount, onClose }) {
  const back = document.createElement("div");
  back.className = "modal-back";
  back.innerHTML = `<div class="modal ${size}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
    <div class="modal-h"><h2>${esc(title)}</h2><button class="ibtn" data-close aria-label="Đóng">${ICON.x}</button></div>
    <div class="modal-b"></div>${foot ? `<div class="modal-f">${foot}</div>` : ""}</div>`;
  const b = $(".modal-b", back);
  if (typeof body === "string") b.innerHTML = body; else if (body) b.appendChild(body);
  $("#modal-root").appendChild(back);
  const close = () => { back.remove(); document.removeEventListener("keydown", onKey); onClose && onClose(); };
  const onKey = e => { if (e.key === "Escape" && back === $("#modal-root").lastElementChild) close(); };
  document.addEventListener("keydown", onKey);
  back.addEventListener("click", e => { if (e.target.closest("[data-close]")) close(); });
  onMount && onMount(back, close);
  const f = $("input,select,textarea,button.primary", $(".modal-b", back)) || $(".btn.primary", back);
  setTimeout(() => f && f.focus(), 30);
  return close;
}
function confirmBox({ title, html, okText = "Đồng ý", danger = false, cancelText = "Hủy" }) {
  return new Promise(res => {
    let done = false;
    modal({
      title, body: html, onClose: () => { if (!done) res(false); },
      foot: `<button class="btn" data-close>${esc(cancelText)}</button><button class="btn ${danger ? "danger" : "primary"}" data-ok>${esc(okText)}</button>`,
      onMount: (el, close) => $("[data-ok]", el).onclick = () => { done = true; close(); res(true); }
    });
  });
}
/* Bảng thao tác (điện thoại: trượt lên từ cạnh dưới). items: [{text, sub, icon, cls, run}], mục rỗng bị bỏ qua */
function actionSheet(title, items) {
  const list = items.filter(Boolean);
  modal({ title, size: "sheet",
    body: `<div class="acts">${list.map((x, i) => `<button type="button" class="act ${x.cls || ""}" data-i="${i}" ${x.disabled ? "disabled" : ""}>${x.icon || ""}<span>${esc(x.text)}${x.sub ? `<small>${esc(x.sub)}</small>` : ""}</span></button>`).join("")}</div>`,
    onMount: (el, close) => $(".acts", el).addEventListener("click", e => { const b = e.target.closest("[data-i]"); if (!b) return; close(); list[+b.dataset.i].run(); }) });
}
function choiceBox({ title, html, choices }) {
  return new Promise(res => {
    let done = false;
    modal({
      title, body: html, onClose: () => { if (!done) res(null); },
      foot: choices.map((c, i) => `<button class="btn ${c.cls || ""}" data-i="${i}">${esc(c.text)}</button>`).join(""),
      onMount: (el, close) => $$("[data-i]", el).forEach(b => b.onclick = () => { done = true; close(); res(choices[+b.dataset.i].value); })
    });
  });
}

/* ===================== Tải file về máy ===================== */
/* Gửi file qua bảng chia sẻ của điện thoại (Zalo, Tin nhắn, Lưu vào Tệp…).
   true: đã gửi · false: người dùng hủy · null: thiết bị không chia sẻ được file → tải về như thường */
async function shareFile(filename, blob) {
  const file = new File([blob], filename, { type: blob.type });
  try { if (!navigator.canShare || !navigator.canShare({ files: [file] })) return null; } catch { return null; }
  const send = async () => { try { await navigator.share({ files: [file], title: filename }); return true; } catch (e) { return e && e.name === "AbortError" ? false : e; } };
  let r = await send();
  // Tạo file mất vài giây nên trình duyệt có thể không còn coi là “vừa bấm”: hỏi lại bằng một nút bấm mới
  if (r instanceof Error && r.name === "NotAllowedError") r = await new Promise(res => {
    let done = false;
    modal({ title: "File đã sẵn sàng", body: `<p><b>${esc(filename)}</b></p><p class="muted">Bấm <b>Gửi</b> để chọn Zalo, Tin nhắn hoặc lưu vào máy.</p>`,
      foot: `<button class="btn" data-dl>${ICON.dl} Tải về</button><button class="btn primary" data-sh>${ICON.share} Gửi</button>`, onClose: () => { if (!done) res(false); },
      onMount: (el, close) => { $("[data-sh]", el).onclick = async () => { done = true; close(); res(await send()); }; $("[data-dl]", el).onclick = () => { done = true; close(); res(null); }; } });
  });
  if (r instanceof Error) return null;
  return r;
}
/* share: mở bảng chia sẻ của điện thoại thay vì tải về (nút “Gửi” trên điện thoại) */
async function saveFile(filename, blob, previews, share = false) {
  if (share) {
    const r = await shareFile(filename, blob);
    if (r === true) { toast("Đã gửi: " + filename); return true; }
    if (r === false) return false;
  }
  try {
    const u = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = u; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 4000);
    toast("Đã tải về: " + filename); return true;
  } catch (e) { toast("Trình duyệt chặn tải file: " + errMsg(e), "bad"); return false; }
}
/* Thư viện nhập / xuất file chỉ tải khi dùng tới (mở trang nhanh hơn) */
let XLSX = null, html2canvas = null, jsPDF = null;
async function needLib(name) {
  try {
    if (name === "xlsx") XLSX ??= await import("xlsx");
    else {
      html2canvas ??= (await import("html2canvas")).default;
      if (name === "pdf") jsPDF ??= (await import("jspdf")).jsPDF;
    }
    return true;
  } catch { toast("Không tải được thư viện cần thiết – kiểm tra mạng rồi tải lại trang.", "bad"); return false; }
}
