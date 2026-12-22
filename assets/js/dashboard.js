import { collection, query, where, getCountFromServer } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { db } from "./firebase.js";
import { $, h } from "./ui.js";

const count = async (col, ...c) => (await getCountFromServer(query(collection(db, col), ...c))).data().count;
const stat = (label, n) => h("div", { class: "stat" }, h("div", { class: "stat-n" }, n), h("div", { class: "stat-l" }, label));

export async function loadDashboard() {
  const box = $("dash-stats");
  box.replaceChildren(h("div", { class: "muted" }, "Loading..."));
  try {
    const [av, sold, ex, led] = await Promise.all([
      count("items", where("status", "==", "available")),
      count("items", where("status", "==", "sold")),
      count("exchange"), count("ledger")
    ]);
    box.replaceChildren(stat("Stock available", av), stat("Stock sold", sold), stat("Exchange records", ex), stat("Ledger entries", led));
  } catch (e) { box.replaceChildren(h("div", { class: "status error" }, "Could not load: " + (e.code || e.message))); }
}
