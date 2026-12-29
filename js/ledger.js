import { partyKey, partyName } from "./party.js";
import { melas, melaName } from "./mela.js";
import { account, counts } from "./account.js";
import { ask } from "./dialog.js";
import { toast } from "./dialog.js";
import { logActivity } from "./log.js";
import { createCrud } from "./crud.js";
import { payMethod, h, btn, money, table, canWrite, skeleton, session } from "./ui.js";
import { db } from "./firebase.js";
import { collection, doc, getDocs, writeBatch, addDoc, updateDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { BUSINESS_NAME } from "./config.js";

const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const PARTY = "Malik Recondition";
let exchanges = [];
// "" = showroom ledger, otherwise a mela id. Every mela gets its ledger automatically.
let scope = "", wanted = null;
const norm = (id) => (melas.some((m) => m.id === id) ? id : "");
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
    ["Cheque cleared", cheque("cleared", "Cheque cleared?", "Cleared"), chequeOpen], ["Cheque bounced", cheque("bounced", "Cheque bounced?", "Bounced"), chequeOpen]],
  col: "ledger", root: "ledger-root", noun: "entry", sort: "date",
  fields: [
    { name: "date", label: "Date", type: "date", required: true },
    { name: "type", label: "Type", type: "select", options: [["debit", "Recondition has to pay showroom"], ["credit", "Recondition paid showroom"]] },
    { name: "amount", label: "Amount (Rs.)", type: "number", min: 0, step: "any", required: true },
    { name: "note", label: "Note", type: "textarea" }
  ],
  searchKeys: ["note", "date"],
  filter: inScope,
  defaults: () => ({ date: today() }),
  validate: (d) => (((d.melaId = scope), (d.confirm = d.type === "credit" ? "pending" : ""), !d.date) ? "Date is required." : !(d.amount > 0) ? "Amount must be more than 0." : null),
  cols: [["Date", (e) => e.date], ["Debit", (e) => e.type === "debit" ? money(e.amount) : ""], ["Credit", (e) => e.type === "credit" ? money(e.amount) : ""], ["From", (e) => (e.type === "credit" ? partyName(e.party) : "")], ["Status", status], ["Note", (e) => e.note]],
  onChange: () => exchanges.length && drawSettle(),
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
const acts = h("p", { hidden: true }, btn("Print / Save PDF", "btn", () => window.print()), " ", btn("Download CSV", "", downloadCsv));
const fmtBal = (n) => money(Math.abs(n)) + (n > 0 ? " Dr" : n < 0 ? " Cr" : "");
const sign = (e) => (e.type === "credit" ? -e.amount : e.amount);

function generate() {
  const from = fromIn.value, to = toIn.value;
  const mineOnly = (x) => partyKey(x.party) === sParty.value;
  const virtual = mine().filter(mineOnly).flatMap((x) => {
    const note = x.brand + " " + x.modelName + " " + x.regNo + (x.customerName ? " (" + x.customerName + ")" : ""), date = x.createdAt?.toDate().toLocaleDateString("en-CA") || today();
    const linked = crud.getItems().filter((i) => i.exchangeId === x.id).reduce((s, i) => s + i.amount, 0);
    const rest = (x.paidAmount || 0) - linked;
    return [{ party: PARTY, type: "debit", amount: totalOf(x), date, note: "Exchange baki: " + note },
      ...(rest > 0 ? [{ party: PARTY, type: "credit", amount: rest, date: x.paidDate || date, note: "Paid: " + note }] : [])];
  });
  const all = [...entries().filter(counts).filter(mineOnly), ...virtual]
    .sort((a, b) => a.date.localeCompare(b.date) || (a.createdAt?.seconds || 0) - (b.createdAt?.seconds || 0));
  if (!all.length) { acts.hidden = true; return out.replaceChildren(h("div", { class: "status error" }, "No entries yet.")); }
  let bal = all.filter((e) => from && e.date < from).reduce((s, e) => s + sign(e), 0);
  const opening = bal;
  let dr = 0, cr = 0;
  const lines = all.filter((e) => (!from || e.date >= from) && (!to || e.date <= to)).map((e) => {
    bal += sign(e);
    if (e.type === "credit") cr += e.amount; else dr += e.amount;
    return { e, bal };
  });
  last = { party: PARTY, from, to, opening, lines, dr, cr, closing: bal };
  const s = last, td = (t, c) => h("td", { class: c || "" }, t), th = (t, c) => h("th", { class: c || "" }, t);
  const rows = [h("tr", { class: "open" }, td(s.from || "", "d"), td("Opening balance", "t"), td("", "num"), td("", "num"), td(fmtBal(s.opening), "num bal"))];
  s.lines.forEach(({ e, bal: b }) => rows.push(h("tr", {}, td(e.date, "d"), td(e.note || "", "t"), td(e.type === "debit" ? money(e.amount) : "", "num dr"), td(e.type === "credit" ? money(e.amount) : "", "num cr"), td(fmtBal(b), "num bal"))));
    const meaning = s.closing > 0 ? " (recondition has to pay showroom)" : s.closing < 0 ? " (showroom has to pay recondition)" : " (settled)";
  const sum = (label, value, cls) => h("div", { class: "sum " + cls }, h("small", {}, label), h("strong", {}, value));
  out.replaceChildren(
    h("div", { class: "letter" }, h("strong", {}, "Samriddhi And Brothers Auto Pvt. Ltd."), h("span", {}, BUSINESS_NAME),
      h("h2", {}, "Statement of account \u00b7 " + ledgerName()), h("span", {}, "Showroom \u21c4 " + partyName(sParty.value)),
      h("small", {}, "Period: " + (s.from || "start") + " to " + (s.to || "today") + " \u00b7 Generated " + today())),
    h("div", { class: "sums" }, sum("Opening", fmtBal(s.opening), ""), sum("Debit (to pay)", money(s.dr), "dr"), sum("Credit (paid)", money(s.cr), "cr"), sum("Closing", fmtBal(s.closing), "close")),
    h("table", { class: "stmt" },
      h("thead", {}, h("tr", {}, th("Date"), th("Details"), th("Debit", "num"), th("Credit", "num"), th("Balance", "num"))),
      h("tbody", {}, rows)),
    h("div", { class: "closing" }, h("small", {}, "Closing balance" + meaning), h("strong", {}, fmtBal(s.closing)))
  );
  acts.hidden = false;
}

function downloadCsv() {
  if (!last) return;
  const s = last, q = (v) => '"' + String(v ?? "").replace(/"/g, '""') + '"';
  const rows = [["Statement of account"], [BUSINESS_NAME], ["Party", s.party], ["Period", (s.from || "start") + " to " + (s.to || "today")], [],
    ["Date", "Details", "Debit", "Credit", "Balance (Dr +, Cr -)"], [s.from || "", "Opening balance", "", "", s.opening],
    ...s.lines.map(({ e, bal }) => [e.date, e.note || "", e.type === "debit" ? e.amount : "", e.type === "credit" ? e.amount : "", bal]),
    ["", "Totals", s.dr, s.cr, s.closing]];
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
const stmt = h("div", { class: "panel modal stmt-modal", hidden: true },
  h("div", { class: "stmt-head" }, h("h3", {}, "Statement"), btn("\u2715", "shut", () => (stmt.hidden = true))),
  h("div", { class: "files" }, btn("All time", "", range("", "")), btn("This month", "", thisMonth)),
  h("label", {}, "Account of", sParty), h("div", { class: "stmt-dates" }, h("label", {}, "From", fromIn), h("label", {}, "To", toIn)),
  out, acts);
const root = document.getElementById("ledger-root");
const openStmt = () => { options(sParty); stmt.hidden = false; generate(); };
const addEntry = [...root.querySelectorAll(".toolbar button")].find((x) => x.textContent.startsWith("+"));
addEntry.remove(); // rarely used: opened from inside the payment form
const payBtn = btn("+ Payment received", "act add-btn", pay);
// less common actions live under the payment form
const more = (label, cls, fn) => btn(label, cls, () => { payForm.hidden = true; fn(); });
payForm.append(h("p", { class: "cf-xl" }, more("Other entry", "", () => addEntry.click()),
    more("Import from Excel", "cf-in", () => document.dispatchEvent(new CustomEvent("rms-page-import", { detail: "ledger" }))),
    more("Export CSV", "", () => document.dispatchEvent(new CustomEvent("rms-export", { detail: { col: "ledger", rows: entries() } })))));
const bar = h("div", { class: "toolbar ledger-actions" }, btn("Statement", "act act-main", openStmt), payBtn);
root.prepend(bar, settleBox, h("h3", {}, "Entries"));
root.append(stmt, payForm);

const navButton = document.querySelector('#drawer [data-sec="secLedger"]');
navButton.addEventListener("click", () => { scope = wanted ?? ""; wanted = null; }, true);
document.addEventListener("rms-mela-ledger", (e) => { wanted = e.detail; navButton.click(); });
export const loadLedger = async () => {
  navButton.dataset.place = scope;
  navButton.classList.toggle("active", !scope);
  document.getElementById("page-title").textContent = ledgerName();
  stmt.hidden = payForm.hidden = true;
  payBtn.hidden = !canWrite("ledger");
  try { await loadSettle(); await crud.load(); drawSettle(); } catch (err) { settleBox.textContent = "Could not load ledger: " + (err.code || err.message); }
};
export const resetLedger = () => crud.reset();
