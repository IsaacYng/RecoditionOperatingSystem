import { createCrud } from "./crud.js";
import { h, btn, money, table, canWrite } from "./ui.js";
import { db } from "./firebase.js";
import { collection, doc, getDocs, writeBatch, increment, serverTimestamp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { BUSINESS_NAME } from "./config.js";

const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const PARTY = "Malik Recondition";
let exchanges = [];
const totalOf = (e) => e.total ?? e.valuation ?? 0;
const partyList = h("datalist", { id: "party-list" });

const crud = createCrud({
  col: "ledger", root: "ledger-root", noun: "entry", sort: "date",
  fields: [
    { name: "date", label: "Date", type: "date", required: true },
    { name: "party", label: "Party name", maxlength: 80, required: true, list: "party-list" },
    { name: "type", label: "Type", type: "select", options: [["debit", "Debit (party owes us)"], ["credit", "Credit (party paid us)"]] },
    { name: "amount", label: "Amount (Rs.)", type: "number", min: 0, step: "any", required: true },
    { name: "note", label: "Note", type: "textarea" }
  ],
  searchKeys: ["party", "note", "date"],
  defaults: () => ({ date: today() }),
  validate: (d) => (!d.date ? "Date is required." : !d.party ? "Party name is required." : !(d.amount > 0) ? "Amount must be more than 0." : null),
  cols: [["Date", (e) => e.date], ["Party", (e) => e.party], ["Debit", (e) => e.type === "debit" ? money(e.amount) : ""], ["Credit", (e) => e.type === "credit" ? money(e.amount) : ""], ["Note", (e) => e.note]],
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
  onChange: (items) => partyList.replaceChildren(...[...new Set(items.map((i) => i.party))].sort().map((p) => h("option", { value: p })))
});

/* ---------- Statement ---------- */
let last = null;
const pIn = h("input", { type: "text", value: PARTY, placeholder: "Party name", list: "party-list" });
const fromIn = h("input", { type: "date" });
const toIn = h("input", { type: "date" });
const out = h("div", { id: "stmtOut" });
const acts = h("p", { hidden: true }, btn("Print / Save PDF", "btn", () => window.print()), " ", btn("Download CSV", "", downloadCsv));
const fmtBal = (n) => money(Math.abs(n)) + (n > 0 ? " Dr" : n < 0 ? " Cr" : "");
const sign = (e) => (e.type === "credit" ? -e.amount : e.amount);

function generate() {
  const party = pIn.value.trim();
  if (!party) return out.replaceChildren(h("div", { class: "status error" }, "Enter a party name."));
  const from = fromIn.value, to = toIn.value;
  const virtual = exchanges.flatMap((x) => {
    const note = x.brand + " " + x.modelName + " " + x.regNo, date = x.createdAt?.toDate().toLocaleDateString("en-CA") || today();
    const linked = crud.getItems().filter((i) => i.exchangeId === x.id).reduce((s, i) => s + i.amount, 0);
    const rest = (x.paidAmount || 0) - linked;
    return [{ party: PARTY, type: "debit", amount: totalOf(x), date, note: "Exchange: " + note },
      ...(rest > 0 ? [{ party: PARTY, type: "credit", amount: rest, date: x.paidDate || date, note: "Paid: " + note }] : [])];
  });
  const all = [...crud.getItems(), ...virtual]
    .filter((e) => e.party.toLowerCase() === party.toLowerCase())
    .sort((a, b) => a.date.localeCompare(b.date) || (a.createdAt?.seconds || 0) - (b.createdAt?.seconds || 0));
  if (!all.length) { acts.hidden = true; return out.replaceChildren(h("div", { class: "status error" }, "No entries found for this party.")); }
  let bal = all.filter((e) => from && e.date < from).reduce((s, e) => s + sign(e), 0);
  const opening = bal;
  let dr = 0, cr = 0;
  const lines = all.filter((e) => (!from || e.date >= from) && (!to || e.date <= to)).map((e) => {
    bal += sign(e);
    if (e.type === "credit") cr += e.amount; else dr += e.amount;
    return { e, bal };
  });
  last = { party: all[0].party, from, to, opening, lines, dr, cr, closing: bal };
  const s = last, td = (t, c) => h("td", { class: c || "" }, t), th = (t, c) => h("th", { class: c || "" }, t);
  const rows = [h("tr", {}, td(s.from || ""), td("Opening balance"), td(""), td(""), td(fmtBal(s.opening), "num"))];
  s.lines.forEach(({ e, bal: b }) => rows.push(h("tr", {}, td(e.date), td(e.note || ""), td(e.type === "debit" ? money(e.amount) : "", "num"), td(e.type === "credit" ? money(e.amount) : "", "num"), td(fmtBal(b), "num"))));
  rows.push(h("tr", { class: "tot" }, td(""), td("Totals"), td(money(s.dr), "num"), td(money(s.cr), "num"), td(fmtBal(s.closing), "num")));
  const meaning = s.closing > 0 ? " (party owes us)" : s.closing < 0 ? " (we owe party)" : " (settled)";
  out.replaceChildren(
    h("h2", {}, "Statement of account"),
    h("div", {}, h("strong", {}, BUSINESS_NAME)),
    h("div", {}, "Party: " + s.party),
    h("div", { class: "muted" }, "Period: " + (s.from || "start") + " to " + (s.to || "today") + " \u00b7 Generated " + today()),
    h("div", { class: "tablewrap" }, h("table", { class: "stmt" },
      h("thead", {}, h("tr", {}, th("Date"), th("Details"), th("Debit", "num"), th("Credit", "num"), th("Balance", "num"))),
      h("tbody", {}, rows))),
    h("p", {}, h("strong", {}, "Closing balance: " + fmtBal(s.closing) + meaning))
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

/* ---------- Exchange settlement ---------- */
const settleBox = h("div"), payMsg = h("div", { class: "status", hidden: true });
let paying = null;
const amt = h("input", { type: "number", min: 1, step: "any", required: true }), when = h("input", { type: "date", required: true }), memo = h("input", { maxlength: 100 });
const payTitle = h("h3", {}), saveBtn = h("button", { class: "btn", type: "submit" }, "Save payment");
const payForm = h("form", { class: "panel modal", hidden: true }, payTitle, h("label", {}, "Amount (Rs.)", amt), h("label", {}, "Date", when), h("label", {}, "Note", memo),
  payMsg, h("p", {}, saveBtn, btn("Cancel", "", () => (payForm.hidden = true))));
const baki = (x) => Math.max(totalOf(x) - (x.paidAmount || 0), 0);

function pay(x) {
  paying = x; payForm.reset(); payForm.hidden = false; payMsg.hidden = true;
  payTitle.textContent = "Payment: " + x.regNo; amt.value = baki(x); amt.max = baki(x); when.value = today();
}
payForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const n = Number(amt.value), x = paying;
  saveBtn.disabled = true;
  try {
    const b = writeBatch(db);
    b.update(doc(db, "exchange", x.id), { paidAmount: increment(n), payment: n >= baki(x) ? "received" : "partial", paidDate: when.value, updatedAt: serverTimestamp() });
    b.set(doc(collection(db, "ledger")), { date: when.value, party: PARTY, type: "credit", amount: n, note: memo.value.trim() || "Settlement " + x.regNo, exchangeId: x.id, createdAt: serverTimestamp() });
    await b.commit();
    payForm.hidden = true;
    await loadLedger();
  } catch (err) { payMsg.textContent = "Could not save: " + (err.code || err.message); payMsg.className = "status error"; payMsg.hidden = false; }
  finally { saveBtn.disabled = false; }
});

async function loadSettle() {
  exchanges = (await getDocs(collection(db, "exchange"))).docs.map((d) => ({ id: d.id, ...d.data() }));
  settleBox.replaceChildren(h("h3", {}, "Exchange settlement \u00b7 Baki " + money(exchanges.reduce((s, x) => s + baki(x), 0))),
    table([["Bike", (x) => x.brand + " " + x.modelName], ["Reg no", (x) => x.regNo], ["Customer", (x) => x.customerName], ["Total", (x) => money(totalOf(x))], ["Paid", (x) => money(x.paidAmount || 0)], ["Balance", (x) => baki(x) ? money(baki(x)) : "Settled"]],
      exchanges, (x) => canWrite("ledger") && baki(x) ? [["Add payment", () => pay(x)]] : [], "secExchange", "No exchange to settle yet."));
}

const stmt = h("div", { class: "panel modal", hidden: true }, h("h3", {}, "Statement"),
  h("label", {}, "Party", pIn), h("label", {}, "From (optional)", fromIn), h("label", {}, "To (optional)", toIn),
  h("p", {}, btn("Generate", "btn", generate), btn("Close", "", () => (stmt.hidden = true))), acts, out);
const root = document.getElementById("ledger-root");
root.prepend(h("p", {}, btn("Statement", "btn", () => { out.replaceChildren(); acts.hidden = true; stmt.hidden = false; })), settleBox);
root.append(partyList, stmt, payForm);

export const loadLedger = async () => { await crud.load(); try { await loadSettle(); } catch (err) { settleBox.textContent = "Could not load exchange: " + (err.code || err.message); } };
export const resetLedger = () => crud.reset();
