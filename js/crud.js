import { logActivity } from "./log.js";
import { trashPhoto } from "./photo.js";
import { ask } from "./dialog.js";
import { collection, addDoc, updateDoc, deleteDoc, doc, onSnapshot, getDocs, query, orderBy, limit, serverTimestamp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { db } from "./firebase.js";
import { h, btn, setMsg, session, canWrite, table, showPhoto, skeleton } from "./ui.js";
import { processPhoto, uploadToDrive } from "./drive-upload.js";
import { toast } from "./dialog.js";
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
        if (!clean(data[key])) continue;
        for (const col of cols) {
          const hit = (await getDocs(collection(db, col))).docs.find((d) => d.id !== editingId && !d.data().sold && clean(d.data()[key]) === clean(data[key]))
            || (key === "chassisNo" && (await getDocs(collection(db, col))).docs.find((d) => d.id !== editingId && clean(d.data()[key]) === clean(data[key])));
          if (hit) return setMsg(msg, "Duplicate: " + label + " " + data[key] + " is already saved in " + (col === "own" ? "Own Stock" : "Exchange") + ".", "error");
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
    if (cfg.photo) a.push([cfg.photo.view || "View blue book", () => item.blueBookPdfId ? viewScan(item.blueBookPdfId)
      : url ? showPhoto(url) : toast("No blue book saved yet. Use Edit, then Scan blue book.", "error")]);
    if (url && item.blueBookPdfId) a.push(["View blue book photo", () => showPhoto(url)]);
    if (item.blueBookPdfId) a.push(["Download blue book PDF", () => downloadScan(item.blueBookPdfId)]);
    if (item.mobile) a.push(["Call", () => (location.href = "tel:" + String(item.mobile).replace(/[^0-9+]/g, ""))]);
    (cfg.actions || []).forEach(([l, fn, when]) => { if (!when || when(item)) a.push([l, () => fn(item)]); });
    if (canWrite(cfg.col)) a.push(["Edit", () => openForm(item)]);
    if (session.role === "admin") a.push(["Delete", () => remove(item), true]);
    return a;
  }
  function render() {
    const term = search.value.trim().toLowerCase();
    const base = cfg.filter ? items.filter(cfg.filter) : items;
    const shown = base.filter((i) => !term || cfg.searchKeys.some((k) => String(i[k] ?? "").toLowerCase().includes(term)));
    list.replaceChildren(table(cfg.cols, shown, actions, cfg.icon || "sec" + cfg.col[0].toUpperCase() + cfg.col.slice(1), term ? "Nothing matches your search." : "No " + cfg.noun + " records yet."));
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
  root.append(h("div", { class: "toolbar" }, search, addBtn), form, msg, count, list);
  return { load, getItems: () => items, reset() { stop?.(); stop = null; items = []; list.replaceChildren(); closeForm(); } };
}
