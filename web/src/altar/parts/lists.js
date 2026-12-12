/* ===================== MẪU BAN THỜ ===================== */
function recThumb(r, cls) {
  const u = r.imageId ? S.imgURL.get(r.imageId) : null;
  if (r.imageId && !u) imageURL(r.imageId).then(x => { $$(`[data-rimg="${r.id}"]`).forEach(el => { if (x) el.innerHTML = `<img src="${x}" alt="">`; }); });
  return `<div class="${cls}" data-rimg="${r.id}">${u ? `<img src="${u}" alt="">` : ICON.vase}</div>`;
}
function renderTemplates() {
  const el = $("#view-templates");
  const q = norm(S.tplQ);
  const list = [...S.records.values()].filter(r => r.kind === "template" && (!S.tplCat || recCat(r) === S.tplCat || (S.tplCat === "none" && !recCat(r))) && (!q || norm(r.name + " " + r.desc).includes(q))).sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
  const n = selectedTemplates().length, allOn = list.length && list.every(r => S.tplSel.has(r.id)), someOn = list.some(r => S.tplSel.has(r.id));
  const nCat = k => [...S.records.values()].filter(r => r.kind === "template" && (k === "none" ? !recCat(r) : !k || recCat(r) === k)).length;
  el.innerHTML = `<div class="cat-tabs">${[["", "Tất cả mẫu"], ...ALTAR_CATS, ...(nCat("none") ? [["none", "Chưa xếp loại"]] : [])].map(([k, t]) => `<button type="button" class="chip-btn${S.tplCat === k ? " on" : ""}" data-act="tpl-cat" data-cat="${k}">${t} <span>${nCat(k)}</span></button>`).join("")}</div>
  <div class="panel sel-bar${n ? " on" : ""}">${list.length ? `<label class="check"><input type="checkbox" id="tpl-all" ${allOn ? "checked" : ""}> Chọn tất cả${q ? " mẫu đang lọc" : ""}</label>
      <button class="btn sm primary" data-act="pdf-sel" ${n ? "" : "disabled"}><span class="d-only">Xuất PDF gộp</span><span class="m-only">${ICON.share} Gửi PDF gộp</span>${n ? ` (${n})` : ""}</button>${n ? `<button class="btn sm ghost" data-act="sel-clear">Bỏ chọn</button>` : ""}` : ""}
      <span class="muted grow">${n ? `Đã chọn <b>${n}</b> mẫu. Trong file PDF, các mẫu xếp theo thứ tự bạn tích chọn.` : list.length ? "Tích chọn nhiều mẫu để xuất chung một file PDF báo giá." : ""}</span>
      <input class="inp sel-q" type="search" id="tpl-q" placeholder="Tìm mẫu…" value="${esc(S.tplQ)}"><button class="btn sm primary sel-new" data-act="new">${ICON.plus} Tạo bộ mới</button></div>
    ${list.length ? `<div class="tgrid">${list.map(r => { const c = calc(r), pd = priceDiffs(r).length, on = S.tplSel.has(r.id); return `<article class="card tcard${on ? " sel" : ""}">
      <label class="tc-sel" title="Chọn để xuất PDF gộp"><input type="checkbox" data-sel="${r.id}" ${on ? "checked" : ""} aria-label="Chọn mẫu ${esc(r.name || "")}"></label>
      ${recThumb(r, "tc-img")}
      <div class="tc-body"><h3>${esc(r.name || "Chưa đặt tên")}</h3>${recCat(r) ? `<div><span class="chip lam">${catLabel(recCat(r))}</span></div>` : ""}${r.desc ? `<div class="muted" style="font-size:13px">${esc(r.desc)}</div>` : ""}
        <div class="muted" style="font-size:12.5px">${r.items.length} dòng sản phẩm · ${c.count} SP · cập nhật ${fmtDate(r.updatedAt)}${r.updatedBy?.name ? " · " + esc(r.updatedBy.name) : ""}</div>
        <div class="tc-total">${money(c.total)} ${c.missing ? '<span class="chip bad">Tạm tính</span>' : ""}</div>
        ${pd ? `<div><span class="chip gold">Giá sửa tay (${pd} dòng)</span></div>` : ""}</div>
      <div class="tc-acts"><button class="btn sm primary" data-act="open" data-id="${r.id}">Mở / sửa</button><button class="btn sm" data-act="quote" data-id="${r.id}">Tạo báo giá</button><button class="btn sm d-only" data-act="dup" data-id="${r.id}">Nhân bản</button><button class="btn sm d-only" data-act="png-np" data-id="${r.id}" title="Ảnh không có giá, gửi nhà xưởng chuẩn bị hàng">Ảnh không giá</button><button class="btn sm ghost danger d-only" data-act="del" data-id="${r.id}">Xóa</button><button class="btn sm m-only" data-act="rec-more" data-id="${r.id}" aria-label="Thao tác khác: ${esc(r.name || "")}">${ICON.more}</button></div>
    </article>`; }).join("")}</div>` : `<div class="panel empty">${q ? "Không có mẫu khớp tìm kiếm." : `Chưa có mẫu nào. Vào <b>Tạo bộ ban thờ</b>, chọn sản phẩm rồi bấm <b>Lưu mẫu</b>.`}</div>`}`;
  $("#tpl-q").oninput = debounce(e => { S.tplQ = e.target.value; renderTemplates(); const i = $("#tpl-q"); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 250);
  const all = $("#tpl-all"); if (all) all.indeterminate = someOn && !allOn;
  el.onclick = onListClick;
  el.onchange = e => {
    const t = e.target;
    if (t.id === "tpl-all") list.forEach(r => t.checked ? S.tplSel.add(r.id) : S.tplSel.delete(r.id));
    else if (t.dataset.sel) t.checked ? S.tplSel.add(t.dataset.sel) : S.tplSel.delete(t.dataset.sel);
    else return;
    renderTemplates();
  };
}
/* Mẫu đang tích chọn, theo thứ tự tích; bỏ qua mẫu đã bị xóa */
function selectedTemplates() {
  return [...S.tplSel].map(id => S.records.get(id)).filter(r => r && r.kind === "template");
}
async function onListClick(e) {
  const b = e.target.closest("[data-act]"); if (!b) return;
  const id = b.dataset.id, a = b.dataset.act;
  if (a === "new") { if (await confirmDiscard()) { S.draft = newDraft(); S.draftBase = ""; persistDraft(); show("builder", true); } }
  else if (a === "tpl-cat") { S.tplCat = b.dataset.cat; toShell({ type: "altar-view", view: S.tplCat ? "tpl-" + S.tplCat : "templates" }); renderTemplates(); }
  else if (a === "open") openRecord(id);
  else if (a === "quote") quoteFromTemplate(id);
  else if (a === "dup") duplicateRecord(id);
  else if (a === "del") deleteRecord(id);
  else if (a === "pdf-sel") exportPDFMerged(selectedTemplates(), { share: isPhone() });
  else if (a === "pdf-send") exportPDF(S.records.get(id), { share: true });
  else if (a === "rec-more") recordMenu(id);
  else if (a === "sel-clear") { S.tplSel.clear(); renderTemplates(); }
  else if (a === "pdf" || a === "png") { const r = S.records.get(id); a === "pdf" ? exportPDF(r) : exportPNG(r); }
  else if (a === "png-np") exportPNG(S.records.get(id), { noPrice: true });
}
/* Menu ⋯ của một mẫu / báo giá trên điện thoại */
function recordMenu(id) {
  const r = S.records.get(id); if (!r) return;
  const isQ = r.kind === "quote";
  actionSheet(isQ ? `Báo giá ${r.quoteCode}` : r.name || "Mẫu ban thờ", [
    !isQ && { text: "Gửi PDF", sub: "Zalo, Tin nhắn, Mail hoặc lưu vào máy", icon: ICON.share, run: () => exportPDF(r, { share: true }) },
    { text: "Gửi ảnh (PNG)", icon: ICON.img, run: () => exportPNG(r, { share: true }) },
    { text: "Gửi ảnh không giá cho xưởng", sub: "Chỉ tên, quy cách, số lượng – không có giá", icon: ICON.img, run: () => exportPNG(r, { share: true, noPrice: true }) },
    { text: "Xem trước bản A4", icon: ICON.doc, run: () => openPreview(r) },
    { text: "Tải PDF về máy", icon: ICON.dl, run: () => exportPDF(r) },
    CAN.edit && { text: "Nhân bản", sub: isQ ? "Thành báo giá mới" : "Mẫu gốc không đổi", icon: ICON.addsq, run: () => duplicateRecord(id) },
    CAN.edit && { text: isQ ? "Xóa báo giá" : "Xóa mẫu", icon: ICON.x, cls: "danger", run: () => deleteRecord(id) }
  ]);
}
async function duplicateRecord(id) {
  const r = S.records.get(id); if (!r || !need("edit")) return;
  const now = new Date().toISOString();
  const c = clone(r);
  c.id = uid(r.kind === "quote" ? "q" : "tpl"); c.createdAt = now; c.updatedAt = now; c.items.forEach(l => l.lid = uid("l"));
  if (r.kind === "quote") { c.quoteCode = nextQuoteCode(); c.quoteDate = todayISO(); c.name = r.name; }
  else { c.name = (r.name || "Mẫu") + " (bản sao)"; c.sourceTemplateId = r.id; }
  busy("Đang nhân bản…");
  try {
    await DB.run(["records", "kv"], "readwrite", t => { t.objectStore("records").put(c); t.objectStore("kv").put({ k: "meta", v: S.meta }); });
    S.records.set(c.id, c); busy();
    toast(r.kind === "quote" ? `Đã nhân bản thành báo giá ${c.quoteCode}` : `Đã nhân bản thành “${c.name}”. Mẫu gốc không đổi.`);
    S.view === "quotes" ? renderQuotes() : renderTemplates();
  } catch (e) { busy(); toast("Không nhân bản được: " + errMsg(e), "bad"); }
}
async function deleteRecord(id) {
  const r = S.records.get(id); if (!r || !need("edit")) return;
  const label = r.kind === "quote" ? `báo giá ${r.quoteCode} (${r.customer?.name || "khách"})` : `mẫu “${r.name}”`;
  if (!(await confirmBox({ title: "Xóa " + (r.kind === "quote" ? "báo giá" : "mẫu") + "?", html: `<p>Xóa vĩnh viễn ${esc(label)}? Thao tác này không hoàn tác được (trừ khi khôi phục từ bản sao lưu).</p>`, okText: "Xóa", danger: true }))) return;
  try {
    const stillUsed = r.imageId && ([...S.records.values()].some(x => x.id !== id && x.imageId === r.imageId) || S.draft.imageId === r.imageId || [...S.products.values()].some(p => p.image === r.imageId));
    await DB.run(["records", "images"], "readwrite", t => { t.objectStore("records").delete(id); if (r.imageId && !stillUsed) t.objectStore("images").delete(r.imageId); });
    S.records.delete(id);
    if (S.draft.id === id) { S.draft.id = null; S.draftBase = ""; persistDraft(); }
    toast("Đã xóa " + label);
    S.view === "quotes" ? renderQuotes() : renderTemplates();
  } catch (e) { toast("Không xóa được: " + errMsg(e), "bad"); }
}
/* ===================== BÁO GIÁ KHÁCH HÀNG ===================== */
/* Người lập và người sửa cuối (nếu khác) của một báo giá */
function whoMade(r) {
  const a = r.createdBy?.name, b = r.updatedBy?.name;
  if (!a && !b) return "";
  return `<div class="muted" style="font-size:12px">${a ? "Lập: " + esc(a) : ""}${b && b !== a ? `${a ? "<br>" : ""}Sửa: ${esc(b)}` : ""}</div>`;
}
function renderQuotes() {
  const el = $("#view-quotes");
  const q = norm(S.quoteQ);
  const list = [...S.records.values()].filter(r => r.kind === "quote" && (!q || norm([r.quoteCode, r.customer?.name, r.customer?.phone, r.name].join(" ")).includes(q))).sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
  el.innerHTML = `<div class="view-head"><div><h1>Báo giá khách hàng</h1><p>Đơn giá trong báo giá tự theo bảng giá hiện tại, trừ dòng đã sửa giá tay khi soạn.</p></div>
    <div class="btn-row"><input class="inp" type="search" id="q-q" placeholder="Tìm mã, tên khách, SĐT…" value="${esc(S.quoteQ)}" style="width:240px"></div></div>
    ${list.length ? `<div class="tbl-wrap"><table class="list qlist"><thead><tr><th style="width:56px"></th><th>Mã báo giá</th><th>Khách hàng</th><th>Bộ đồ thờ</th><th>Ngày</th><th>Hiệu lực</th><th class="r">Tổng thanh toán</th><th style="width:440px"></th></tr></thead><tbody>
    ${list.map(r => { const c = calc(r), expired = r.validUntil && r.validUntil < todayISO(); return `<tr>
      <td>${recThumb(r, "thumb")}</td>
      <td><b class="num">${esc(r.quoteCode)}</b></td>
      <td><b>${esc(r.customer?.name || "")}</b><div class="muted" style="font-size:12px">${[r.customer?.phone && `<a class="tel" href="tel:${esc(r.customer.phone.replace(/[^\d+]/g, ""))}">${esc(r.customer.phone)}</a>`, esc(r.customer?.address || "")].filter(Boolean).join(" · ")}</div></td>
      <td>${esc(r.name)}<div class="muted" style="font-size:12px">${r.items.length} dòng · ${c.count} SP</div></td>
      <td>${esc(fmtDay(r.quoteDate))}${whoMade(r)}</td>
      <td>${r.validUntil ? `${esc(fmtDay(r.validUntil))}${expired ? ' <span class="chip off">Hết hạn</span>' : ""}` : '<span class="muted">—</span>'}</td>
      <td class="r"><b>${money(c.total)}</b>${c.missing ? '<div><span class="chip bad">Tạm tính</span></div>' : ""}</td>
      <td><div class="btn-row" style="justify-content:flex-end;gap:4px"><button class="btn sm primary" data-act="open" data-id="${r.id}">Mở</button><button class="btn sm m-only" data-act="pdf-send" data-id="${r.id}">${ICON.share} Gửi PDF</button><button class="btn sm d-only" data-act="pdf" data-id="${r.id}">PDF</button><button class="btn sm d-only" data-act="png" data-id="${r.id}">PNG</button><button class="btn sm d-only" data-act="png-np" data-id="${r.id}" title="Ảnh không có giá, gửi nhà xưởng chuẩn bị hàng">Ảnh không giá</button><button class="btn sm d-only" data-act="dup" data-id="${r.id}">Nhân bản</button><button class="btn sm ghost danger d-only" data-act="del" data-id="${r.id}">Xóa</button><button class="btn sm m-only" data-act="rec-more" data-id="${r.id}" aria-label="Thao tác khác: báo giá ${esc(r.quoteCode)}">${ICON.more}</button></div></td></tr>`; }).join("")}
    </tbody></table></div>` : `<div class="panel empty">${q ? "Không có báo giá khớp tìm kiếm." : `Chưa có báo giá nào. Mở một mẫu và bấm <b>Tạo báo giá</b>, hoặc soạn bộ mới rồi bấm <b>Lưu báo giá</b>.`}</div>`}`;
  $("#q-q").oninput = debounce(e => { S.quoteQ = e.target.value; renderQuotes(); const i = $("#q-q"); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 250);
  el.onclick = onListClick;
}
/* ===================== BẢNG GIÁ ĐỒ THỜ (chỉ xem) =====================
   Đọc thẳng từ Hàng hóa của sổ, mỗi dòng men một bảng: giá lẻ (mức giá 1) và giá sỉ (mức giá 2). Tên gọi kèm kích thước.
   Gõ tìm thì tìm trong cả năm dòng men. PDF: bảng giá lẻ (lam / hoàng thổ in chung hai dòng men) và bảng giá sỉ riêng từng dòng.
   Giá sỉ và PDF giá sỉ chỉ hiện với người có quyền xem giá sỉ đồ thờ (PDF tải qua máy chủ, không để công khai). */
const PRICE_LINES = [
  { k: "lam", label: "Men lam", glaze: "Men lam", pdf: "men-lam-lam-ve-vang.pdf", pdfSi: "si-men-lam.pdf" },
  { k: "lam-vang", label: "Lam vẽ vàng", glaze: "Lam vàng kim", pdf: "men-lam-lam-ve-vang.pdf", pdfSi: "si-lam-ve-vang.pdf" },
  { k: "ht", label: "Hoàng thổ", glaze: "Hoàng thổ", pdf: "hoang-tho-ve-vang.pdf", pdfSi: "si-hoang-tho.pdf" },
  { k: "ht-vang", label: "Hoàng thổ vẽ vàng", glaze: "Hoàng thổ vẽ vàng", pdf: "hoang-tho-ve-vang.pdf", pdfSi: "si-hoang-tho-ve-vang.pdf" },
  { k: "ran", label: "Men rạn", glaze: "Men rạn", pdf: "men-ran.pdf", pdfSi: "si-men-ran.pdf" }
];
const plName = p => [p.name, p.size && !norm(p.name).includes(norm(p.size)) ? p.size : ""].filter(Boolean).join(" ");
function priceLineRows(line, q) {
  const g = norm(line.glaze);
  return [...S.products.values()].filter(p => p.active !== false && norm(p.glaze || "") === g && (!q || norm([p.group, plName(p), p.code].join(" ")).includes(q)))
    .sort((a, b) => ((a.ord ?? Infinity) - (b.ord ?? Infinity)) || a.code.localeCompare(b.code, "vi", { numeric: true }));
}
/* Ảnh: mỗi mã và mỗi dòng sản phẩm (nhóm hàng trong một dòng men) có nhiều ảnh, ảnh đầu là ảnh chính. Mã chưa có ảnh riêng thì hiện ảnh của dòng (mờ).
   Ảnh lưu trên máy chủ, đường dẫn công khai /api/media/<sổ>/<mã ảnh> để bot chăm sóc khách lấy gửi cho khách. */
const lineKey = (glaze, group) => `line:${glaze || ""}|${group || ""}`;
const mediaSrc = id => `/api/media/${encodeURIComponent(BOOK)}/${encodeURIComponent(id)}`;
const ownImages = (kind, key) => kind === "line" ? S.lineImg.get(key) || [] : (p => p?.images?.length ? p.images : p?.image ? [p.image] : [])(S.products.get(key));
const lineImagesOf = p => S.lineImg.get(lineKey(p?.glaze, p?.group)) || [];
function plThumb(kind, key, own, fallback, label, big) {
  const id = own || fallback, n = (kind === "line" ? ownImages(kind, key) : own ? ownImages(kind, key) : []).length;
  return `<button type="button" class="pl-th${big ? " lg" : ""}${own ? "" : id ? " fb" : " empty"}" data-plimg="${kind}" data-k="${esc(key)}" aria-label="${esc(label)}" ${id || CAN.edit ? "" : "disabled"}>${id ? `<img loading="lazy" src="${mediaSrc(id)}" alt="">` : ICON.img}${n > 1 ? `<span class="pl-cnt">${n}</span>` : ""}</button>`;
}
/* Bỏ ảnh khỏi kho khi không còn nơi nào dùng */
async function dropImageIfUnused(id) {
  if (!id) return;
  const used = [...S.products.values()].some(p => p.image === id || p.images?.includes(id)) || [...S.lineImg.values()].some(l => l.includes(id)) || [...S.records.values()].some(r => r.imageId === id)
    || S.draft?.imageId === id || JSON.stringify(S.meta).includes(id);
  if (!used) { try { await DB.del("images", id); } catch { } S.imgURL.delete(id); }
}
/* Ghi lại danh sách ảnh của một mã / một dòng (ảnh đầu = ảnh chính) */
async function saveImages(kind, key, list) {
  if (kind === "line") {
    if (list.length) await DB.put("kv", { k: key, v: { image: list[0], images: list } }); else await DB.del("kv", key);
    if (list.length) S.lineImg.set(key, list); else S.lineImg.delete(key);
  } else {
    const p = S.products.get(key); if (!p) throw new Error("Sản phẩm không còn trong bảng giá");
    const np = { ...p, image: list[0] ?? null, images: list, updatedAt: new Date().toISOString() };
    await DB.put("products", np); S.products.set(key, np);
  }
}
/* Kéo thả: thả file ảnh vào một mã / một dòng để thêm ảnh; trong hộp ảnh kéo các ảnh để đổi thứ tự (ảnh đầu = ảnh chính) */
const isFileDrag = e => [...(e.dataTransfer?.types || [])].includes("Files");
/* Thêm các file ảnh vào danh sách ảnh của một mã / dòng; true khi đã lưu */
async function addImages(kind, key, files) {
  const list = [...files].filter(f => /^image\//.test(f.type));
  if (!list.length) { toast("Chỉ nhận file ảnh (JPG, PNG, WebP…)", "bad"); return false; }
  if (!CAN.edit) return need("edit");
  const own = ownImages(kind, key), ids = [];
  try {
    for (const [i, f] of list.entries()) { busy(`Đang lưu ảnh ${i + 1}/${list.length}…`); ids.push(await storeImageFile(f, 1200)); }
    await saveImages(kind, key, [...own, ...ids]); busy(); toast(`Đã thêm ${ids.length} ảnh`); renderPriceList(); return true;
  } catch (e) { busy(); toast("Không lưu được ảnh: " + errMsg(e), "bad"); return false; }
}
/* Kéo file ảnh vào bất kỳ đâu trong trình duyệt là nhận ngay:
   hộp ảnh đang mở → thêm vào ảnh đang xem (cả màn hình là vùng thả); đang ở bảng giá → thêm vào mã / dòng gần con trỏ nhất (đang sáng viền). */
let GAL = null, dropBox = null;
function dropTarget(e) {
  if (!CAN.edit || !isFileDrag(e)) return null;
  if (GAL) return { kind: GAL.kind, key: GAL.key, title: GAL.title, full: true };
  if (S.view !== "pricelist" || $("#modal-root")?.children.length) return null;
  let best = null, bd = Infinity;
  for (const r of $$("#view-pricelist tr[data-dz]")) {
    const b = r.getBoundingClientRect(); if (b.bottom < 0 || b.top > innerHeight) continue;
    const d = e.clientY < b.top ? b.top - e.clientY : e.clientY > b.bottom ? e.clientY - b.bottom : 0;
    if (d < bd) { bd = d; best = r; }
  }
  if (!best) return null;
  const kind = best.dataset.dz, key = best.dataset.k, p = kind === "sku" ? S.products.get(key) : null;
  return { kind, key, title: kind === "line" ? key.slice(5).replace("|", " · ") : plName(p || {}) || key, row: best };
}
function clearDrop() { $$("tr.dz").forEach(x => x.classList.remove("dz")); dropBox?.remove(); dropBox = null; }
document.addEventListener("dragover", e => {
  const t = dropTarget(e); if (!t) return;
  e.preventDefault(); e.dataTransfer.dropEffect = "copy";
  $$("tr.dz").forEach(x => x !== t.row && x.classList.remove("dz")); t.row?.classList.add("dz");
  if (!dropBox) { dropBox = document.createElement("div"); document.body.appendChild(dropBox); }
  dropBox.className = t.full ? "dnd-full" : "dnd-pill";
  const html = t.full ? `${ICON.upload}<b>Thả ảnh vào đây</b><span>để thêm vào «${esc(t.title)}»</span>` : `${ICON.upload}<span>Thả để thêm ảnh vào <b>${esc(t.title)}</b></span>`;
  if (dropBox.dataset.h !== html) { dropBox.innerHTML = html; dropBox.dataset.h = html; }
});
document.addEventListener("dragleave", e => { if (!e.relatedTarget) clearDrop(); });
document.addEventListener("drop", async e => {
  const t = dropTarget(e); clearDrop(); if (!t) return;
  e.preventDefault();
  if (await addImages(t.kind, t.key, e.dataTransfer.files) && GAL) GAL.redraw();
});
/* Hộp quản lý ảnh: xem, thêm (kéo thả hoặc chọn nhiều ảnh), kéo để đổi thứ tự, đặt ảnh chính, xóa */
function openGallery(kind, key) {
  const p = kind === "sku" ? S.products.get(key) : null;
  const title = kind === "line" ? key.slice(5).replace("|", " · ") : plName(p || {}) || key;
  const body = document.createElement("div"); body.className = "gal-wrap";
  let dragIdx = null;
  const draw = () => {
    const own = ownImages(kind, key), shared = kind === "sku" && !own.length ? lineImagesOf(p) : [];
    const tile = (id, i, ro) => `<div class="gal-t${ro ? " ro" : ""}" ${CAN.edit && !ro ? `draggable="true" data-i="${i}"` : ""}><img draggable="false" loading="lazy" src="${mediaSrc(id)}" alt="" data-zoom="${esc(id)}">${i === 0 && !ro ? '<span class="gal-main">Ảnh chính</span>' : ""}${CAN.edit && !ro ? `<div class="gal-a">${i ? `<button type="button" data-main="${i}" title="Đặt làm ảnh chính" aria-label="Đặt làm ảnh chính"><svg class="icon" viewBox="0 0 24 24" fill="currentColor"><path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/></svg></button>` : ""}<button type="button" class="del" data-del="${i}" title="Xóa ảnh" aria-label="Xóa ảnh">${ICON.x}</button></div>` : ""}</div>`;
    body.innerHTML = `${shared.length ? '<p class="gal-note">Mã này chưa có ảnh riêng, đang dùng ảnh chung của dòng. Thêm ảnh để dùng ảnh riêng.</p>' : own.length > 1 && CAN.edit ? '<p class="gal-note">Kéo ảnh để đổi thứ tự. Ảnh đầu tiên là ảnh chính, hiện ở bảng giá.</p>' : ""}
      <div class="gal">${own.map((id, i) => tile(id, i)).join("")}${shared.map((id, i) => tile(id, i, true)).join("")}${CAN.edit ? `<button type="button" class="gal-add" data-add>${ICON.upload}<b>Kéo thả ảnh vào đây</b><span>hoặc bấm để chọn nhiều ảnh</span></button>` : ""}</div>
      ${!own.length && !shared.length && !CAN.edit ? '<p class="muted">Chưa có ảnh.</p>' : ""}`;
  };
  const change = async (list, old) => {
    busy("Đang lưu ảnh…");
    try { await saveImages(kind, key, list); for (const id of old || []) if (!list.includes(id)) await dropImageIfUnused(id); busy(); }
    catch (e) { busy(); toast("Không lưu được ảnh: " + errMsg(e), "bad"); }
    draw(); renderPriceList();
  };
  const clearMarks = () => $$(".over-l,.over-r,.dragging", body).forEach(t => t.classList.remove("over-l", "over-r", "dragging"));
  draw();
  GAL = { kind, key, title, redraw: draw };
  modal({ title: "Ảnh: " + title, size: "mid", body, onClose: () => { GAL = null; }, onMount: el => {
    body.addEventListener("click", async e => {
      const z = e.target.closest("[data-zoom]"), add = e.target.closest("[data-add]"), del = e.target.closest("[data-del]"), mn = e.target.closest("[data-main]");
      const own = ownImages(kind, key);
      if (z) { const lb = document.createElement("div"); lb.className = "lightbox"; lb.innerHTML = `<img src="${mediaSrc(z.dataset.zoom)}" alt="">`; lb.onclick = () => lb.remove(); document.body.appendChild(lb); }
      else if (add) pickFiles("image/*", async files => { if (await addImages(kind, key, files)) draw(); });
      else if (del) { const i = +del.dataset.del; await change(own.filter((_, j) => j !== i), [own[i]]); }
      else if (mn) { const i = +mn.dataset.main; await change([own[i], ...own.filter((_, j) => j !== i)]); }
    });
    if (!CAN.edit) return;
    body.addEventListener("dragstart", e => { const t = e.target.closest?.(".gal-t[data-i]"); if (!t) return; dragIdx = +t.dataset.i; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", "anh"); setTimeout(() => t.classList.add("dragging"), 0); });
    body.addEventListener("dragend", () => { dragIdx = null; clearMarks(); });
    body.addEventListener("dragover", e => {
      const t = e.target.closest(".gal-t[data-i]"); if (dragIdx == null || !t) return;
      e.preventDefault(); const r = t.getBoundingClientRect(), left = e.clientX < r.left + r.width / 2;
      clearMarks(); $$(".gal-t[data-i]", body)[dragIdx]?.classList.add("dragging"); t.classList.add(left ? "over-l" : "over-r");
    });
    body.addEventListener("drop", async e => {
      e.preventDefault();
      const t = e.target.closest(".gal-t[data-i]"); if (dragIdx == null || !t) return clearMarks();
      const own = ownImages(kind, key), from = dragIdx; let to = +t.dataset.i;
      if (e.clientX >= t.getBoundingClientRect().left + t.offsetWidth / 2) to++;
      dragIdx = null; clearMarks();
      const list = own.filter((_, j) => j !== from); list.splice(to > from ? to - 1 : to, 0, own[from]);
      if (list.some((id, j) => id !== own[j])) await change(list);
    });
  } });
}
function plImgClick(kind, key) {
  const p = kind === "sku" ? S.products.get(key) : null;
  if (!CAN.edit && !ownImages(kind, key).length && !lineImagesOf(p).length) return;
  openGallery(kind, key);
}
function priceLineTable(line, rows) {
  const groups = new Map(); rows.forEach(r => { const k = r.group || "Khác"; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); });
  const pr = v => v == null ? '<span class="muted">—</span>' : money(v);
  return `<div class="tbl-wrap"><table class="list plist"><thead><tr><th style="width:60px"></th><th style="width:90px">Mã SP</th><th>Tên sản phẩm</th><th style="width:70px">ĐVT</th><th class="r" style="width:140px">Giá lẻ</th>${CAN.wholesale ? '<th class="r" style="width:140px">Giá sỉ</th>' : ""}</tr></thead><tbody>
    ${[...groups].map(([g, rs]) => `<tr class="pl-group" data-dz="line" data-k="${esc(lineKey(rs[0].glaze, rs[0].group))}"><td colspan="${CAN.wholesale ? 6 : 5}"><div class="pl-gh">${plThumb("line", lineKey(rs[0].glaze, rs[0].group), S.lineImg.get(lineKey(rs[0].glaze, rs[0].group))?.[0], null, "Ảnh dòng " + g, true)}<div class="grow"><b>${esc(g)}</b><div class="pl-gsub">${rs.length} mã${(ps => ps.length ? " · từ " + money(Math.min(...ps)) : "")(rs.map(r => r.price).filter(v => v > 0))}</div></div>${CAN.edit ? `<button type="button" class="btn sm" data-plimg="line" data-k="${esc(lineKey(rs[0].glaze, rs[0].group))}">${ICON.img} Ảnh dòng</button>` : ""}</div></td></tr>${rs.map(r => `<tr data-dz="sku" data-k="${esc(r.code)}"><td class="pl-i">${plThumb("sku", r.code, ownImages("sku", r.code)[0], lineImagesOf(r)[0], "Ảnh " + plName(r))}</td><td class="muted num pl-c">${esc(r.code)}</td><td class="pl-n"><b>${esc(plName(r))}</b><div class="pl-meta muted">${esc(r.code)}${r.unit ? ` · ${esc(r.unit)}` : ""}</div></td><td class="pl-u">${esc(r.unit || "")}</td><td class="r pl-p" data-l="Lẻ"><b>${pr(r.price)}</b></td>${CAN.wholesale ? `<td class="r pl-p" data-l="Sỉ">${pr(S.wholesale.get(r.code) ?? null)}</td>` : ""}</tr>`).join("")}`).join("")}
  </tbody></table></div>`;
}
/* Mở PDF giá sỉ: mở thẻ mới ngay khi bấm (tránh bị chặn cửa sổ bật lên), tải file qua máy chủ rồi đưa vào thẻ đó */
async function openWholesalePDF(name) {
  const w = window.open("", "_blank");
  try {
    const { data } = await DB.rpc("altar_wholesale_pdf", { name });
    const url = URL.createObjectURL(new Blob([Uint8Array.from(atob(data), c => c.charCodeAt(0))], { type: "application/pdf" }));
    if (w) w.location = url; else location.href = url;
  } catch (e) { if (w) w.close(); toast("Chưa mở được bảng giá sỉ: " + errMsg(e), "bad"); }
}
function renderPriceList() {
  const el = $("#view-pricelist"), q = norm(S.plQ || "");
  if (!PRICE_LINES.some(l => l.k === S.plLine)) S.plLine = "lam";
  const lines = q ? PRICE_LINES : PRICE_LINES.filter(l => l.k === S.plLine);
  const parts = lines.map(l => ({ l, rows: priceLineRows(l, q) })).filter(x => !q || x.rows.length);
  el.innerHTML = `<div class="cat-tabs">${PRICE_LINES.map(l => `<button type="button" class="chip-btn${!q && S.plLine === l.k ? " on" : ""}" data-pl="${l.k}">${l.label}</button>`).join("")}</div>
    <div class="panel sel-bar"><input class="inp sel-q pl-q" type="search" id="pl-q" placeholder="Tìm tên sản phẩm, kích thước, mã…" value="${esc(S.plQ || "")}">
      <span class="muted grow">${q ? `Tìm trong cả năm dòng men: ${parts.reduce((s, x) => s + x.rows.length, 0)} sản phẩm` : "Giá lấy từ Hàng hóa của sổ, sửa giá ở Hàng hóa." + (CAN.edit ? " Kéo ảnh thả vào một mã hoặc một dòng để thêm ảnh." : "")}</span>
      ${q ? "" : (l => `<a class="btn sm" href="./bang-gia-do-tho/${l.pdf}" target="_blank" rel="noopener">PDF giá lẻ</a>${CAN.wholesale ? `<button type="button" class="btn sm" data-pdfsi="${l.pdfSi}">PDF giá sỉ ${l.label}</button>` : ""}`)(PRICE_LINES.find(l => l.k === S.plLine))}</div>
    ${parts.length ? parts.map(x => `${q ? `<h3 class="pl-line">${x.l.label}</h3>` : ""}${x.rows.length ? priceLineTable(x.l, x.rows) : '<div class="panel empty">Chưa có sản phẩm của dòng men này trong Hàng hóa.</div>'}`).join("") : '<div class="panel empty">Không có sản phẩm khớp tìm kiếm.</div>'}`;
  $("#pl-q").oninput = debounce(e => { S.plQ = e.target.value; renderPriceList(); const i = $("#pl-q"); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 200);
    el.onclick = e => { const im = e.target.closest("[data-plimg]"); if (im) return plImgClick(im.dataset.plimg, im.dataset.k); const f = e.target.closest("[data-pdfsi]"); if (f) return openWholesalePDF(f.dataset.pdfsi); const b = e.target.closest("[data-pl]"); if (!b) return; S.plLine = b.dataset.pl; S.plQ = ""; renderPriceList(); };
}
/* ===================== SAO LƯU & DỮ LIỆU (Quản lý sổ) ===================== */
async function renderData() {
  const el = $("#view-data");
  const nT = [...S.records.values()].filter(r => r.kind === "template").length, nQ = [...S.records.values()].filter(r => r.kind === "quote").length;
  const age = backupAge();
  el.innerHTML = `<div class="view-head"><div><h1>Sao lưu & dữ liệu</h1><p>Dữ liệu đồ thờ lưu <b>trong sổ</b> trên máy chủ, cùng bản sao lưu hằng đêm của sổ. Bản sao lưu riêng dưới đây dùng để cất giữ hoặc chuyển dữ liệu đồ thờ sang nơi khác.</p></div></div>
  ${backupDue() ? `<div class="banner warn"><span class="grow">${age == null ? "Bạn <b>chưa xuất bản sao lưu</b> đồ thờ lần nào." : `Lần xuất bản sao lưu gần nhất cách đây <b>${age} ngày</b>.`} Hãy xuất bản sao lưu và cất file ở nơi an toàn.</span><button class="btn sm primary" data-act="backup">Sao lưu ngay</button></div>` : ""}
  <div class="empty-state">
    <div class="panel">
      <h3 style="margin:0 0 8px">Dữ liệu hiện có</h3>
      <div class="sumrow"><span class="chip lam">${S.products.size} sản phẩm trong bảng giá</span><span class="chip lam">${nT} mẫu ban thờ</span><span class="chip lam">${nQ} báo giá</span></div>
      <p class="muted" style="margin:0 0 14px">${age == null ? "Chưa xuất bản sao lưu lần nào." : `Sao lưu gần nhất: ${esc(fmtDate(S.meta.lastBackupAt))}.`} ${S.dbOK ? "" : '<b class="na">Không kết nối được máy chủ.</b>'}</p>
      <div class="btn-row"><button class="btn primary" data-act="backup">Xuất bản sao lưu đầy đủ</button></div>
      <p class="muted" style="margin:12px 0 0;font-size:12.5px">Bản sao lưu là một file .json gồm bảng giá, ảnh sản phẩm, ảnh ban thờ, mẫu, báo giá và bản nháp đang soạn của bạn.</p>
    </div>
    <div class="panel">
      <h3 style="margin:0 0 8px">Nạp dữ liệu từ file</h3>
      <p class="muted" style="margin:0 0 12px">Nạp một bản sao lưu .json: file xuất từ trang này hoặc từ <b>web báo giá cũ</b> (Sao lưu → Xuất bản sao lưu đầy đủ), hoặc file bảng giá gốc <code>pdf_data.json</code>.</p>
      <button class="btn" data-act="restore" ${S.dbOK ? "" : "disabled"}>Khôi phục từ bản sao lưu</button>
      <p class="muted" style="margin:12px 0 0;font-size:12.5px">Trước khi thay thế toàn bộ, máy chủ tự sao lưu cả sổ để quay lại được.</p>
    </div>
  </div>`;
  el.onclick = e => {
    const b = e.target.closest("[data-act]"); if (!b) return;
    if (b.dataset.act === "backup") exportBackup();
    else if (b.dataset.act === "restore") pickFile(".json,application/json", f => restoreBackup(f));
  };
}
async function exportBackup() {
  if (!need("owner")) return;
  busy("Đang tạo bản sao lưu…");
  try {
    const data = await DB.rpc("altar_export");
    const blob = new Blob([JSON.stringify(data)], { type: "application/json" });
    busy();
    if (await saveFile(`Sao_luu_Gom_Vu_Gia_${todayISO()}.json`, blob)) {
      S.meta.lastBackupAt = data.exportedAt;
      try { await saveMeta(); } catch { }
      updateStoreChip();
      if (S.view === "data") renderData();
    }
  } catch (e) { busy(); toast("Không tạo được bản sao lưu: " + errMsg(e), "bad"); }
}
async function restoreBackup(file) {
  if (!need("owner")) return;
  let data;
  try { data = JSON.parse(await file.text()); } catch { return toast("File không phải bản sao lưu hợp lệ", "bad"); }
  // data/pdf_data.json (bảng giá gốc chép từ PDF): chỉ có danh sách sản phẩm
  if (data && Array.isArray(data.variants)) {
    const now = new Date().toISOString();
    const products = data.variants.filter(v => v && v.code).map(v => ({ ...v, image: v.image ?? null, createdAt: v.createdAt || now, updatedAt: now }));
    return restoreData({ app: "gom-vu-gia-bao-gia", products, records: [], images: [], kv: [] }, `bảng giá <b>${esc(file.name)}</b>`, true);
  }
  if (!data || data.app !== "gom-vu-gia-bao-gia" || !Array.isArray(data.products)) return toast("File này không phải bản sao lưu của ứng dụng báo giá Gốm Vũ Gia", "bad");
  restoreData(data, `file tạo lúc <b>${esc(fmtDate(data.exportedAt))}</b>`);
}
/* onlyProducts: file chỉ có bảng giá – “Thay thế” chỉ thay bảng giá, giữ mẫu, báo giá, ảnh */
async function restoreData(data, srcHtml, onlyProducts = false) {
  const nT = (data.records || []).filter(r => r.kind === "template").length, nQ = (data.records || []).filter(r => r.kind === "quote").length;
  const mode = await choiceBox({ title: "Nạp dữ liệu lên máy chủ", html: `<p>Nguồn: ${srcHtml} – <b>${data.products.length}</b> sản phẩm, <b>${nT}</b> mẫu, <b>${nQ}</b> báo giá, <b>${(data.images || []).length}</b> ảnh.</p>
    <ul style="padding-left:18px"><li><b>Thay thế ${onlyProducts ? "bảng giá" : "toàn bộ"}</b>: xóa ${onlyProducts ? "bảng giá" : "dữ liệu đồ thờ"} hiện tại trong sổ rồi nạp dữ liệu này.${onlyProducts ? " Mẫu, báo giá, ảnh giữ nguyên." : " Bản nháp của nhân viên khác giữ nguyên."}</li><li><b>Gộp</b>: giữ dữ liệu hiện tại, thêm/ghi đè các mục trùng mã.</li></ul>`,
    choices: [{ text: "Hủy", value: null }, { text: "Gộp", value: "merge" }, { text: onlyProducts ? "Thay thế bảng giá" : "Thay thế toàn bộ", value: "replace", cls: "danger" }] });
  if (!mode) return;
  busy("Đang nạp dữ liệu…");
  // Ảnh gửi theo từng đợt (máy chủ nhận tối đa 25 MB mỗi lần; bản sao lưu có ảnh thường vài chục MB)
  const groups = [];
  for (const im of data.images || []) {
    const n = (im.data || "").length, g = groups[groups.length - 1];
    if (!g || g.n + n > 12e6) groups.push({ n, list: [im] }); else { g.n += n; g.list.push(im); }
  }
  let sent = 0, based = false;
  try {
    await DB.run(["kv", "products", "records", "images"], "readwrite", t => {
      if (mode === "replace") (onlyProducts ? ["products"] : ["kv", "products", "records", "images"]).forEach(s => t.objectStore(s).clear());
      (data.kv || []).forEach(x => { if (mode === "replace" || x.k !== "draft") t.objectStore("kv").put(x); });
      data.products.forEach(p => t.objectStore("products").put(p));
      (data.records || []).forEach(r => t.objectStore("records").put(r));
    });
    based = true;
    for (const g of groups) {
      busy(`Đang nạp ảnh… ${sent}/${(data.images || []).length}`);
      await DB.run(["images"], "readwrite", t => g.list.forEach(im => t.objectStore("images").put(im)));
      sent += g.list.length;
    }
    await loadAll(); busy(); updateStoreChip();
    toast(`Đã nạp: ${data.products.length} sản phẩm, ${nT} mẫu, ${nQ} báo giá, ${sent} ảnh`);
    VIEWS[S.view]();
    return true;
  } catch (e) {
    busy();
    if (!based) return toast("KHÔNG nạp được: " + errMsg(e) + ". Dữ liệu trên máy chủ giữ nguyên.", "bad");
    toast(`Nạp chưa hết: đã nạp dữ liệu và ${sent}/${(data.images || []).length} ảnh thì lỗi (${errMsg(e)}). Hãy khôi phục lại từ file này.`, "bad", 12000);
    try { await loadAll(); VIEWS[S.view](); } catch { }
  }
}
