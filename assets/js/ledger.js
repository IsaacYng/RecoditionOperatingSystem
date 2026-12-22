import { createCrud } from "./crud.js";
import { h, btn, money } from "./ui.js";
import { BUSINESS_NAME } from "./config.js";

const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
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
  row: (e) => [e.party + " \u00b7 " + (e.type === "credit" ? "Cr " : "Dr ") + money(e.amount), e.date + (e.note ? " \u00b7 " + e.note : "")],
  onChange: (items) => partyList.replaceChildren(...[...new Set(items.map((i) => i.party))].sort().map((p) => h("option", { value: p })))
});

/* ---------- Statement ---------- */
let last = null;
const pIn = h("input", { type: "text", placeholder: "Party name", list: "party-list" });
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
  const all = crud.getItems()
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

document.getElementById("ledger-root").append(
  h("div", { class: "panel" }, h("h3", {}, "Statement"), partyList,
    h("label", {}, "Party", pIn), h("label", {}, "From (optional)", fromIn), h("label", {}, "To (optional)", toIn),
    h("p", {}, btn("Generate statement", "btn", generate)), acts, out)
);

export const loadLedger = () => crud.load();
export const resetLedger = () => crud.reset();
