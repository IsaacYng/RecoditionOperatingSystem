import { partyKey, partyName } from "./party.js";
// Mela (exchange fair): where and when, and the account of each one
import { collection, addDoc, updateDoc, deleteDoc, doc, getDocs, onSnapshot, serverTimestamp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { db } from "./firebase.js";
import { payMethod, h, btn, money, table, setMsg, canWrite, skeleton, icon, canDelete, emptyState, session } from "./ui.js";
import { ask, toast } from "./dialog.js";
import { logActivity } from "./log.js";
import { account, counts } from "./account.js";

// a mela called "Showroom Exchange" is a mistake: move its records back to the showroom
const isShowroomName = (name) => /^\s*showroom(\s+exchange)?\s*$/i.test(name || "");
let showroomAsked = false;
async function fixShowroomMela() {
  const wrong = melas.find((m) => isShowroomName(m.name));
  if (!wrong || showroomAsked || session.role !== "admin") return;
  showroomAsked = true;
  if (!(await ask({ title: "Move to Showroom?", text: "A mela named \"" + wrong.name + "\" was created. Move its records to Showroom Exchange and remove this mela?", ok: "Move and remove" }))) return;
  try {
    let moved = 0;
    for (const col of ["exchange", "ledger"])
      for (const d of (await getDocs(collection(db, col))).docs)
        if (d.data().melaId === wrong.id) { await updateDoc(doc(db, col, d.id), { melaId: "" }); moved++; }
    await deleteDoc(doc(db, "melas", wrong.id));
    logActivity("moved to showroom", "melas", moved + " records");
    toast(moved + " record(s) moved to Showroom.");
  } catch (e) { showroomAsked = false; toast("Could not move: " + (e.code || e.message), "error"); }
}

export let melas = [];
const today = () => new Date().toLocaleDateString("en-CA");
const NONE = "Showroom Exchange";
export const melaName = (id) => melas.find((m) => m.id === id)?.name || (id ? "Deleted mela" : "Showroom");
const running = (m) => m.start <= today() && today() <= (m.end || m.start);

// The running mela is listed first, so a new entry picks it up by itself. This array is shared with the forms.
export const melaOptions = [["", NONE]];
function refreshOptions() {
  queueMicrotask(drawNav);
  const sorted = [...melas].sort((a, b) => running(b) - running(a) || b.start.localeCompare(a.start));
  const list = sorted.map((m) => [m.id, m.name + " (" + m.start + ")"]);
  const at = sorted.length && running(sorted[0]) ? 1 : 0;
  list.splice(at, 0, ["", NONE]);
  melaOptions.splice(0, melaOptions.length, ...list);
  document.querySelectorAll('#exchange-root select[data-key="melaId"]').forEach((s) => {
    const open = s.closest(".modal") && !s.closest(".modal").hidden, keep = s.value;
    s.replaceChildren(...melaOptions.map(([v, l]) => h("option", { value: v }, l)));
    if (open) s.value = keep;
  });
}
let stop = null;
export function watchMelas(changed) {
  stopMelas();
  stop = onSnapshot(collection(db, "melas"), (s) => { melas = s.docs.map((d) => ({ id: d.id, ...d.data() })); refreshOptions(); changed?.(); fixShowroomMela(); }, () => {});
}
export function stopMelas() { stop?.(); stop = null; melas = []; refreshOptions(); form.hidden = true; view.hidden = true; payForm.hidden = true; }

/* ---- Add / edit ---- */
let editing = null;
const name = h("input", { required: true, maxlength: 60, placeholder: "e.g. Tharpu Mela" }), place = h("input", { required: true, maxlength: 60 });
const start = h("input", { type: "date", required: true }), end = h("input", { type: "date", required: true });
const title = h("h3", {}), msg = h("div", { class: "status", hidden: true });
const form = h("form", { class: "panel modal", hidden: true }, title, h("label", {}, "Mela name", name), h("label", {}, "Place", place), h("label", {}, "From", start), h("label", {}, "To", end), msg,
  h("p", {}, h("button", { class: "btn", type: "submit" }, "Save"), btn("Cancel", "", () => (form.hidden = true))));
function open(m) {
  editing = m; form.reset(); setMsg(msg, ""); form.hidden = false; title.textContent = m ? "Edit mela" : "New mela";
  name.value = m?.name || ""; place.value = m?.place || ""; start.value = m?.start || today(); end.value = m?.end || today();
}
form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const data = { name: name.value.trim(), place: place.value.trim(), start: start.value, end: end.value };
  if (isShowroomName(data.name)) return toast("Showroom Exchange already exists. Use another mela name.", "error");
  const same = (t) => t.trim().replace(/\s+/g, " ").toLowerCase();
  if (melas.some((m) => m.id !== editing?.id && same(m.name || "") === same(data.name))) return toast("A mela with this name already exists. Change the name.", "error");
  if (!data.name || !data.place || !data.start || !data.end) return setMsg(msg, "Fill every box.", "error");
  if (data.end < data.start) return setMsg(msg, "The last day is before the first day.", "error");
  try {
    if (editing) await updateDoc(doc(db, "melas", editing.id), data);
    else await addDoc(collection(db, "melas"), { ...data, createdAt: serverTimestamp() });
    logActivity(editing ? "edited" : "added", "melas", data.name);
    form.hidden = true; await loadMelaPage(); toast("Mela saved.");
  } catch (err) { setMsg(msg, "Could not save: " + (err.code || err.message), "error"); }
});

/* ---- Payment inside a mela ---- */
let payTo = null;
const amount = h("input", { type: "number", min: 1, step: "any", required: true }), when = h("input", { type: "date", required: true });
const paid = payMethod(), method = paid.select;
const payTitle = h("h3", {}), payHint = h("div", { class: "muted" }), payErr = h("div", { class: "status", hidden: true });
const payBtn = h("button", { class: "btn", type: "submit" }, "Save payment");
const payForm = h("form", { class: "panel modal", hidden: true }, payTitle, payHint, h("label", {}, "Amount (Rs.)", amount), h("label", {}, "Date", when), h("label", {}, "Paid by", method), paid.label, payErr,
  h("p", {}, payBtn, btn("Cancel", "", () => (payForm.hidden = true))));
function payFor(row, key, due) {
  payTo = { row, key }; payForm.reset(); setMsg(payErr, "");
  payTitle.textContent = "Payment from " + partyName(key); payHint.textContent = row.name + " \u00b7 baki " + money(due); when.value = today(); paid.sync(); payForm.hidden = false;
}
payForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const n = Number(amount.value);
  if (!(n > 0) || !when.value) return;
  payBtn.disabled = true;
  try {
    await addDoc(collection(db, "ledger"), { date: when.value, party: partyName(payTo.key), melaId: payTo.row.id, type: "credit", amount: n, method: method.value, confirm: "pending",
      ...(method.value === "Cheque" ? { cheque: "pending" } : {}), note: "Payment received (" + paid.text() + ") - " + payTo.row.name, createdAt: serverTimestamp() });
    logActivity("payment " + money(n), "ledger", partyName(payTo.key));
    payForm.hidden = true; await loadMelaPage(); toast("Payment saved.");
  } catch (err) { setMsg(payErr, "Could not save: " + (err.code || err.message), "error"); }
  finally { payBtn.disabled = false; }
});

/* ---- One mela's account ---- */
const view = h("div", { class: "mela-page", hidden: true });
function show(row) {
  const stats = (list) => h("div", { class: "sums" }, ...list.map(([l, n]) => h("div", { class: "sum" }, h("small", {}, l), h("strong", {}, n))));
  const keys = [...new Set([...row.bikes.map((r) => partyKey(r.x.party)), ...row.payments.map((p) => partyKey(p.party))])];
  const sections = keys.map((key, n) => {
    const bikes = row.bikes.filter((r) => partyKey(r.x.party) === key), pays = row.payments.filter((p) => partyKey(p.party) === key);
    const sum = (fn) => bikes.reduce((n, r) => n + (fn(r) || 0), 0), due = sum((r) => r.due);
    return h("details", { class: "party", ...(n === 0 ? { open: "" } : {}) }, h("summary", {}, partyName(key) + " \u00b7 " + bikes.length + " bike(s) \u00b7 Baki " + money(due)),
      stats([["Total", money(sum((r) => r.total))], ["Settled", money(sum((r) => r.paid))], ["Baki", money(due)], ["Tax", money(sum((r) => r.x.taxAmount))]]),
      canWrite("ledger") && row.id ? h("p", { class: "noprint" }, btn("\uff0b Payment from " + partyName(key), "btn", () => payFor(row, key, due))) : "",
      table([["Bike", (r) => (r.x.brand + " " + r.x.modelName).trim()], ["Reg no", (r) => r.x.regNo], ["Customer", (r) => r.x.customerName], ["Total", (r) => money(r.total)], ["Paid", (r) => money(r.paid)], ["Baki", (r) => (r.due ? money(r.due) : "Settled")]], bikes, null, "secExchange", "No bikes."),
      pays.length ? table([["Date", (p) => p.date], ["Amount", (p) => money(p.amount)], ["Paid by", (p) => p.method], ["Status", (p) => (counts(p) ? "Received" : "Cheque " + p.cheque)]], pays, null, "secLedger", "") : "");
  });
  const paper = h("div", { class: "mela-paper" },
    h("div", { class: "letter" }, h("strong", {}, "Samriddhi And Brothers Auto Pvt. Ltd."), h("h2", {}, row.name + " \u00b7 Account"), h("span", {}, row.place + (row.start ? " \u00b7 " + row.start + " to " + row.end : ""))),
    stats([["Bikes", row.bikes.length], ["Total", money(row.total)], ["Settled", money(row.paid)], ["Baki", money(row.due)]]),
    sections.length ? sections : emptyState("secMela", "No data in this mela", "Upload the mela sheet or add exchanges."));
  const upload = session.role === "admin" && row.id ? btn("Upload mela sheet", "btn", () => { view.hidden = true; document.dispatchEvent(new CustomEvent("rms-import", { detail: { kind: "exchange", mela: row.id } })); }) : "";
  const print = () => {
    const area = h("div", { id: "printArea" }, paper.cloneNode(true));
    area.querySelectorAll("details").forEach((d) => (d.open = true));
    document.body.append(area); document.body.classList.add("viewer-print");
    addEventListener("afterprint", () => { document.body.classList.remove("viewer-print"); area.remove(); }, { once: true });
    window.print();
  };
  view.replaceChildren(h("p", { class: "files" }, btn("\u2190 All mela", "", () => openMela(null)), btn("Bikes: add / edit", "btn", () => document.dispatchEvent(new CustomEvent("rms-mela-bikes", { detail: row.id })))), paper, h("p", { class: "files" }, upload, btn("Print / Save PDF", "btn", print)));
  view.hidden = false;
}

/* ---- Mela group in the menu: opens and closes, one entry per mela ---- */
let current = null; // null = the list of all mela
const toggle = document.getElementById("mela-toggle"), sub = document.getElementById("mela-sub"), go = document.getElementById("mela-go");
const ledgerToggle = document.getElementById("ledger-toggle"), ledgerSub = document.getElementById("ledger-sub");
const shown = (sec) => !document.getElementById(sec).hidden;
const item = (label, on, fn) => h("button", { type: "button", class: on ? "on" : "", onclick: fn }, label);
// one entry per mela; more than five: the names scroll
function names(sec, event) {
  const at = document.querySelector('#drawer [data-sec="' + sec + '"]').dataset.place;
  return h("div", { class: "mela-names" }, ...[...melas].sort((a, b) => b.start.localeCompare(a.start)).map((m) =>
    item(m.name, shown(sec) && at === m.id, () => document.dispatchEvent(new CustomEvent(event, { detail: m.id })))));
}
function drawNav() {
  sub.replaceChildren(item("All mela", shown("secMela") && current === null, () => openMela(null)), names("secExchange", "rms-mela-bikes"),
    ...(canWrite("melas") ? [item("\uff0b New mela", false, () => { openMela(null); open(null); })] : []));
  ledgerSub.replaceChildren(names("secLedger", "rms-mela-ledger"));
}
function openMela(id) {
  current = id;
  go.click(); // the app switches page and calls loadMelaPage
  drawNav();
}
// drop the highlight in the mela list when another page is opened
document.querySelector("#drawer nav").addEventListener("click", () => drawNav());
toggle.prepend(icon("secMela"));
ledgerToggle.prepend(icon("secLedger"));
ledgerToggle.addEventListener("click", () => {
  ledgerSub.hidden = !ledgerSub.hidden;
  ledgerToggle.setAttribute("aria-expanded", !ledgerSub.hidden);
  drawNav();
});
toggle.addEventListener("click", () => {
  sub.hidden = !sub.hidden;
  toggle.setAttribute("aria-expanded", !sub.hidden);
  drawNav();
});

export async function loadMelaPage() {
  const root = document.getElementById("mela-root");
  if (!root.querySelector("table, .empty")) root.replaceChildren(skeleton());
  try {
    const get = async (col) => (await getDocs(collection(db, col))).docs.map((d) => ({ id: d.id, ...d.data() }));
    const [list, exchanges, ledger] = await Promise.all([get("melas"), get("exchange"), get("ledger")]);
    melas = list; refreshOptions();
    const a = account(exchanges, ledger);
    const known = new Set(list.map((m) => m.id));
    const rows = list.sort((x, y) => y.start.localeCompare(x.start)).map((m) => {
      const bikes = a.rows.filter((r) => (known.has(r.x.melaId) ? r.x.melaId : "") === m.id);
      const sum = (fn) => bikes.reduce((n, r) => n + (fn(r) || 0), 0);
      return { ...m, bikes, total: sum((r) => r.total), paid: sum((r) => r.paid), due: sum((r) => r.due), tax: sum((r) => r.x.taxAmount),
        payments: m.id ? ledger.filter((l) => l.type === "credit" && l.melaId === m.id) : [] };
    });
    root.hidden = false; view.hidden = true;
    const chosen = current === null ? null : rows.find((r) => r.id === current);
    if (chosen) { show(chosen); root.hidden = true; return; }
    const bar = canWrite("melas") ? h("div", { class: "toolbar" }, btn("+ New mela", "btn", () => open(null))) : "";
    root.replaceChildren(bar, table([["Mela", (m) => m.name], ["Place", (m) => m.place], ["Date", (m) => m.start ? m.start + (m.end !== m.start ? " \u2192 " + m.end : "") : ""], ["Bikes", (m) => m.bikes.length || "0"],
      ["Total", (m) => money(m.total)], ["Received", (m) => money(m.paid)], ["Baki", (m) => (m.due ? money(m.due) : h("span", { class: "badge solved" }, "Clear"))]], rows,
      (m) => [["View account", () => openMela(m.id)], ...(m.id && canWrite("melas") ? [["Edit", () => open(m)]] : []),
        ...(m.id && canDelete("melas") ? [["Delete", async () => {
          if (m.bikes.length || m.payments.length) return toast("This mela has bikes or payments, so it cannot be deleted.", "error");
          if (!(await ask({ title: "Delete this mela?", text: m.name, ok: "Delete", danger: true }))) return;
          try { await deleteDoc(doc(db, "melas", m.id)); logActivity("deleted", "melas", m.name); await loadMelaPage(); }
          catch (err) { toast("Could not delete: " + (err.code || err.message), "error"); }
        }, true]] : [])], "secMela", "No mela yet."));
  } catch (err) { root.replaceChildren(h("div", { class: "status error" }, "Could not load: " + (err.code || err.message))); }
}
document.getElementById("secMela").append(form, view, payForm);
