import { collection, query, where, getDocs, getCountFromServer } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { db } from "./firebase.js";
import { $, h, money, canSee } from "./ui.js";

const count = async (col, ...c) => (await getCountFromServer(query(collection(db, col), ...c))).data().count;
const stat = (label, n) => h("div", { class: "stat" }, h("div", { class: "stat-n" }, n), h("div", { class: "stat-l" }, label));

export async function loadDashboard() {
  const box = $("dash-stats");
  box.replaceChildren(h("div", { class: "muted" }, "Loading..."));
  try {
    const out = [stat("Exchange records", await count("exchange")),
      stat("Payments not complete", (await count("exchange")) - (await count("exchange", where("payment", "==", "received")))),
      stat("Open complaints", await count("issues", where("status", "==", "open")))];
    if (canSee("secLedger")) out.push(stat("Ledger entries", await count("ledger")));
    if (canSee("secStock")) {
      const all = (await getDocs(collection(db, "items"))).docs.map((d) => d.data());
      const cost = (i) => (i.buyPrice || 0) + (i.expense || 0);
      const held = all.filter((i) => i.status !== "sold");
      const sold = all.filter((i) => i.status === "sold" && i.buyPrice > 0);
      out.push(stat("Stock available", held.length), stat("Money in stock", money(held.reduce((s, i) => s + cost(i), 0))),
        stat("Profit on sold", money(sold.reduce((s, i) => s + i.price - cost(i), 0))));
    }
    box.replaceChildren(...out);
  } catch (e) { box.replaceChildren(h("div", { class: "status error" }, "Could not load: " + (e.code || e.message))); }
}
