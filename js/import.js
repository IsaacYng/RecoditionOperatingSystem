// Bulk import of old records: paste from Excel or choose a file, check, then save
import { addDoc, collection, doc, getDocs, writeBatch, query, where, serverTimestamp, Timestamp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { db } from "./firebase.js";
import { h, btn, setMsg, money, table, progressCard, canWrite, session } from "./ui.js";
import { ask, toast } from "./dialog.js";
import { logActivity } from "./log.js";
import { TYPES, parseTable, checkRows } from "./import-core.js";

const XLSX_READER = "https://cdn.jsdelivr.net/npm/read-excel-file@5.8.6/bundle/read-excel-file.min.js";
const msg = h("div", { class: "status", hidden: true }), preview = h("div"), undoBox = h("div");
const kind = h("select", {}), intoMela = h("select", {}), sheet = h("select", {});
const sheetBox = h("label", { hidden: true }, "Which sheet of the file?", sheet);
let wantedMela = "";
let wantedKind = "";
export const setImportMela = (id) => { wantedMela = id; wantedKind = "exchange"; };
document.addEventListener("rms-import", (e) => {
  if (session.role !== "admin") return toast("Only the admin can import data.", "error");
  wantedMela = e.detail.mela; wantedKind = e.detail.kind;
  openPopup();
});
// Bulk import opens as a popup over the page it was started from
let popup = null;
function openPopup() {
  if (!popup) {
    const shut = h("button", { type: "button", class: "cf-x", "aria-label": "Close", onclick: () => { popup.hidden = true; document.dispatchEvent(new CustomEvent("rms-reload")); } }, "\u00d7");
    popup = h("div", { class: "imp-modal" }, h("div", { class: "imp-box" }, h("div", { class: "cf-head" }, h("h3", {}, "Bulk Import from Excel"), shut), document.getElementById("import-root")));
    document.getElementById("app").append(popup);
  }
  popup.hidden = false;
  loadImport();
}
const file = h("input", { type: "file", accept: ".csv,.tsv,.txt,.xlsx" });
const paste = h("textarea", { rows: 5, placeholder: "Copy the rows in Excel (with the heading row) and paste here" });
const badge = (t, c) => h("b", { class: c, "aria-hidden": "true" }, t);
const drop = h("label", { class: "imp-drop" }, h("span", { class: "imp-icons" }, badge("XLS", "x"), badge("\u2191", "u"), badge("CSV", "c")),
  h("strong", {}, "Drag your Excel / CSV file here"), h("span", { class: "muted" }, "or click to browse"), h("span", { class: "imp-browse" }, "Browse File"), file);
drop.addEventListener("dragover", (e) => e.preventDefault());
drop.addEventListener("drop", (e) => { e.preventDefault(); if (!e.dataTransfer.files.length) return; file.files = e.dataTransfer.files; file.dispatchEvent(new Event("change")); });
let ready = [], readyKind = "";
const all = async (col) => (await getDocs(collection(db, col))).docs.map((d) => d.data());
const clear = () => { ready = []; preview.replaceChildren(); setMsg(msg, ""); };

function template() {
  const f = TYPES[kind.value].fields;
  const example = { date: "2026-01-15", customerName: "Ram Rai", sellerName: "Ram Rai", mobile: "9800000000", brand: "Honda", modelName: "Shine", makeYear: "2020", regNo: "ME 1 PA 1234",
    valuation: "100000", amount: "50000", type: "credit", method: "Cash", blueBookHolder: "Customer", ownership: "no", sold: "no", newModel: "Pulsar 150" };
  const csv = "\ufeff" + [f.map((x) => x.label), f.map((x) => example[x.key] || "")].map((r) => r.map((c) => '"' + c + '"').join(",")).join("\r\n");
  const a = h("a", { href: URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" })), download: "rms-" + kind.value + "-format.csv" });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

async function readInput() {
  const f = file.files[0];
  if (!f) return parseTable(paste.value);
  if (!/\.xlsx$/i.test(f.name)) return parseTable(await f.text());
  await reader();
  return (await window.readXlsxFile(f, sheet.value ? { sheet: sheet.value } : {})).map((r) => r.map((c) => c ?? "")).filter((r) => r.some((c) => String(c).trim()));
}
async function reader() {
  if (!window.readXlsxFile) await new Promise((ok, fail) => {
    const s = h("script", { src: XLSX_READER });
    s.onload = ok; s.onerror = () => { s.remove(); fail(new Error("Could not load the Excel reader. Check the internet, or paste the rows instead.")); };
    document.head.append(s);
  });
}
file.addEventListener("change", async () => {
  clear(); sheet.replaceChildren(); sheetBox.hidden = true;
  const f = file.files[0];
  if (!f || !/\.xlsx$/i.test(f.name)) return;
  try {
    await reader();
    const list = await window.readXlsxFile(f, { getSheets: true });
    sheet.replaceChildren(...list.map((x) => h("option", { value: x.name }, x.name)));
    sheetBox.hidden = list.length < 2;
  } catch (err) { setMsg(msg, "Could not open the file: " + err.message, "error"); }
});

async function check() {
  clear();
  setMsg(msg, "Checking...", "loading");
  try {
    const rows = await readInput();
    if (rows.length < 2) return setMsg(msg, "Add the heading row and at least one data row.", "error");
    if (rows.length > 2001) return setMsg(msg, "Import up to 2000 rows at a time.", "error");
    const existing = kind.value === "ledger" ? { ledger: await all("ledger") } : { exchange: await all("exchange"), own: await all("own") };
    existing.melas = (await getDocs(collection(db, "melas"))).docs.map((d) => ({ id: d.id, ...d.data() }));
    let result = checkRows(kind.value, rows, existing);
    // mela names written in the sheet that the app does not have
    const unknown = [...new Set(result.rows.filter((r) => r.data.mela && !r.data.melaId).map((r) => r.data.mela))];
    const picked = kind.value === "own" ? "" : intoMela.value;
    if (picked && unknown.length) { // the person chose where these rows go
      existing.melas.push(...unknown.map((name) => ({ id: picked, name })));
      result = checkRows(kind.value, rows, existing);
    }
    const fix = !picked && unknown.length ? melaFix(unknown, existing.melas, result.rows) : "";
    if (result.missing.length) return setMsg(msg, "Missing columns: " + result.missing.join(", ") + ". Download the format to see the headings.", "error");
    readyKind = kind.value;
    ready = result.rows.filter((r) => !r.errors.length && !r.duplicate);
    const dup = result.rows.filter((r) => !r.errors.length && r.duplicate).length, bad = result.rows.length - ready.length - dup;
    setMsg(msg, result.skipped ? result.skipped + " row(s) without an old bike (or marked Fake Entry) were left out." : "", "loading");
    const plain = (v) => String(v || "").toLowerCase().replace(/[^a-z0-9\u0900-\u097f]/g, "");
    const match = (a, b) => (plain(a.regNo) && plain(a.regNo) === plain(b.regNo)) || (readyKind === "own" && plain(a.chassisNo) && plain(a.chassisNo) === plain(b.chassisNo));
    const why = (r) => {
      if (readyKind === "ledger") return "Already saved: same entry exists";
      const old = [...existing.exchange, ...existing.own].find((x) => match(r.data, x));
      if (old) return "Already saved: " + [old.regNo, old.customerName || old.sellerName, existing.melas.find((m) => m.id === old.melaId)?.name || (existing.own.includes(old) ? "Own stock" : "Showroom")].filter(Boolean).join(" \u00b7 ");
      const first = result.rows.find((x) => x !== r && !x.duplicate && match(r.data, x.data));
      return first ? "Repeated in the sheet: same as line " + first.line : "Already saved";
    };
    const shown = TYPES[readyKind].fields.filter((f) => result.rows.some((r) => r.data[f.key] !== "" && r.data[f.key] !== 0 && r.data[f.key] !== false));
    const sorted = [...result.rows].sort((a, b) => (b.errors.length || b.duplicate) - (a.errors.length || a.duplicate)); // problems first
    // possible duplicates are not blocked: the person ticks the ones to save anyway
    const clean = [...ready], doubles = result.rows.filter((r) => !r.errors.length && r.duplicate);
    const saveBtn = btn("", "btn pay-btn", save), saveNote = h("p", { class: "imp-note" }, "Nothing is saved yet. Tap the button below to save.");
    const extra = new Set();
    const count = () => {
      ready = [...clean, ...extra];
      saveBtn.textContent = "Save " + ready.length + " record(s)";
      saveBtn.hidden = saveNote.hidden = !ready.length;
    };
    const boxes = doubles.map((r) => {
      const box = h("input", { type: "checkbox" });
      box.addEventListener("change", () => { box.checked ? extra.add(r) : extra.delete(r); count(); });
      const d = r.data;
      return [box, h("label", { class: "dup-row" }, box, h("span", {},
        h("strong", {}, "Line " + r.line + ": " + [d.regNo, d.customerName || d.sellerName, d.modelName, d.valuation || d.amount].filter(Boolean).join(" \u00b7 ")),
        h("small", {}, why(r))))];
    });
    const review = doubles.length ? h("div", { class: "dup-box" },
      h("p", {}, doubles.length + " possible duplicate(s). Tick the ones to save anyway."), boxes.map((b) => b[1]),
      btn("Tick all", "", () => boxes.forEach(([b]) => { if (!b.checked) b.click(); }))) : "";
    count();
    preview.replaceChildren(fix, review,
      h("div", { class: "report-grid" }, ...[["Ready", ready.length], ["Possible duplicates", dup], ["Has mistakes (skipped)", bad]].map(([l, n]) => h("div", { class: "stat" }, h("div", { class: "stat-n" }, n), h("div", { class: "stat-l" }, l)))),
      saveNote, saveBtn,
      table([["Line", (r) => r.line], ["Result", (r) => h("span", { class: "badge " + (r.errors.length ? "rejected" : r.duplicate ? "open" : "solved") }, r.errors.length ? r.errors.join("; ") : r.duplicate ? "Check above" : "Ready")],
        ...shown.map((f) => [f.label, (r) => (f.type === "yesno" ? (r.data[f.key] ? "Yes" : "No") : r.data[f.key])])], sorted.slice(0, 200), null, "secReports", "No rows."));
  } catch (err) { setMsg(msg, "Could not read: " + (err.code || err.message), "error"); }
}

function melaFix(unknown, melas, rows) {
  const choose = h("select", { "aria-label": "Mela for these rows" }, h("option", { value: "" }, "Choose an existing mela"), ...melas.map((m) => h("option", { value: m.id }, m.name)));
  const use = (id, name) => {
    if (![...intoMela.options].some((o) => o.value === id)) intoMela.append(h("option", { value: id }, name));
    intoMela.value = wantedMela = id;
    head.textContent = TYPES[kind.value].label + " \u00b7 " + name;
    check();
  };
  choose.addEventListener("change", () => choose.value && use(choose.value, choose.selectedOptions[0].textContent));
  const create = unknown.length === 1 && canWrite("melas") ? btn("Create new mela \"" + unknown[0] + "\"", "", async (e) => {
    e.target.disabled = true;
    try {
      const day = rows.find((r) => r.data.date)?.data.date || new Date().toLocaleDateString("en-CA");
      const made = await addDoc(collection(db, "melas"), { name: unknown[0], place: "", start: day, end: day, createdAt: serverTimestamp() });
      use(made.id, unknown[0]);
    } catch (err) { setMsg(msg, "Could not create the mela: " + (err.code || err.message), "error"); e.target.disabled = false; }
  }) : "";
  return h("div", { class: "scan-warn", role: "alert" }, h("p", {}, "The sheet says \"" + unknown.join("\", \"") + "\", but there is no mela with that name. Where should these rows go?"), choose, create);
}

function record(data, importId) {
  const { date, mela, ...d } = data;
  if (readyKind !== "own" && intoMela.value) d.melaId = intoMela.value;
  const createdAt = date ? Timestamp.fromDate(new Date(date + "T12:00:00")) : serverTimestamp();
  const base = { ...d, createdAt, importId };
  if (readyKind === "ledger") {
    const credit = d.type === "credit", method = d.method || "Cash";
    if (base.paidText) { base.note = [base.note, "Paid by: " + base.paidText].filter(Boolean).join(" - "); d.note = base.note; delete base.paidText; }
    return { ...base, date, party: "Malik Recondition", method, confirm: credit ? "pending" : "", note: d.note || (credit ? "Payment received (" + method + ")" : "Old baki"),
      ...(credit && method === "Cheque" ? { cheque: "pending" } : {}) };
  }
  if (readyKind === "exchange") return { ...base, total: d.valuation - d.additional, blueBookHolder: d.blueBookHolder || "Customer", ownership: d.ownership ? "yes" : "no", taxDate: d.taxAmount ? date || "" : "" };
  return { ...base, blueBookHolder: "Seller", ownership: "no", soldDate: d.sold ? d.soldDate || date || "" : "" };
}

async function save(e) {
  const button = e.currentTarget;
  if (!(await ask({ title: "Import " + ready.length + " record(s)?", text: "Into " + TYPES[readyKind].label + ". Check the list first.", ok: "Import" }))) return;
  button.disabled = true;
  const col = TYPES[readyKind].col, importId = "imp-" + Date.now();
  let done = 0;
  let card = null;
  try {
    card = progressCard("Saving records", "Please keep the app open");
    await card.set(0, ready.length);
    for (let i = 0; i < ready.length; i += 10) {
      const batch = writeBatch(db), part = ready.slice(i, i + 10);
      part.forEach((r) => batch.set(doc(collection(db, col)), record(r.data, importId)));
      await batch.commit();
      done += part.length;
      await card.set(done, ready.length);
    }
    card.close();
    logActivity("imported " + done + " record(s)", col, importId);
    remember({ col, importId, count: done, mela: intoMela.value });
    clear(); file.value = ""; paste.value = "";
    toast(done + " record(s) imported.");
  } catch (err) {
    card?.close();
    if (done) remember({ col, importId, count: done, mela: intoMela.value });
    setMsg(msg, "Stopped after " + done + " record(s): " + (err.code || err.message), "error");
    button.disabled = false;
  }
}

/* ---- Undo the last import on this device (only admin can delete) ---- */
function remember(last) { try { localStorage.setItem("rms-last-import", JSON.stringify(last)); } catch (e) { /* storage blocked */ } drawUndo(); }
function drawUndo() {
  let last = null;
  try { last = JSON.parse(localStorage.getItem("rms-last-import")); } catch (e) { /* none */ }
  if (last && (last.col !== kind.value || (last.mela && intoMela.value && last.mela !== intoMela.value))) last = null;
  undoBox.replaceChildren(last && canWrite("import-undo") ? btn("Undo last import (" + last.count + " record(s))", "btn danger", async () => {
    if (!(await ask({ title: "Undo last import?", text: last.count + " imported record(s) will be deleted.", ok: "Delete them", danger: true }))) return;
    try {
      const docs = (await getDocs(query(collection(db, last.col), where("importId", "==", last.importId)))).docs;
      for (let i = 0; i < docs.length; i += 400) { const b = writeBatch(db); docs.slice(i, i + 400).forEach((d) => b.delete(d.ref)); await b.commit(); }
      logActivity("undid import of " + docs.length, last.col, last.importId);
      localStorage.removeItem("rms-last-import");
      drawUndo(); toast("Import removed.");
    } catch (err) { setMsg(msg, "Could not undo: " + (err.code || err.message), "error"); }
  }) : "");
}

kind.addEventListener("change", clear);
const head = h("h3", {});
export function loadImport() {
  const root = document.getElementById("import-root");
  const allowed = ["exchange", "own", "ledger"].filter((c) => canWrite(c));
  const locked = !!wantedKind, keep = wantedKind || kind.value;
  if (locked) clear();
  wantedKind = "";
  kind.replaceChildren(...allowed.map((c) => h("option", { value: c }, TYPES[c].label)));
  if (allowed.includes(keep)) kind.value = keep;
  if (!allowed.length) return root.replaceChildren(h("p", { class: "muted" }, "Your role can view only. Import is not available."));
  const go = btn("Check Rows", "imp-go", check);
  const ready = () => {
    drop.querySelector("strong").textContent = file.files[0]?.name || "Drag your Excel / CSV file here";
    go.disabled = !file.files.length && !paste.value.trim();
  };
  file.onchange = paste.oninput = ready;
  const need = () => TYPES[kind.value].fields.filter((f) => f.req).map((f) => f.label).join(", ");
  const hint = h("p", { class: "imp-hint" }), tell = () => (hint.textContent = "Upload an .xlsx or .csv file with a header row. Required: " + need() + ".");
  kind.onchange = tell; tell();
  root.replaceChildren(h("div", { class: "panel" },
    locked ? head : [h("label", {}, "What are you importing?", kind), h("label", {}, "Put into which mela?", intoMela)], hint,
    drop, sheetBox, h("details", {}, h("summary", {}, "Or paste from Excel"), paste),
    h("div", { class: "imp-actions" }, btn("\u2913 Sample Template", "imp-sample", template), go)), msg, preview, undoBox);
  ready();
  drawUndo();
  head.textContent = TYPES[kind.value].label;
  getDocs(collection(db, "melas")).then((snap) => {
    intoMela.replaceChildren(h("option", { value: "" }, "As written in the sheet / none"), ...snap.docs.map((d) => h("option", { value: d.id }, d.data().name)));
    intoMela.value = wantedMela;
    drawUndo();
    const mela = snap.docs.find((d) => d.id === wantedMela)?.data().name;
    head.textContent = TYPES[kind.value].label + (kind.value === "own" ? "" : " \u00b7 " + (mela || "Showroom"));
  }).catch(() => {});
}
intoMela.addEventListener("change", () => { wantedMela = intoMela.value; drawUndo(); });
kind.addEventListener("change", () => drawUndo());
