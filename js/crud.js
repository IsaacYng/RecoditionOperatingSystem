import { logActivity } from "./log.js";
import { trashPhoto } from "./photo.js";
import { ask } from "./dialog.js";
import { collection, addDoc, updateDoc, deleteDoc, doc, onSnapshot, getDocs, query, orderBy, limit, serverTimestamp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { db } from "./firebase.js";
import { h, btn, setMsg, session, canWrite, table, showPhoto, skeleton, canDelete } from "./ui.js";
import { processPhoto, uploadToDrive } from "./drive-upload.js";
import { toast } from "./dialog.js";
import { pendingBook } from "./notify.js";
import { addBlueBook } from "./bluebook.js";
import { makeSteps } from "./steps.js";
import { createScanner, downloadScan, viewScan } from "./scan.js";

/** Generic add / edit / delete / search list used by Exchange and Ledger. */
export function createCrud(cfg) {
  const root = document.getElementById(cfg.root);
  let items = [], editingId = null;
  const inputs = {};
  const msg = h("div", { class: "status", hidden: true });
  const search = h("input", { type: "search", placeholder: "Search..." });
  const count = h("div", { class: "count" });
  const list = h("div");
  const title = h("h3", {});
  const form = h("form", { class: "panel modal crud-form", hidden: true },
    h("div", { class: "cf-head" }, h("span", { class: "cf-plus", "aria-hidden": "true" }, "+"), title, h("button", { type: "button", class: "cf-x", "aria-label": "Close", onclick: () => closeForm() }, "\u00d7")));

  cfg.fields.forEach((f) => {
    let input;
    if (f.type === "select") input = h("select", {}, f.options.map(([v, l]) => h("option", { value: v }, l)));
    else if (f.type === "textarea") input = h("textarea", { maxlength: 300 });
    else input = h("input", { type: f.type || "text", step: f.step, min: f.min, max: f.max, maxlength: f.maxlength, list: f.list, required: f.required });
    inputs[f.name] = input;
    input.dataset.key = f.name;
    if (f.compute) input.readOnly = true;
    if (f.section) form.append(h("h4", {}, f.section));
    f.wrap = h("label", {}, f.label + (f.required ? " *" : ""), input);
    form.append(f.wrap);
  });

  let photoInput = null, preview = null;
  if (cfg.photo) {
    photoInput = h("input", { type: "file", accept: "image/*,.heic,.heif" });
    preview = h("img", { class: "preview", alt: "", hidden: true });
    preview.addEventListener("error", () => (preview.hidden = true)); // HEIC cannot be previewed before converting
    photoInput.addEventListener("change", () => {
      const f = photoInput.files[0];
      if (f) { preview.src = URL.createObjectURL(f); preview.hidden = false; }
    });
    form.append(h("label", {}, cfg.photo.label, photoInput), preview);
  }
  const save = h("button", { class: "btn", type: "submit" }, "Save");
  const scanner = cfg.photo ? createScanner() : null;
  if (scanner) form.append(scanner.el);
  form.append(h("p", { class: "cf-save" }, save));
  if (cfg.extra) form.append(h("p", { class: "cf-xl" }, cfg.extra.map(([label, fn]) => btn(label, "", () => { closeForm(); fn(); }))));
  if (["exchange", "own", "ledger"].includes(cfg.col)) form.append(h("p", { class: "cf-xl" },
    btn("Import from Excel", "cf-in", () => { closeForm(); document.dispatchEvent(new CustomEvent("rms-page-import", { detail: cfg.col })); }),
    btn("Export CSV", "", () => document.dispatchEvent(new CustomEvent("rms-export", { detail: { col: cfg.col, rows: cfg.filter ? items.filter(cfg.filter) : items } })))));

  function sync() {
    const v = Object.fromEntries(cfg.fields.map((f) => [f.name, inputs[f.name].value]));
    cfg.fields.forEach((f) => {
      if (f.compute) inputs[f.name].value = f.compute(v);
      if (f.showIf) f.wrap.hidden = !f.showIf(v);
    });
  }
  form.addEventListener("input", sync);
  form.addEventListener("change", sync);

  queueMicrotask(() => makeSteps(form));
  function closeForm() {
    scanner?.reset();
    editingId = null; form.reset(); form.hidden = true;
    if (preview) preview.hidden = true;
  }
  function openForm(item) {
    closeForm(); form.hidden = false;
    title.textContent = (item ? "Edit " : "Add ") + cfg.noun;
    if (item) {
      editingId = item.id;
      cfg.fields.forEach((f) => (inputs[f.name].value = item[f.name] ?? (f.options && !f.blank ? f.options[0][0] : "")));
      if (cfg.photo && item[cfg.photo.url]) { preview.src = item[cfg.photo.url]; preview.hidden = false; }
      if (cfg.photo && (item.blueBookPdfId || item[cfg.photo.url])) { preview.hidden = true; scanner?.load(item.blueBookPdfId, item[cfg.photo.url]); }
    } else if (cfg.defaults) {
      Object.entries(cfg.defaults()).forEach(([k, v]) => (inputs[k].value = v));
    }
    sync();
    if (!item && cfg.onNew) cfg.onNew(inputs);
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const data = {};
    for (const f of cfg.fields) {
      const v = inputs[f.name].value.trim();
      data[f.name] = f.type === "number" ? Number(v) : v;
    }
    if (data.ownership === "yes") data.followUpDate = ""; // naamsari done: no reminder left
    if (data.blueBookHolder !== "Other" && "blueBookOther" in data) data.blueBookOther = "";
    const bad = cfg.validate && cfg.validate(data);
    if (bad) return setMsg(msg, bad, "error");
    const wait = scanner?.blocked();
    if (wait) return toast(wait, "error");
    save.disabled = true;
    try {
      const clean = (v) => String(v || "").replace(/[^a-z0-9]/gi, "").toUpperCase();
      for (const [key, label, cols] of cfg.unique || []) {
        // on an exchange the chassis is the NEW bike: two old bikes may share it
        if (!clean(data[key]) || (cfg.col === "exchange" && key === "chassisNo")) continue;
        for (const col of cols) {
          const hit = (await getDocs(collection(db, col))).docs.find((d) => d.id !== editingId && !d.data().sold && clean(d.data()[key]) === clean(data[key]))
            || (key === "chassisNo" && (await getDocs(collection(db, col))).docs.find((d) => d.id !== editingId && clean(d.data()[key]) === clean(data[key])));
          if (hit && !(await ask({ title: "Possible duplicate", text: label + " " + data[key] + " is already saved in " + (col === "own" ? "Own Stock" : "Exchange") + " (" + (hit.data().customerName || hit.data().sellerName || "no name") + "). Save it anyway?", ok: "Save anyway" }))) { save.disabled = false; return; }
        }
      }
      const file = photoInput && photoInput.files[0];
      const pdf = scanner && scanner.getPdf();
      const before = editingId && items.find((i) => i.id === editingId);
      const old = []; // files to trash after a successful save
      const drive = (id) => "https://lh3.googleusercontent.com/d/" + id;
      if (before && (pdf || scanner?.removedAll())) {
        if (before.blueBookPdfId) old.push(drive(before.blueBookPdfId));
        if (before[cfg.photo.url]) { old.push(before[cfg.photo.url]); data[cfg.photo.url] = ""; data[cfg.photo.id] = ""; }
        data.blueBookPdfId = "";
      }
      if (pdf) {
        setMsg(msg, "Uploading blue book PDF...", "loading");
        const up = await uploadToDrive(pdf, "Blue book - " + [data.customerName || data.sellerName, data.regNo].filter(Boolean).join(" - "));
        data.blueBookPdfId = up.fileId;
      }
      if (file) {
        const up = await processPhoto(file, (t) => setMsg(msg, t, "loading"),
          [data.customerName || data.sellerName, data.regNo].filter(Boolean).join(" - "));
        data[cfg.photo.url] = up.imageUrl;
        data[cfg.photo.id] = up.fileId;
      } else if (!editingId && cfg.photo) {
        data[cfg.photo.url] = ""; data[cfg.photo.id] = "";
      }
      setMsg(msg, "Saving...", "loading");
      data.updatedAt = serverTimestamp();
      const wasEdit = !!editingId;
      const oldPhoto = wasEdit && file && cfg.photo ? items.find((i) => i.id === editingId)?.[cfg.photo.url] : "";
      if (wasEdit) await updateDoc(doc(db, cfg.col, editingId), data);
      else { data.createdAt = serverTimestamp(); await addDoc(collection(db, cfg.col), data); }
      if (oldPhoto) trashPhoto(oldPhoto);
      old.forEach((u) => trashPhoto(u));
      logActivity(wasEdit ? "edited" : "added", cfg.col, data.regNo || data.note);
      closeForm();
      await load();
      setMsg(msg, wasEdit ? "Updated." : "Added.", "ok");
    } catch (err) {
      setMsg(msg, "Error: " + (err.code || err.message), "error");
      toast("Not saved: " + (err.code || err.message), "error");
    } finally { save.disabled = false; }
  });

  function actions(item) {
    const a = [], url = cfg.photo && item[cfg.photo.url];
    if (cfg.photo) a.push(item.blueBookPdfId || url
      ? [cfg.photo.view || "View blue book", () => (item.blueBookPdfId ? viewScan(item.blueBookPdfId) : showPhoto(url))]
      : pendingBook(cfg.col, item.id) ? ["Blue book: pending approval", () => toast("Waiting for admin or showroom approval.")]
      : ["Add blue book", () => addBlueBook(cfg.col, item)]);
    if (url && item.blueBookPdfId) a.push(["View blue book photo", () => showPhoto(url)]);
    if (item.blueBookPdfId) a.push(["Download blue book PDF", () => downloadScan(item.blueBookPdfId)]);
    (cfg.actions || []).forEach(([l, fn, when]) => { if (!when || when(item)) a.push([l, () => fn(item)]); });
    if (canWrite(cfg.col)) a.push(["Edit", () => openForm(item)]);
    if (canDelete(cfg.col)) a.push(["Delete", () => remove(item), true]);
    return a;
  }
  // select several records and delete them together
  const picked = new Set();
  let selecting = false, shownNow = [];
  const pickBtn = btn("\u2713 Select", "pick-btn", () => { selecting = true; render(); });
  const allBtn = btn("Select all", "", () => {
    const every = shownNow.every((i) => picked.has(i.id));
    shownNow.forEach((i) => (every ? picked.delete(i.id) : picked.add(i.id)));
    render();
  });
  const delBtn = btn("Delete", "pick-del", removePicked);
  const pickCount = h("strong", { role: "status" });
  const stopPick = () => { selecting = false; picked.clear(); render(); };
  const pickBar = h("div", { class: "pick-bar", hidden: true }, h("button", { type: "button", class: "pick-x", "aria-label": "Cancel selection", onclick: stopPick }, "\u00d7"), pickCount, allBtn, delBtn);
  function drawPicks() {
    pickBtn.hidden = selecting || !canDelete(cfg.col) || !shownNow.length;
    pickBar.hidden = !selecting;
    list.classList.toggle("selecting", selecting);
    pickCount.textContent = picked.size + " selected";
    delBtn.disabled = !picked.size;
    allBtn.textContent = shownNow.length && shownNow.every((i) => picked.has(i.id)) ? "Deselect all" : "Select all";
  }
  function addBoxes() {
    list.querySelectorAll("tbody tr").forEach((tr, n) => {
      const item = shownNow[n], box = h("input", { type: "checkbox", "aria-label": "Select record " + (n + 1) });
      box.checked = picked.has(item.id);
      box.addEventListener("change", () => { box.checked ? picked.add(item.id) : picked.delete(item.id); tr.classList.toggle("picked", box.checked); drawPicks(); });
      tr.classList.toggle("picked", box.checked);
      tr.firstElementChild.replaceChildren(box);
      tr.addEventListener("click", (e) => { if (!e.target.closest("button, input, a")) box.click(); });
    });
  }
  async function removePicked() {
    const chosen = shownNow.filter((i) => picked.has(i.id));
    if (!chosen.length || !(await ask({ title: "Delete " + chosen.length + " record(s)?", text: "This cannot be undone. Export first if you may need them.", ok: "Delete " + chosen.length, danger: true }))) return;
    delBtn.disabled = true;
    const gone = new Set();
    let problem = "", done = 0;
    const bar = h("progress", { max: chosen.length, value: 0, "aria-label": "Deleting" });
    const percent = h("b", { class: "del-percent" }, "0%"), note = h("p", {}, "0 of " + chosen.length + " done");
    const bin = h("div", { class: "del-icon", "aria-hidden": "true" });
    bin.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 3h4M6 7l1 14h10l1-14M10 11v6M14 11v6"/></svg>';
    const overlay = h("div", { class: "load-back del-back", role: "status" }, h("div", { class: "load-card del-card" },
      bin, h("strong", {}, "Deleting records"), percent, bar, note, h("small", {}, "Please keep the app open")));
    document.body.append(overlay);
    for (const item of chosen) {
      try {
        await (cfg.remove ? cfg.remove(item) : deleteDoc(doc(db, cfg.col, item.id)));
        gone.add(item.id);
        if (cfg.photo) {
          trashPhoto(item[cfg.photo.url]);
          if (item.blueBookPdfId) trashPhoto("https://lh3.googleusercontent.com/d/" + item.blueBookPdfId);
        }
      } catch (err) { problem = err.code || err.message; }
      bar.value = ++done;
      note.textContent = done + " of " + chosen.length + " done";
      percent.textContent = Math.round(done / chosen.length * 100) + "%";
    }
    overlay.remove();
    if (gone.size) logActivity("deleted", cfg.col, gone.size + " records");
    items = items.filter((i) => !gone.has(i.id));
    gone.forEach((id) => picked.delete(id));
    selecting = picked.size > 0;
    render(); cfg.onChange && cfg.onChange(items);
    toast(problem ? gone.size + " deleted, " + (chosen.length - gone.size) + " failed: " + problem : gone.size + " deleted.", problem ? "error" : undefined);
  }
  document.addEventListener("rms-books", () => cfg.photo && items.length && render());
  // "only these" view opened from the Home page
  const FILTERS = { book: ["No blue book", (i) => !i.blueBookPdfId && !i.blueBookUrl && !i.blueBookImageUrl], owner: ["Ownership not transferred", (i) => i.ownership !== "yes"] };
  let only = null;
  const chip = h("button", { type: "button", class: "only-chip", hidden: true, onclick: () => { only = null; render(); } });
  if (cfg.col === "exchange") {
    document.addEventListener("rms-filter", (e) => { only = e.detail; render(); });
    document.querySelector("#drawer [data-sec=secExchange]")?.addEventListener("click", () => { only = null; }, true);
  }
  function render() {
    chip.hidden = !only;
    if (only) chip.textContent = "All exchange: " + FILTERS[only][0] + "  \u00d7";
    const term = search.value.trim().toLowerCase();
    const base = only ? items.filter(FILTERS[only][1]) : cfg.filter ? items.filter(cfg.filter) : items;
    const shown = base.filter((i) => !term || cfg.searchKeys.some((k) => String(i[k] ?? "").toLowerCase().includes(term)));
    list.replaceChildren(table(cfg.cols, shown, actions, cfg.icon || "sec" + cfg.col[0].toUpperCase() + cfg.col.slice(1), term ? "Nothing matches your search." : "No " + cfg.noun + " records yet."));
    shownNow = shown;
    const visible = new Set(shown.map((i) => i.id));
    picked.forEach((id) => visible.has(id) || picked.delete(id));
    if (selecting) addBoxes();
    drawPicks();
    if (cfg.photo) list.querySelectorAll("tbody tr").forEach((tr, n) => {
      if (shown[n] && pendingBook(cfg.col, shown[n].id)) tr.querySelector("td.td-act")?.prepend(h("span", { class: "badge open bb-pending" }, "Blue book: pending approval"));
    });
    count.textContent = base.length ? "Showing " + shown.length + " of " + base.length : "";
  }
  async function remove(item) {
    if (!(await ask({ title: "Delete this " + cfg.noun + "?", text: "This cannot be undone.", ok: "Delete", danger: true }))) return;
    try {
      await (cfg.remove ? cfg.remove(item) : deleteDoc(doc(db, cfg.col, item.id)));
      if (cfg.photo) trashPhoto(item[cfg.photo.url]);
      logActivity("deleted", cfg.col, item.regNo || item.note);
      items = items.filter((i) => i.id !== item.id);
      render(); cfg.onChange && cfg.onChange(items);
      setMsg(msg, "Deleted.", "ok");
    } catch (err) {
      setMsg(msg, err.code === "permission-denied" ? "Only the admin can delete records." : "Delete failed: " + (err.code || err.message), "error");
    }
  }
  // Shows the saved copy at once, then keeps the list up to date by itself
  let stop = null, ready = null;
  function load() {
    addBtn.hidden = !canWrite(cfg.col);
    if (stop) { render(); return ready; }
    count.textContent = "";
    list.replaceChildren(skeleton());
    ready = new Promise((done) => {
      stop = onSnapshot(query(collection(db, cfg.col), orderBy(cfg.sort || "createdAt", "desc"), limit(500)), { includeMetadataChanges: true }, (snap) => {
        if (snap.metadata?.fromCache && !snap.size && navigator.onLine) return;
        items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        render(); cfg.onChange && cfg.onChange(items); done();
      }, (err) => { stop = null; setMsg(msg, "Could not load: " + (err.code || err.message), "error"); done(); });
    });
    return ready;
  }

  const addBtn = btn("+ Add " + cfg.noun, "btn add-btn", () => openForm(null));
  search.addEventListener("input", render);
  root.append(h("div", { class: "toolbar" }, search, addBtn, pickBtn), pickBar, chip, form, msg, count, list);
  return { load, getItems: () => items, reset() { stop?.(); stop = null; items = []; list.replaceChildren(); closeForm(); } };
}
