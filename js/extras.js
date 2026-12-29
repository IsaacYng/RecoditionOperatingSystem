import { account, counts } from "./account.js";
// Monthly report, one bike's timeline and the activity log
import { collection, getDocs, query, orderBy, limit } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { db } from "./firebase.js";
import { h, btn, money, table, skeleton } from "./ui.js";

const get = async (col) => (await getDocs(collection(db, col))).docs.map((d) => ({ id: d.id, col, ...d.data() }));
const day = (v) => (v?.toDate ? v.toDate().toLocaleDateString("en-CA") : v ? new Date(v).toLocaleDateString("en-CA") : "");
const total = (e) => e.total ?? e.valuation ?? 0;
const sum = (list, fn) => list.reduce((n, x) => n + (fn(x) || 0), 0);
const stat = (label, n) => h("div", { class: "stat" }, h("div", { class: "stat-n" }, n), h("div", { class: "stat-l" }, label));

/* ---- Monthly report ---- */
const month = h("input", { type: "month", value: new Date().toLocaleDateString("en-CA").slice(0, 7) });
const out = h("div");
async function report() {
  const m = month.value;
  if (!m) return;
  out.replaceChildren(skeleton());
  try {
    const [ex, own, ledger] = await Promise.all([get("exchange"), get("own"), get("ledger")]);
    const inMonth = (v) => String(v || "").startsWith(m);
    const came = ex.filter((e) => inMonth(day(e.createdAt)));
    const sold = [...ex, ...own].filter((b) => b.sold && inMonth(b.soldDate));
    const cost = (b) => (b.col === "own" ? b.valuation || 0 : total(b)) + (b.expense || 0);
    const paid = sum(ledger.filter((l) => l.type === "credit" && counts(l) && inMonth(l.date)), (l) => l.amount);
    out.replaceChildren(h("div", { class: "report-grid" },
      stat("Exchange bikes", came.length), stat("Exchange value", money(sum(came, total))),
      stat("Own bikes bought", own.filter((b) => inMonth(day(b.createdAt))).length), stat("Bikes sold", sold.length),
      stat("Sales", money(sum(sold, (b) => b.salePrice))), stat("Profit", money(sum(sold.filter((b) => b.salePrice), (b) => b.salePrice - cost(b)))),
      stat("Tax from customers", money(sum([...ex, ...own].filter((x) => inMonth(x.taxDate)), (x) => x.taxAmount))), stat("Paid to showroom", money(paid)), stat("Baki to showroom (today)", money(account(ex, ledger).baki))));
  } catch (err) { out.replaceChildren(h("div", { class: "status error" }, "Could not load: " + (err.code || err.message))); }
}
month.addEventListener("change", report);
export function loadMonthly() {
  const root = document.getElementById("month-root");
  if (!root.childElementCount) root.append(h("h3", {}, "Monthly report"), h("label", {}, "Month ", month), out);
  report();
}

/* ---- Tax taken from customers ---- */
export async function loadTax() {
  const root = document.getElementById("tax-root");
  if (!root.childElementCount) root.replaceChildren(skeleton());
  try {
    const taxed = [...(await get("exchange")), ...(await get("own"))].filter((x) => x.taxAmount > 0).sort((a, b) => String(b.taxDate || "").localeCompare(String(a.taxDate || "")));
    root.replaceChildren(h("h3", {}, "Tax from customers \u00b7 Total " + money(sum(taxed, (x) => x.taxAmount))),
      table([["Date", (x) => x.taxDate], ["Customer", (x) => (x.col === "own" ? x.taxFrom : x.customerName)], ["Mobile", (x) => (x.col === "own" && x.taxFrom !== x.sellerName ? "" : x.mobile)], ["Source", (x) => (x.col === "own" ? "Own stock" : "Exchange")], ["Bike", (x) => x.brand + " " + x.modelName], ["Reg no", (x) => x.regNo],
        ["Tax", (x) => money(x.taxAmount)], ["Remarks", (x) => x.taxNote]], taxed, null, "secLedger", "No tax recorded yet."));
  } catch (err) { root.replaceChildren(h("div", { class: "status error" }, "Could not load: " + (err.code || err.message))); }
}

/* ---- One bike's timeline ---- */
const view = h("div", { class: "panel modal", hidden: true });
document.getElementById("app").querySelector(".container").append(view);
export async function timeline(item, col) {
  const step = (date, title, text) => ({ date: date || "", title, text });
  view.replaceChildren(h("h3", {}, "Timeline: " + item.regNo), skeleton());
  view.hidden = false;
  try {
    const events = [step(day(item.createdAt), col === "own" ? "Bought by recondition" : "Came in exchange",
      (item.customerName || item.sellerName || "") + " \u00b7 " + money(col === "own" ? item.valuation || 0 : total(item)))];
    if (col === "exchange") (await get("ledger")).filter((l) => l.exchangeId === item.id).forEach((l) => events.push(step(l.date, "Payment", money(l.amount) + " \u00b7 " + (l.note || ""))));
    (await get("issues")).filter((c) => c.bikeId === item.id).forEach((c) => events.push(step(day(c.createdAt), "Complaint (" + c.status + ")", c.topic || c.text)));
    (item.followUps || []).forEach((f) => events.push(step(f.date, "Naamsari follow-up", f.remark)));
    if (item.taxAmount) events.push(step(item.taxDate, "Tax from customer", money(item.taxAmount) + (item.taxNote ? " \u00b7 " + item.taxNote : "")));
    if (item.sold) events.push(step(item.soldDate, "Sold", money(item.salePrice || 0)));
    events.sort((a, b) => a.date.localeCompare(b.date));
    view.replaceChildren(h("h3", {}, "Timeline: " + item.regNo), h("div", { class: "muted" }, item.brand + " " + item.modelName + " \u00b7 Naamsari: " + (item.ownership === "yes" ? "done" : "pending")),
      ...events.map((e) => h("div", { class: "step" }, h("strong", {}, e.title), h("small", {}, e.date || "No date"), h("div", {}, e.text))),
      btn("Close", "btn", () => (view.hidden = true)));
  } catch (err) { view.replaceChildren(h("p", {}, "Could not load: " + (err.code || err.message)), btn("Close", "btn", () => (view.hidden = true))); }
}

/* ---- Activity log ---- */
export async function loadActivity() {
  const root = document.getElementById("activity-root");
  if (!root.childElementCount) root.replaceChildren(skeleton());
  try {
    const rows = (await getDocs(query(collection(db, "activity"), orderBy("at", "desc"), limit(200)))).docs.map((d) => d.data());
    root.replaceChildren(table([["When", (a) => a.at?.toDate ? a.at.toDate().toLocaleString() : ""], ["Who", (a) => a.email], ["Role", (a) => a.role], ["Did", (a) => a.action], ["Where", (a) => a.area], ["What", (a) => a.label]],
      rows, null, "secReports", "Nothing recorded yet."));
  } catch (err) { root.replaceChildren(h("div", { class: "status error" }, "Could not load: " + (err.code || err.message))); }
}
