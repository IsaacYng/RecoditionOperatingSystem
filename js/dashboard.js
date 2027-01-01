// Home: who owes, what to do today, stock, and incomplete papers.
import { pendingBlueBooks, reviewBlueBooks } from "./bluebook.js";
import { account } from "./account.js";
import { collection, getDocs } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { db } from "./firebase.js";
import { $, h, money, canSee, skeleton } from "./ui.js";

const go = (sec) => () => document.querySelector('#drawer [data-sec="' + sec + '"]').click();
const card = (title, ...kids) => h("div", { class: "home-card" }, h("h3", {}, title), ...kids);
const line = (label, value, sec, cls = "") => h("button", { type: "button", class: "home-line " + cls, onclick: go(sec) }, h("span", {}, label), h("strong", {}, value));

const only = (el, kind) => { el.addEventListener("click", () => document.dispatchEvent(new CustomEvent("rms-filter", { detail: kind }))); return el; };

export async function loadDashboard() {
  const box = $("dash-stats");
  if (!box.querySelector(".home-card")) box.replaceChildren(skeleton("cards"));
  try {
    const get = async (c) => (await getDocs(collection(db, c))).docs.map((d) => ({ id: d.id, ...d.data() }));
    const [ex, own, ledger, issues, melas] = await Promise.all(["exchange", "own", "ledger", "issues", "melas"].map(get));

    // one ledger per mela plus the showroom, exactly as the Ledger pages count them
    const norm = (id) => (melas.some((m) => m.id === id) ? id : "");
    const scopeOf = (l) => norm((l.exchangeId && ex.find((x) => x.id === l.exchangeId)?.melaId) ?? l.melaId);
    const ledgers = [{ id: "", name: "Showroom" }, ...melas].map((m) => ({ ...m,
      baki: account(ex.filter((x) => norm(x.melaId) === m.id), ledger.filter((l) => scopeOf(l) === m.id)).baki }));
    const total = ledgers.reduce((n, m) => n + m.baki, 0);

    const today = new Date().toLocaleDateString("en-CA");
    const due = [...ex, ...own].filter((b) => b.followUpDate && b.followUpDate <= today).length;
    const waiting = ledger.filter((l) => l.type === "credit" && l.confirm !== "confirmed").length;
    const open = issues.filter((i) => i.status === "open").length;
    const tasks = [["Naamsari follow-ups due", due, "secFollow"], ["Payments to confirm", waiting, "secLedger"], ["Open complaints", open, "secIssues"]].filter((t) => t[1]);

    const held = [...ex, ...own].filter((b) => !b.sold);
    const value = held.reduce((n, b) => n + (b.total ?? (b.valuation || 0) + (b.expense || 0)), 0);
    const age = (b) => (b.createdAt?.toDate ? Math.floor((Date.now() - b.createdAt.toDate()) / 864e5) : null);
    const oldest = held.filter((b) => age(b) !== null).sort((a, b) => age(b) - age(a))[0];
    const noBook = ex.filter((b) => !b.blueBookPdfId && !b.blueBookUrl && !b.blueBookImageUrl).length;
    const noOwner = ex.filter((b) => b.ownership !== "yes").length;

    let books = null, bookError = "";
    try { books = await pendingBlueBooks(); }
    catch (e) { bookError = e.code === "permission-denied" ? "Publish the new firestore.rules to see blue book approvals." : "Blue book approvals: " + (e.code || e.message); }
    box.replaceChildren(
      bookError ? h("div", { class: "status error" }, bookError) : "",
      books ? h("div", { class: "home-card" }, h("button", { type: "button", class: "home-line" + (books.length ? " due" : ""), onclick: () => reviewBlueBooks(books) }, h("span", {}, "Blue book to approve"), h("strong", {}, books.length))) : "",
      h("div", { class: "home-baki" }, h("span", {}, "Total baki from recondition"), h("strong", {}, money(total)),
        ...ledgers.filter((m) => m.baki > 0).map((m) => h("div", {}, h("span", {}, m.name), h("b", {}, money(m.baki)))),
        canSee("secLedger") ? h("button", { type: "button", onclick: go("secLedger") }, "Open ledger") : ""),
      card("To do today", ...(tasks.length ? tasks.map(([l, n, s]) => line(l, n, s, "due")) : [h("p", { class: "home-clear" }, "\u2713 All done for today. Nothing is waiting.")])),
      card("Stock", line("Bikes available", held.length, "secStock"), line("Money in stock", money(value), "secStock"),
        oldest ? line("Oldest: " + [oldest.brand, oldest.modelName].filter(Boolean).join(" "), age(oldest) + " days", "secStock") : ""),
      card("Incomplete papers", only(line("No blue book saved", noBook, "secExchange", noBook ? "due" : ""), "book"),
        only(line("Ownership not transferred", noOwner, "secExchange", noOwner ? "due" : ""), "owner")));
  } catch (e) { box.replaceChildren(h("div", { class: "status error" }, "Could not load: " + (e.code || e.message))); }
}
