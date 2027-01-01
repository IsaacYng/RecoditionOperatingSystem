import { partyKey, partyName } from "./party.js";
import { melas, melaName } from "./mela.js";
import { account, counts } from "./account.js";
import { ask } from "./dialog.js";
import { toast } from "./dialog.js";
import { logActivity } from "./log.js";
import { createCrud } from "./crud.js";
import { emptyState, payMethod, h, btn, money, table, canWrite, skeleton, session } from "./ui.js";
import { db } from "./firebase.js";
import { collection, doc, getDocs, writeBatch, addDoc, updateDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { renderReport, exportPdf, paidBy } from "./statement.js";
import { BUSINESS_NAME } from "./config.js";

const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const PARTY = "Malik Recondition";
let exchanges = [];
// "" = showroom ledger, otherwise a mela id. Every mela gets its ledger automatically.
let scope = "", wanted = null;
const norm = (id) => (melas.some((m) => m.id === id) ? id : "");
// payment receipt as text: the phone's share sheet, or WhatsApp where there is none
function sendReceipt(e) {
  const text = [BUSINESS_NAME, "Payment receipt", ledgerName(), "Date: " + e.date, "Amount: " + money(e.amount), e.note || ""].filter(Boolean).join("\n");
  if (navigator.share) navigator.share({ text }).catch(() => {});
  else window.open("https://wa.me/?text=" + encodeURIComponent(text), "_blank", "noopener");
}
const inScope = (e) => norm((e.exchangeId && exchanges.find((x) => x.id === e.exchangeId)?.melaId) ?? e.melaId) === scope;
const mine = () => exchanges.filter((x) => norm(x.melaId) === scope);
const entries = () => crud.getItems().filter(inScope);
const ledgerName = () => (scope ? "Mela Ledger: " + melaName(scope) : "Showroom Ledger");
const totalOf = (e) => e.total ?? e.valuation ?? 0;

const isPayment = (e) => e.type === "credit";
const mayConfirm = (e) => isPayment(e) && e.confirm !== "confirmed" && ["admin", "recondition"].includes(session.role);
const chequeOpen = (e) => e.cheque === "pending" && canWrite("ledger");
async function mark(e, data, done) {
  try {
    await updateDoc(doc(db, "ledger", e.id), data);
    logActivity(done + " " + money(e.amount), "ledger", e.date);
    toast(done + ".");
    await loadLedger();
  } catch (err) { toast("Could not save: " + (err.code || err.message), "error"); }
}
const confirmPay = async (e) => (await ask({ title: "Confirm payment", text: "You paid " + money(e.amount) + " on " + e.date + "?", ok: "Yes, I paid" })) &&
  mark(e, { confirm: "confirmed", confirmNote: "", confirmedAt: serverTimestamp() }, "Payment confirmed");
async function disputePay(e) {
  const why = await ask({ title: "Dispute payment", text: "What is wrong with " + money(e.amount) + "?", ok: "Send", input: true });
  if (why !== null) mark(e, { confirm: "disputed", confirmNote: why.trim(), confirmedAt: serverTimestamp() }, "Payment disputed");
}
const cheque = (state, title, ok) => async (e) => (await ask({ title, text: money(e.amount) + " \u00b7 " + e.date, ok, danger: state === "bounced" })) && mark(e, { cheque: state }, title.replace("?", ""));
function status(e) {
  if (!isPayment(e)) return "";
  const tag = (cls, text) => h("span", { class: "badge " + cls }, text);
  return h("span", {},
    e.cheque === "pending" ? tag("open", "Cheque waiting") : e.cheque === "bounced" ? tag("rejected", "Cheque bounced") : "",
    e.confirm === "confirmed" ? tag("solved", "Confirmed") : e.confirm === "disputed" ? tag("rejected", "Disputed" + (e.confirmNote ? ": " + e.confirmNote : "")) : tag("open", "Not confirmed"));
}

const crud = createCrud({
  actions: [["Yes, I paid this", confirmPay, mayConfirm], ["Dispute", disputePay, mayConfirm],
    ["Cheque cleared", cheque("cleared", "Cheque cleared?", "Cleared"), chequeOpen], ["Cheque bounced", cheque("bounced", "Cheque bounced?", "Bounced"), chequeOpen],
    ["Send receipt", (e) => sendReceipt(e), (e) => e.type === "credit"]],
  col: "ledger", root: "ledger-root", noun: "entry", sort: "date",
  fields: [
    { name: "date", label: "Date", type: "date", required: true },
    { name: "type", label: "Type", type: "select", options: [["debit", "Recondition has to pay showroom"], ["credit", "Recondition paid showroom"]] },
    { name: "amount", label: "Amount (Rs.)", type: "number", min: 0, step: "any", required: true },
    { name: "method", label: "Paid by", type: "select", options: ["Cash", "Bank", "Cheque", "QR Transfer", "IPS Deposit", "Online", "Others"], showIf: (v) => v.type === "credit" },
    { name: "note", label: "Note", type: "textarea" }
  ],
  searchKeys: ["note", "date"],
  filter: inScope,
  defaults: () => ({ date: today() }),
  validate: (d) => (((d.melaId = scope), (d.confirm = d.type === "credit" ? "pending" : ""), !d.date) ? "Date is required." : !(d.amount > 0) ? "Amount must be more than 0." : null),
  cols: [["Date", (e) => e.date], ["Debit", (e) => e.type === "debit" ? money(e.amount) : ""], ["Credit", (e) => e.type === "credit" ? money(e.amount) : ""], ["From", (e) => (e.type === "credit" ? partyName(e.party) : "")], ["Status", status], ["Note", (e) => e.note]],
  onChange: () => { if (exchanges.length) { drawSettle(); showReport(); } },
  remove: async (e) => {
    const b = writeBatch(db);
    b.delete(doc(db, "ledger", e.id));
    const x = exchanges.find((i) => i.id === e.exchangeId);
    if (x) {
      const paid = Math.max((x.paidAmount || 0) - e.amount, 0);
      b.update(doc(db, "exchange", x.id), { paidAmount: paid, payment: paid <= 0 ? "pending" : paid >= totalOf(x) ? "received" : "partial", updatedAt: serverTimestamp() });
    }
    await b.commit();
    setTimeout(loadSettle);
  },
});

/* ---------- Statement ---------- */
let last = null;
const fromIn = h("input", { type: "date" });
const toIn = h("input", { type: "date" });
const out = h("div", { id: "stmtOut" });
const acts = h("p", { hidden: true }, btn("Export PDF", "btn", () => exportPdf(last, reportMeta())), " ", btn("Export Excel (CSV)", "", downloadCsv));
const fmtBal = (n) => money(Math.abs(n)) + (n > 0 ? " Dr" : n < 0 ? " Cr" : "");
const sign = (e) => (e.type === "credit" ? -e.amount : e.amount);

const reportMeta = () => ledgerName() + " \u00b7 Showroom \u21c4 " + partyName(sParty.value);
function generate() {
  const from = fromIn.value, to = toIn.value;
  const mineOnly = (x) => partyKey(x.party) === sParty.value;
  const virtual = mine().filter(mineOnly).flatMap((x) => {
    const note = [x.brand, x.modelName, x.regNo].filter(Boolean).join(" ") + (x.customerName ? " (" + x.customerName + ")" : ""), date = x.createdAt?.toDate().toLocaleDateString("en-CA") || today();
    const linked = crud.getItems().filter((i) => i.exchangeId === x.id).reduce((s, i) => s + i.amount, 0);
    const rest = (x.paidAmount || 0) - linked;
    return [{ party: PARTY, type: "debit", amount: totalOf(x), date, note: "Exchange baki: " + note },
      ...(rest > 0 ? [{ party: PARTY, type: "credit", amount: rest, date: x.paidDate || date, note: "Paid: " + note }] : [])];
  });
  const all = [...entries().filter(counts).filter(mineOnly), ...virtual]
    .sort((a, b) => a.date.localeCompare(b.date) || (a.createdAt?.seconds || 0) - (b.createdAt?.seconds || 0));
  if (!all.length) { acts.hidden = true; return out.replaceChildren(emptyState("secLedger", "No transactions yet", undefined,
    canWrite("ledger") ? btn("+ Payment received", "empty-go", pay) : "")); }
  let bal = all.filter((e) => from && e.date < from).reduce((s, e) => s + sign(e), 0);
  const opening = bal;
  let dr = 0, cr = 0;
  const lines = all.filter((e) => (!from || e.date >= from) && (!to || e.date <= to)).map((e) => {
    bal += sign(e);
    if (e.type === "credit") cr += e.amount; else dr += e.amount;
    return { e, bal };
  });
  last = { party: PARTY, from, to, opening, lines, dr, cr, closing: bal };
  renderReport(out, last, reportMeta());
  acts.hidden = false;
}

function downloadCsv() {
  if (!last) return;
  const s = last, q = (v) => '"' + String(v ?? "").replace(/"/g, '""') + '"';
  const rows = [["Statement of account"], [BUSINESS_NAME], ["Party", s.party], ["Period", (s.from || "start") + " to " + (s.to || "today")], [],
    ["Date", "Details", "Paid by", "Debit", "Credit", "Balance (Dr +, Cr -)"], [s.from || "", "Opening balance", "", "", "", s.opening],
    ...s.lines.map(({ e, bal }) => [e.date, e.note || "", paidBy(e), e.type === "debit" ? e.amount : "", e.type === "credit" ? e.amount : "", bal]),
    ["", "Totals", "", s.dr, s.cr, s.closing]];
  const blob = new Blob(["\ufeff" + rows.map((r) => r.map(q).join(",")).join("\n")], { type: "text/csv;charset=utf-8" });
  const a = h("a", { href: URL.createObjectURL(blob), download: "statement-" + s.party.replace(/[^a-z0-9]+/gi, "_") + ".csv" });
  document.body.append(a); a.click(); a.remove();
}

/* ---------- Payments received and what is still baki ---------- */
const settleBox = h("div"), payMsg = h("div", { class: "status", hidden: true });
const amt = h("input", { type: "number", min: 1, step: "any", required: true, inputmode: "numeric", placeholder: "e.g. 500000" });
const when = h("input", { type: "date", required: true }), memo = h("input", { maxlength: 100, placeholder: "Optional" });
const paid = payMethod(), method = paid.select;
const fromWho = h("select", {}), sParty = h("select", {});
sParty.addEventListener("change", () => generate());
const partiesNow = () => account(mine(), entries()).parties;
const options = (sel) => { const keep = sel.value; sel.replaceChildren(...[...new Set(["", ...partiesNow().map((p) => p.key)])].map((k) => h("option", { value: k }, partyName(k)))); sel.value = keep; if (sel.selectedIndex < 0) sel.value = ""; };
const after = h("div", { class: "muted" }), saveBtn = h("button", { class: "btn", type: "submit" }, "Save payment");
let baki = 0;
const preview = () => {
  baki = partiesNow().find((p) => p.key === fromWho.value)?.baki || 0;
  const left = baki - (Number(amt.value) || 0);
  after.textContent = "Baki now " + money(baki) + (amt.value ? (left >= 0 ? " \u2192 after this " + money(left) : " \u2192 advance " + money(-left)) : "");
};
amt.addEventListener("input", preview);
fromWho.addEventListener("change", preview);
const chip = (label, value) => btn(label, "", () => { amt.value = value(); preview(); });
const payForm = h("form", { class: "panel modal crud-form pay-form", hidden: true }, h("h3", {}, "Payment received"), h("label", {}, "From whom", fromWho), h("label", {}, "Amount (Rs.)", amt),
  h("div", { class: "files" }, chip("50,000", () => 50000), chip("1 lakh", () => 100000), chip("2 lakh", () => 200000), chip("5 lakh", () => 500000), chip("Full baki", () => baki || "")),
  after, h("label", {}, "Date", when), h("label", {}, "Paid by", method), paid.label, h("label", {}, "Note", memo), payMsg,
  h("p", {}, saveBtn, btn("Cancel", "", () => (payForm.hidden = true))));

function pay() {
  payForm.reset(); paid.sync(); options(fromWho); payForm.hidden = false;
  payMsg.hidden = true; when.value = today(); preview();
}
payForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const n = Number(amt.value);
  if (!(n > 0) || !when.value) return;
  saveBtn.disabled = true;
  try {
    await addDoc(collection(db, "ledger"), { date: when.value, party: partyName(fromWho.value), type: "credit", amount: n, method: method.value, melaId: scope, confirm: "pending", ...(method.value === "Cheque" ? { cheque: "pending" } : {}),
      note: "Payment received (" + paid.text() + ")" + (memo.value.trim() ? " - " + memo.value.trim() : ""), createdAt: serverTimestamp() });
    logActivity("payment " + money(n), "ledger", method.value);
    payForm.hidden = true;
    await loadLedger();
    toast("Payment saved.");
  } catch (err) { payMsg.textContent = "Could not save: " + (err.code || err.message); payMsg.className = "status error"; payMsg.hidden = false; }
  finally { saveBtn.disabled = false; }
});

const card = (label, n) => h("div", { class: "stat" }, h("div", { class: "stat-n" }, money(n)), h("div", { class: "stat-l" }, label));
function drawSettle() {
  const a = account(mine(), entries());
  const waiting = entries().filter((e) => e.cheque === "pending").reduce((n, e) => n + e.amount, 0);
  const unsure = entries().filter((e) => isPayment(e) && e.cheque !== "bounced" && e.confirm !== "confirmed");
  baki = a.baki;
  settleBox.replaceChildren(
    h("div", { class: "report-grid" }, card("Total to pay", a.debit), card("Received", a.received), card("Baki", a.baki), ...(a.advance ? [card("Advance", a.advance)] : []), ...(waiting ? [card("Cheque waiting", waiting)] : [])),
    unsure.length ? h("div", { class: "status loading" }, unsure.length + " payment(s) not confirmed by recondition. Use the \u22ee menu below.") : "",
    a.parties.length > 1 ? table([["Party", (p) => p.name], ["Total", (p) => money(p.debit)], ["Received", (p) => money(p.received)], ["Baki", (p) => money(p.baki)]], a.parties, null, "secLedger", "") : "",
    h("h3", {}, "Bike wise (oldest is settled first)"),
    table([["Bike", (r) => r.x.brand + " " + r.x.modelName], ["Reg no", (r) => r.x.regNo], ["Customer", (r) => r.x.customerName], ["Total", (r) => money(r.total)], ["Paid", (r) => money(r.paid)],
      ["Baki", (r) => r.due ? money(r.due) : h("span", { class: "badge solved" }, "Settled")]], a.rows, null, "secExchange", "No exchange to settle yet."));
}
async function loadSettle() {
  if (!settleBox.childElementCount) settleBox.replaceChildren(skeleton());
  exchanges = (await getDocs(collection(db, "exchange"))).docs.map((d) => ({ id: d.id, ...d.data() }));
  drawSettle();
}

const range = (from, to) => () => { fromIn.value = from; toIn.value = to; generate(); };
const thisMonth = () => range(today().slice(0, 7) + "-01", today())();
fromIn.addEventListener("change", () => generate());
toIn.addEventListener("change", () => generate());
const stmt = h("div", { class: "panel stmt-modal stmt-inline" },
  
  h("label", {}, "Account of", sParty), h("div", { class: "stmt-dates" }, h("label", {}, "From", fromIn), h("label", {}, "To", toIn)), h("div", { class: "lr-actions" }, btn("Generate", "btn lr-go", generate), h("button", { type: "button", class: "lr-toggle", onclick: () => openEntries() }, "Edit / Confirm")),
  out, acts);
const root = document.getElementById("ledger-root");
out.before(acts); // export buttons sit above the table
const showReport = () => {
  options(sParty); generate(); labelEntries();
  sParty.closest("label").hidden = sParty.options.length < 2; // nothing to choose
};
const addEntry = [...root.querySelectorAll(".toolbar button")].find((x) => x.textContent.startsWith("+"));
addEntry.remove(); // rarely used: opened from inside the payment form
const payBtn = btn("+ Payment received", "act add-btn", pay);
// less common actions live under the payment form
const more = (label, cls, fn) => btn(label, cls, () => { payForm.hidden = true; fn(); });
payForm.append(h("p", { class: "cf-xl" }, more("Other entry", "", () => addEntry.click()),
    more("Import from Excel", "cf-in", () => document.dispatchEvent(new CustomEvent("rms-page-import", { detail: "ledger" }))),
    more("Export CSV", "", () => document.dispatchEvent(new CustomEvent("rms-export", { detail: { col: "ledger", rows: entries() } })))));
const bar = h("div", { class: "toolbar ledger-actions" }, payBtn);
// entries (edit, confirm, delete) open in a popup above the report
let popup = null;
function openEntries() {
  if (!popup) {
    const parts = [...root.children].filter((el) => el !== bar && el !== stmt && el !== settleBox && !el.classList.contains("modal"));
    popup = h("div", { class: "ent-back", hidden: true, onclick: (e) => { if (e.target === popup) popup.hidden = true; } },
      h("div", { class: "ent-box", role: "dialog", "aria-label": "Ledger entries" },
        h("div", { class: "ent-head" }, h("h3", {}, "Entries"), h("button", { type: "button", class: "ent-x", "aria-label": "Close", onclick: () => (popup.hidden = true) }, "\u00d7")),
        h("div", { class: "ent-list" }, parts)));
    root.append(popup);
  }
  popup.hidden = false;
}
function labelEntries() {
  const waiting = entries().filter((e) => e.confirm === "pending").length;
  stmt.querySelector(".lr-toggle").textContent = "Edit / Confirm" + (waiting ? " (" + waiting + ")" : "");
}
// the report opens on the last three months
function lastThreeMonths() {
  if (scope) { fromIn.value = toIn.value = ""; return; } // a mela ledger shows everything
  const d = new Date(), day = (x) => x.toLocaleDateString("en-CA");
  toIn.value = day(d);
  d.setMonth(d.getMonth() - 3);
  fromIn.value = day(d);
}
root.prepend(bar, stmt);
root.append(payForm);

const navButton = document.querySelector('#drawer [data-sec="secLedger"]');
navButton.addEventListener("click", () => { scope = wanted ?? ""; wanted = null; }, true);
document.addEventListener("rms-mela-ledger", (e) => { wanted = e.detail; navButton.click(); });
export const loadLedger = async () => {
  navButton.dataset.place = scope;
  navButton.classList.toggle("active", !scope);
  document.getElementById("page-title").textContent = ledgerName();
  payForm.hidden = true;
  if (popup) popup.hidden = true;
  lastThreeMonths();
  payBtn.hidden = !canWrite("ledger");
  try { await loadSettle(); await crud.load(); drawSettle(); showReport(); } catch (err) { settleBox.textContent = "Could not load ledger: " + (err.code || err.message); }
};
export const resetLedger = () => crud.reset();
