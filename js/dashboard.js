import { account } from "./account.js";
import { collection, query, where, getDocs, getCountFromServer } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { db } from "./firebase.js";
import { $, h, money, canSee, skeleton } from "./ui.js";

const count = async (col, ...c) => (await getCountFromServer(query(collection(db, col), ...c))).data().count;
const stat = (label, n) => h("div", { class: "stat" }, h("div", { class: "stat-n" }, n), h("div", { class: "stat-l" }, label));

export async function loadDashboard() {
  const box = $("dash-stats");
  if (!box.querySelector(".stat")) box.replaceChildren(skeleton("cards"));
  try {
    const none = Promise.resolve(null);
    const [exN, paid, followN, openN, ledgerN, stock] = await Promise.all([
      count("exchange"),
      Promise.all(["exchange", "ledger"].map((c) => getDocs(collection(db, c)))).then(([a, b]) => account(a.docs.map((x) => ({ id: x.id, ...x.data() })), b.docs.map((x) => x.data())).baki),
      Promise.all(["exchange", "own"].map((c) => count(c, where("followUpDate", ">", ""), where("followUpDate", "<=", new Date().toLocaleDateString("en-CA"))))).then(([a, b]) => a + b),
      count("issues", where("status", "==", "open")),
      canSee("secLedger") ? count("ledger") : none,
      canSee("secStock") ? Promise.all([getDocs(collection(db, "exchange")), getDocs(collection(db, "own"))]) : none
    ]);
    const out = [stat("Exchange records", exN), stat("Baki from recondition", money(paid)), stat("Naamsari follow-ups due", followN), stat("Open complaints", openN)];
    if (ledgerN !== null) out.push(stat("Ledger entries", ledgerN));
    if (stock) {
      const [ex, own] = stock.map((s) => s.docs.map((x) => x.data()));
      const cost = (b) => (b.valuation || 0) + (b.expense || 0);
      const heldEx = ex.filter((b) => !b.sold), heldOwn = own.filter((b) => !b.sold);
      const sold = [...own, ...ex.filter((b) => b.sold).map((b) => ({ ...b, valuation: b.total ?? b.valuation }))].filter((b) => b.sold && b.salePrice > 0);
      out.push(stat("Stock available", heldEx.length + heldOwn.length),
        stat("Money in stock", money(heldEx.reduce((s, b) => s + (b.total ?? b.valuation ?? 0), 0) + heldOwn.reduce((s, b) => s + cost(b), 0))),
        stat("Profit on sold bikes", money(sold.reduce((s, b) => s + b.salePrice - cost(b), 0))));
    }
    box.replaceChildren(...out);
  } catch (e) { box.replaceChildren(h("div", { class: "status error" }, "Could not load: " + (e.code || e.message))); }
}
