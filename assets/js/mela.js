// Mela (exchange fair): where and when, and the account of each one
import { collection, addDoc, updateDoc, deleteDoc, doc, getDocs, onSnapshot, serverTimestamp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { db } from "./firebase.js";
import { h, btn, money, table, setMsg, canWrite, skeleton } from "./ui.js";
import { ask, toast } from "./dialog.js";
import { logActivity } from "./log.js";
import { account, counts } from "./account.js";

export let melas = [];
const today = () => new Date().toLocaleDateString("en-CA");
const NONE = "Showroom (no mela)";
export const melaName = (id) => melas.find((m) => m.id === id)?.name || (id ? "Deleted mela" : "Showroom");
const running = (m) => m.start <= today() && today() <= (m.end || m.start);

// The running mela is listed first, so a new entry picks it up by itself. This array is shared with the forms.
export const melaOptions = [["", NONE]];
function refreshOptions() {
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
  stop = onSnapshot(collection(db, "melas"), (s) => { melas = s.docs.map((d) => ({ id: d.id, ...d.data() })); refreshOptions(); changed?.(); }, () => {});
}
export function stopMelas() { stop?.(); stop = null; melas = []; refreshOptions(); form.hidden = true; view.hidden = true; }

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
  if (!data.name || !data.place || !data.start || !data.end) return setMsg(msg, "Fill every box.", "error");
  if (data.end < data.start) return setMsg(msg, "The last day is before the first day.", "error");
  try {
    if (editing) await updateDoc(doc(db, "melas", editing.id), data);
    else await addDoc(collection(db, "melas"), { ...data, createdAt: serverTimestamp() });
    logActivity(editing ? "edited" : "added", "melas", data.name);
    form.hidden = true; await loadMelaPage(); toast("Mela saved.");
  } catch (err) { setMsg(msg, "Could not save: " + (err.code || err.message), "error"); }
});

/* ---- One mela's account ---- */
const view = h("div", { class: "panel modal stmt-modal", hidden: true });
function show(row) {
  const bikes = row.bikes.map((r) => [r.x.brand + " " + r.x.modelName, r.x.regNo, r.x.customerName || "", r.total, r.paid, r.due]);
  const paper = h("div", { class: "mela-paper" },
    h("div", { class: "letter" }, h("strong", {}, "Samriddhi And Brothers Auto Pvt. Ltd."), h("h2", {}, row.name + " \u00b7 Account"), h("span", {}, row.place + (row.start ? " \u00b7 " + row.start + " to " + row.end : ""))),
    h("div", { class: "sums" }, ...[["Bikes", row.bikes.length], ["Total", money(row.total)], ["Received", money(row.paid)], ["Baki", money(row.due)], ["Tax", money(row.tax)]].map(([l, n]) => h("div", { class: "sum" }, h("small", {}, l), h("strong", {}, n)))),
    table([["Bike", (b) => b[0]], ["Reg no", (b) => b[1]], ["Customer", (b) => b[2]], ["Total", (b) => money(b[3])], ["Paid", (b) => money(b[4])], ["Baki", (b) => (b[5] ? money(b[5]) : "Settled")]], bikes, null, "secExchange", "No bikes in this mela."),
    h("h4", {}, "Payments marked for this mela"),
    table([["Date", (p) => p.date], ["Amount", (p) => money(p.amount)], ["Paid by", (p) => p.method], ["Status", (p) => (counts(p) ? "Received" : "Cheque " + p.cheque)]], row.payments, null, "secLedger", "None. Lump-sum payments are shared out to the oldest baki."));
  const print = () => {
    const area = h("div", { id: "printArea" }, paper.cloneNode(true));
    document.body.append(area); document.body.classList.add("viewer-print");
    addEventListener("afterprint", () => { document.body.classList.remove("viewer-print"); area.remove(); }, { once: true });
    window.print();
  };
  view.replaceChildren(paper, h("p", {}, btn("Print / Save PDF", "btn", print), btn("Close", "", () => (view.hidden = true))));
  view.hidden = false;
}

export async function loadMelaPage() {
  const root = document.getElementById("mela-root");
  if (!root.querySelector("table, .empty")) root.replaceChildren(skeleton());
  try {
    const get = async (col) => (await getDocs(collection(db, col))).docs.map((d) => ({ id: d.id, ...d.data() }));
    const [list, exchanges, ledger] = await Promise.all([get("melas"), get("exchange"), get("ledger")]);
    melas = list; refreshOptions();
    const a = account(exchanges, ledger);
    const known = new Set(list.map((m) => m.id));
    const rows = [...list.sort((x, y) => y.start.localeCompare(x.start)), { id: "", name: NONE, place: "Showroom", start: "", end: "" }].map((m) => {
      const bikes = a.rows.filter((r) => (known.has(r.x.melaId) ? r.x.melaId : "") === m.id);
      const sum = (fn) => bikes.reduce((n, r) => n + (fn(r) || 0), 0);
      return { ...m, bikes, total: sum((r) => r.total), paid: sum((r) => r.paid), due: sum((r) => r.due), tax: sum((r) => r.x.taxAmount),
        payments: m.id ? ledger.filter((l) => l.type === "credit" && l.melaId === m.id) : [] };
    });
    const bar = canWrite("melas") ? h("div", { class: "toolbar" }, btn("+ New mela", "btn", () => open(null))) : "";
    root.replaceChildren(bar, table([["Mela", (m) => m.name], ["Place", (m) => m.place], ["Date", (m) => m.start ? m.start + (m.end !== m.start ? " \u2192 " + m.end : "") : ""], ["Bikes", (m) => m.bikes.length || "0"],
      ["Total", (m) => money(m.total)], ["Received", (m) => money(m.paid)], ["Baki", (m) => (m.due ? money(m.due) : h("span", { class: "badge solved" }, "Clear"))]], rows,
      (m) => [["View account", () => show(m)], ...(m.id && canWrite("melas") ? [["Edit", () => open(m)]] : []),
        ...(m.id && canWrite("import-undo") ? [["Delete", async () => {
          if (m.bikes.length || m.payments.length) return toast("This mela has bikes or payments, so it cannot be deleted.", "error");
          if (!(await ask({ title: "Delete this mela?", text: m.name, ok: "Delete", danger: true }))) return;
          try { await deleteDoc(doc(db, "melas", m.id)); logActivity("deleted", "melas", m.name); await loadMelaPage(); }
          catch (err) { toast("Could not delete: " + (err.code || err.message), "error"); }
        }, true]] : [])], "secMela", "No mela yet."));
  } catch (err) { root.replaceChildren(h("div", { class: "status error" }, "Could not load: " + (err.code || err.message))); }
}
document.getElementById("secMela").append(form, view);
