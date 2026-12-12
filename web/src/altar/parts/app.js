/* ===================== Sản phẩm & tính tiền ===================== */
function pLabel(p) { return [p.name, p.size].filter(Boolean).join(" "); }
function lineTitle(l) { return [l.name, l.size].filter(Boolean).join(" "); }
function lineSub(l) { return [l.glaze, l.pattern && !norm(l.name).includes(norm(l.pattern)) ? "Họa tiết " + l.pattern.toLowerCase() : ""].filter(Boolean).join(" · "); }
function allGroups() {
  const set = new Set([...(S.meta?.groups || []), ...DEFAULT_GROUPS]);
  for (const p of S.products.values()) if (p.group) set.add(p.group);
  return [...set];
}
function distinct(field, defaults = []) {
  const set = new Set(defaults);
  for (const p of S.products.values()) if (p[field]) set.add(p[field]);
  return [...set];
}
function sortProducts(list) { return list.sort((a, b) => (a.ord ?? 1e9) - (b.ord ?? 1e9) || a.code.localeCompare(b.code)); }

/* Mã tự tạo: nhóm + chữ đầu tên + quy cách + dòng men, ổn định với cùng dữ liệu */
function initials(s) {
  return noDia(s).toUpperCase().replace(/[Ø⌀∅]/g, "D").split(/[^A-Z0-9]+/).filter(Boolean).map(w => /^\d/.test(w) ? w : w[0]).join("");
}
function sizeTok(s) { return noDia(s).toUpperCase().replace(/[Ø⌀∅]/g, "D").replace(/\(.*?\)/g, "").replace(/[^A-Z0-9]/g, ""); }
function makeCode(v, taken) {
  const parts = [initials(v.group) || "SP", initials(v.name) || "X"];
  const st = sizeTok(v.size); if (st) parts.push(st);
  const gt = initials(v.glaze); if (gt) parts.push(gt);
  let base = parts.join("-"), code = base, i = 2;
  while (taken.has(code)) code = base + "-" + (i++);
  taken.add(code);
  return code;
}
const variantKey = v => [norm(v.name), norm(v.size), norm(v.glaze)].join("|");

function calc(d) {
  let subtotal = 0, missing = 0, qtyBad = 0, count = 0;
  for (const l of d.items) {
    const q = Number.isInteger(l.qty) && l.qty > 0 ? l.qty : (qtyBad++, 0);
    count += q;
    if (l.price == null) missing++; else subtotal += l.price * q;
  }
  const disc = d.discount || { mode: "none", value: 0 };
  let discount = 0, discErr = "";
  if (disc.mode === "percent") {
    const v = Number(disc.value) || 0;
    if (v < 0 || v > 100) discErr = "Phần trăm giảm phải từ 0 đến 100";
    discount = Math.round(subtotal * Math.min(Math.max(v, 0), 100) / 100);
  } else if (disc.mode === "amount") {
    discount = Math.max(0, Math.round(Number(disc.value) || 0));
    if (discount > subtotal) discErr = "Số tiền giảm vượt tổng tiền vật phẩm";
  }
  discount = Math.min(discount, subtotal);
  const fees = (d.shipping || 0) + (d.install || 0) + (d.otherFee || 0);
  const total = subtotal - discount + fees;
  return { subtotal, discount, discErr, fees, total, missing, qtyBad, count, lines: d.items.length };
}
/* Loại ban thờ của mẫu (menu Đồ thờ → Mẫu ban thờ). Mẫu chưa chọn loại thì đoán theo dòng men chiếm nhiều sản phẩm nhất trong bộ. */
const ALTAR_CATS = [["lam-vang", "Ban thờ lam vẽ vàng"], ["lam", "Ban thờ lam"], ["hoang-tho", "Ban thờ hoàng thổ"], ["hoang-tho-vang", "Ban thờ hoàng thổ vẽ vàng"], ["ran", "Ban thờ rạn"], ["ran-vang", "Ban thờ rạn vẽ vàng"]];
const catLabel = k => (ALTAR_CATS.find(c => c[0] === k) || [])[1] || "";
function guessCat(d) {
  const n = new Map();
  for (const l of d.items || []) { const g = l.glaze || S.products.get(l.code)?.glaze || ""; if (g) n.set(g, (n.get(g) || 0) + (l.qty || 0)); }
  const g = norm([...n].sort((a, b) => b[1] - a[1])[0]?.[0] || ""), gold = /vang/.test(g);
  return /ran/.test(g) ? (gold ? "ran-vang" : "ran") : /hoang tho/.test(g) ? (gold ? "hoang-tho-vang" : "hoang-tho") : /lam/.test(g) ? (gold ? "lam-vang" : "lam") : "";
}
const recCat = r => r.category || guessCat(r);
function priceDiffs(d) {
  const out = [];
  for (const l of d.items) {
    const p = S.products.get(l.code);
    if (!p) continue;
    if ((p.price ?? null) !== (l.price ?? null)) out.push({ line: l, oldP: l.price ?? null, newP: p.price ?? null });
  }
  return out;
}
/* Đơn giá của dòng luôn theo bảng giá hiện tại, trừ dòng đã sửa tay (manual) cho riêng bộ đó */
function syncLinePrices(d) {
  let n = 0;
  for (const l of d.items || []) {
    const p = S.products.get(l.code);
    if (!p || l.manual) continue;
    const v = p.price ?? null;
    if ((l.price ?? null) !== v) { l.price = v; n++; }
  }
  return n;
}
/* Áp giá bảng giá vào bộ đang soạn và mọi mẫu/báo giá đã lưu, ghi lại những bản ghi có đổi */
async function syncAllPrices() {
  const clean = S.draft && !draftDirty();
  if (S.draft && syncLinePrices(S.draft)) { if (clean && S.draft.id) S.draftBase = contentSig(S.draft); persistDraft(); }
  const changed = [...S.records.values()].filter(r => syncLinePrices(r));
  // Người không có quyền lưu mẫu / báo giá chỉ thấy giá mới trên màn hình; người có quyền ghi lại (không tính là người sửa)
  if (!changed.length || !S.dbOK || !CAN.edit) return;
  try { await DB.run(["records"], "readwrite", t => changed.forEach(r => t.objectStore("records").put(r, { auto: true }))); }
  catch (e) { toast("Chưa ghi được giá mới vào mẫu/báo giá: " + errMsg(e), "bad"); }
}
function newDraft() {
  return {
    id: null, kind: "new", name: "", desc: "", altarSize: "", imageId: null, imageSig: null, items: [],
    discount: { mode: "none", value: 0 }, shipping: 0, install: 0, otherFee: 0, otherFeeLabel: "", note: "", vatNote: "",
    customer: { name: "", phone: "", address: "" }, quoteCode: "", quoteDate: todayISO(), validUntil: "",
    createdAt: null, updatedAt: null, sourceTemplateId: null
  };
}
const contentSig = d => JSON.stringify([d.name, d.desc, d.altarSize, d.imageId, d.items, d.discount, d.shipping, d.install, d.otherFee, d.otherFeeLabel, d.note, d.vatNote, d.customer, d.quoteCode, d.quoteDate, d.validUntil]);
const itemsSig = d => d.items.map(i => i.code + "x" + i.qty).join("|");
function draftDirty() { return S.draft && (S.draft.id ? contentSig(S.draft) !== S.draftBase : (S.draft.items.length > 0 || !!S.draft.imageId || !!S.draft.name)); }
function nextQuoteCode() {
  const d = new Date(), day = String(d.getFullYear()).slice(2) + String(d.getMonth() + 1).padStart(2, "0") + String(d.getDate()).padStart(2, "0");
  const c = S.meta.counters || (S.meta.counters = {});
  let n = (c[day] || 0) + 1, code;
  const used = new Set([...S.records.values()].map(r => r.quoteCode));
  do { code = `BG${day}-${String(n).padStart(3, "0")}`; n++; } while (used.has(code));
  c[day] = n - 1;
  return code;
}

/* ===================== Khởi động ===================== */
/* Dữ liệu dùng chung của sổ (bảng giá, mẫu, báo giá) + quyền; keepDraft: giữ bộ đang soạn khi tải lại vì người khác vừa sửa */
async function loadAll(keepDraft = false) {
  const { can, user, kv, products: prods, records: recs, wholesale } = await DB.rpc("altar_load");
  S.wholesale = new Map(Object.entries(wholesale || {}));
  setRights(can); S.user = user;
  S.products.clear(); S.records.clear();
  if (!keepDraft) { S.imgURL.forEach(u => URL.revokeObjectURL(u)); S.imgURL.clear(); S.imgMeta.clear(); }
  const kvm = Object.fromEntries(kv.map(x => [x.k, x.v]));
  S.meta = kvm.meta || { groups: [], counters: {}, priceVersion: 0, createdAt: new Date().toISOString() };
  S.lineImg = new Map(kv.filter(x => x.k.startsWith("line:")).map(x => [x.k, x.v?.images?.length ? x.v.images : x.v?.image ? [x.v.image] : []]).filter(x => x[1].length));
  prods.forEach(p => S.products.set(p.code, p));
  recs.forEach(r => S.records.set(r.id, r));
  if (!keepDraft) { S.draft = kvm.draft?.draft || newDraft(); S.draftBase = kvm.draft?.base || ""; }
  S.pe = null; S.loadedAt = Date.now();
  await syncAllPrices();
}
/* Nhiều người cùng dùng: mở lại danh sách / bảng giá thì lấy bản mới nhất (tối đa 20 giây một lần, không khi đang sửa bảng giá dở) */
async function refreshShared() {
  if (!S.dbOK || Date.now() - (S.loadedAt || 0) < 20000 || (S.pe && S.pe.dirty.size)) return false;
  try { await loadAll(true); return true; } catch { return false; }
}
/* Chỉ còn Tạo bộ và Mẫu; báo giá ban thờ xem ở Đơn hàng → Báo giá của sổ, giá sửa ở Hàng hóa */
const VIEW_KEYS = ["builder", "templates", "pricelist"];
async function boot() {
  try {
    await loadAll();
  } catch (e) {
    S.dbOK = false;
    S.meta = { groups: [], counters: {}, priceVersion: 0 }; S.draft = newDraft();
    toast("Không tải được dữ liệu từ máy chủ: " + errMsg(e) + ". Hãy tải lại trang.", "bad", 9000);
  }
  renderBnav();
  bindGlobal();
  let v = location.hash.slice(1);
  if (/^tpl-/.test(v)) { S.tplCat = v.slice(4); v = "templates"; }
  const openQ = /^open=/.test(v) ? decodeURIComponent(v.slice(5)) : "";
  if (!VIEW_KEYS.includes(v)) { try { v = localStorage.getItem("gvg_view") || "builder"; } catch { v = "builder"; } }
  show(v, true);
  if (openQ) openRecord(openQ);
  updateStoreChip();
}
/* Nhãn góc phải: nơi lưu + nhắc sao lưu khi đã lâu chưa sao lưu */
function backupAge() {
  const t = S.meta?.lastBackupAt;
  return t ? Math.floor((Date.now() - new Date(t).getTime()) / 864e5) : null;
}
function backupDue() { const a = backupAge(); return (S.products.size || S.records.size) && (a == null || a >= 7); }
function updateStoreChip() {
  const chip = $("#store-chip"), a = backupAge();
  if (!chip) return;
  chip.classList.toggle("bad", !S.dbOK);
  chip.classList.toggle("warn", S.dbOK && !!backupDue());
  $("#store-chip-text").textContent = !S.dbOK ? "Mất kết nối máy chủ" : a == null ? "Chưa sao lưu" : a === 0 ? "Đã sao lưu hôm nay" : `Sao lưu ${a} ngày trước`;
}

/* ===================== Điều hướng ===================== */
const VIEWS = { pricelist: () => renderPriceList(), builder: () => renderBuilder(), quotes: () => renderQuotes(), templates: () => renderTemplates(), prices: () => renderPrices(), data: () => renderData() };
const VIEW_TITLES = { pricelist: "Bảng giá đồ thờ", builder: "Tạo bộ ban thờ", quotes: "Báo giá khách hàng", templates: "Mẫu ban thờ", prices: "Bảng giá", data: "Sao lưu & dữ liệu" };
/* Thanh mục dưới đáy màn hình điện thoại (CSS ẩn trên máy tính) */
function renderBnav() {
  const it = (v, icon, text) => `<button type="button" class="bn" data-view="${v}" aria-selected="false">${icon}<span>${text}</span></button>`;
  $("#bnav").innerHTML = it("builder", ICON.set, "Tạo bộ") + it("templates", ICON.grid, "Mẫu") + it("pricelist", ICON.tag, "Bảng giá")
    + `<button type="button" class="bn" id="bnav-more" aria-selected="false">${ICON.more}<span>Thêm</span></button>`;
}
function openMoreSheet() {
  actionSheet("Thêm", [
    EMBEDDED && { text: "Chức năng khác của sổ", sub: "Đơn hàng, khách hàng, kho, sổ quỹ…", icon: ICON.grid, run: () => toShell({ type: "altar-menu" }) }
  ]);
}
async function leaveGuard(target) {
  if (S.pe && S.pe.dirty.size && S.view === "prices" && target !== "prices") {
    const r = await choiceBox({
      title: "Bảng giá có thay đổi chưa lưu", html: `<p>Bạn đã sửa <b>${S.pe.dirty.size}</b> dòng trong bảng giá nhưng chưa lưu.</p>`,
      choices: [{ text: "Ở lại", value: "stay" }, { text: "Bỏ thay đổi", value: "discard", cls: "danger" }, { text: "Lưu thay đổi", value: "save", cls: "primary" }]
    });
    if (!r || r === "stay") return false;
    if (r === "discard") S.pe = null;
    if (r === "save" && !(await savePriceEdits())) return false;
  }
  return true;
}
async function show(v, force) {
  if (!VIEW_KEYS.includes(v)) v = "builder";
  if (!force && v === S.view) { VIEWS[v](); return; }
  if (!force && !(await leaveGuard(v))) return;
  S.view = v;
  try { localStorage.setItem("gvg_view", v); } catch { }
  try { history.replaceState(null, "", "#" + v); } catch { }
  toShell({ type: "altar-view", view: v === "templates" && S.tplCat ? "tpl-" + S.tplCat : v });
  $$(".tab,.bn[data-view]").forEach(t => t.setAttribute("aria-selected", String(t.dataset.view === v)));
  $("#bnav-more")?.setAttribute("aria-selected", String(v === "data"));
  $("#appbar-title").textContent = VIEW_TITLES[v];
  Object.keys(VIEWS).forEach(k => $("#view-" + k).hidden = k !== v);
  VIEWS[v]();
  window.scrollTo(0, 0);
  if (v !== "builder" && (await refreshShared()) && S.view === v) VIEWS[v]();
}
function bindGlobal() {
  document.addEventListener("click", e => {
    const t = e.target.closest("[data-view]");
    if (t && (t.classList.contains("tab") || t.classList.contains("bn") || t.id === "store-chip" || t.dataset.go)) { e.preventDefault(); show(t.dataset.view); }
    if (e.target.closest("#bnav-more")) openMoreSheet();
    $$("details.menu[open]").forEach(m => { if (!m.contains(e.target)) m.open = false; });
  });
  // Trang sổ bán hàng bao ngoài chọn mục trên menu của sổ (Đồ thờ → Báo giá đồ thờ…)
  window.addEventListener("message", e => { if (e.origin === location.origin && e.data?.type === "altar-show") { if (e.data.cat !== undefined) S.tplCat = e.data.cat; show(e.data.view, e.data.cat !== undefined); } else if (e.origin === location.origin && e.data?.type === "altar-open") openRecord(e.data.id); });
  // Quay lại tab sau khi làm việc khác: lấy dữ liệu mới nhất người khác vừa lưu
  document.addEventListener("visibilitychange", async () => { if (!document.hidden && S.view !== "builder" && (await refreshShared())) VIEWS[S.view](); });
  window.addEventListener("beforeunload", e => {
    if ((S.pe && S.pe.dirty.size) || (S.draft && S.draft.id && draftDirty())) { e.preventDefault(); e.returnValue = ""; }
  });
}
