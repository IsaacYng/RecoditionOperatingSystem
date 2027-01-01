// Notifications (blue book approvals and complaints) and the "pending" marks.
import { collection, onSnapshot, doc, getDoc, updateDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { db, auth } from "./firebase.js";
import { h, btn, session } from "./ui.js";
import { toast } from "./dialog.js";
import { addBlueBook } from "./bluebook.js";

let books = [], issues = [], stops = [], started = "";
const loaded = new Set();
export const pendingBook = (col, id) => books.some((r) => r.col === col && r.recordId === id && r.status === "pending");

const time = (x) => x.updatedAt?.toMillis?.() || x.createdAt?.toMillis?.() || 0;
const key = () => "rms-seen-" + (auth.currentUser?.uid || "");
const seen = () => { try { return Number(localStorage.getItem(key())) || 0; } catch { return 0; } };

function items() {
  const me = auth.currentUser?.uid, admin = session.role === "admin", showroom = session.role === "showroom", out = [];
  for (const r of books) {
    if (r.status === "pending" && (admin || (showroom && r.col === "exchange"))) out.push({ title: "Blue book waiting for approval", text: r.label + " \u00b7 from " + r.byEmail, at: time(r), sec: "secDashboard" });
    else if (r.by === me && r.status === "approved") out.push({ title: "Blue book approved", text: r.label, at: time(r), sec: "secExchange" });
    else if (r.by === me && r.status === "rejected") out.push({ title: "Blue book rejected", text: r.label + " \u00b7 Reason: " + r.reason, at: time(r), sec: "secExchange", again: r });
  }
  for (const c of issues) {
    if (c.status === "open" && (admin || showroom)) out.push({ title: "New complaint", text: c.topic || c.type, at: time(c), sec: "secIssues" });
    else if (session.role === "recondition" && (c.status === "approved" || c.status === "rejected")) out.push({ title: "Complaint " + c.status, text: [c.topic, c.reply].filter(Boolean).join(" \u00b7 "), at: time(c), sec: "secIssues" });
  }
  return out.sort((a, b) => b.at - a.at).slice(0, 50);
}

const bell = () => document.querySelector('.top-tools button[aria-label="Complaints"], .top-tools button[aria-label="Notifications"]');
function badge() {
  const b = bell();
  if (!b) return;
  b.setAttribute("aria-label", "Notifications");
  const n = items().filter((i) => i.at > seen()).length;
  b.querySelector(".bell-count")?.remove();
  if (n) b.append(h("span", { class: "bell-count" }, n > 9 ? "9+" : String(n)));
}

// a rejected upload: send it again, or leave it
function rejected(i, last, close) {
  const r = i.again;
  return h("div", { class: "note-row" + (i.at > last ? " new" : "") }, h("strong", {}, i.title), h("span", {}, i.text),
    h("div", { class: "note-acts" },
      btn("Resubmit", "btn", async () => {
        const found = await getDoc(doc(db, r.col, r.recordId));
        if (!found.exists()) return toast("That record no longer exists.", "error");
        close(); addBlueBook(r.col, { id: r.recordId, ...found.data() });
      }),
      btn("Leave it", "", async () => {
        try { await updateDoc(doc(db, "bluebook_requests", r.col + "_" + r.recordId), { status: "dismissed", updatedAt: serverTimestamp() }); close(); toast("Left as it is."); }
        catch (e) { toast("Could not update: " + (e.code || e.message), "error"); }
      })));
}

// system alert for something new, while the app is open or in the background
let known = null;
function alertNew() {
  const list = items(), ids = new Set(list.map((i) => i.title + i.text));
  if (known && window.Notification?.permission === "granted") list.filter((i) => !known.has(i.title + i.text)).slice(0, 3).forEach(async (i) => {
    try {
      const sw = await navigator.serviceWorker?.getRegistration();
      sw ? sw.showNotification(i.title, { body: i.text }) : new Notification(i.title, { body: i.text });
    } catch { /* this browser cannot show alerts */ }
  });
  known = ids;
}

function open() {
  const last = seen(), list = items();
  const box = h("div", { class: "ent-back" }, h("div", { class: "ent-box", role: "dialog", "aria-label": "Notifications" },
    h("div", { class: "ent-head" }, h("h3", {}, "Notifications"), h("button", { type: "button", class: "ent-x", "aria-label": "Close", onclick: () => box.remove() }, "\u00d7")),
    h("div", { class: "ent-list" }, window.Notification && Notification.permission === "default"
      ? btn("Turn on phone alerts", "note-on", async (e) => { if ((await Notification.requestPermission()) === "granted") { e.target.remove(); toast("Alerts are on while the app is running."); } }) : "", ...(list.length ? list.map((i) => i.again ? rejected(i, last, () => box.remove()) : h("button", { type: "button", class: "note-row" + (i.at > last ? " new" : ""),
      onclick: () => { box.remove(); document.querySelector('#drawer [data-sec="' + i.sec + '"]').click(); } },
      h("strong", {}, i.title), h("span", {}, i.text), h("small", {}, i.at ? new Date(i.at).toLocaleString() : ""))) : [h("p", { class: "muted" }, "No notifications yet.")]))));
  document.querySelector("#app .sec:not([hidden])").append(box);
  try { localStorage.setItem(key(), String(Date.now())); } catch { /* storage blocked */ }
  badge();
}

// the bell opens notifications
document.addEventListener("click", (e) => {
  if (bell()?.contains(e.target)) { e.stopImmediatePropagation(); open(); }
}, true);

const who = document.getElementById("who");
new MutationObserver(() => {
  if (who.textContent === started) return;
  started = who.textContent;
  stops.forEach((s) => s()); stops = []; books = []; issues = []; known = null; loaded.clear();
  if (!started) return;
  const watch = (name, set) => stops.push(onSnapshot(collection(db, name), (s) => {
    set(s.docs.map((d) => ({ id: d.id, ...d.data() })));
    loaded.add(name);
    badge();
    if (loaded.size === 2) alertNew();
    document.dispatchEvent(new CustomEvent("rms-books"));
  }, () => {}));
  watch("bluebook_requests", (v) => (books = v));
  watch("issues", (v) => (issues = v));
}).observe(who, { childList: true });
