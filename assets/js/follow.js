import { logActivity } from "./log.js";
// Naamsari follow-up: every remark is kept, the next date drives the reminders
import { collection, getDocs, onSnapshot, updateDoc, doc, serverTimestamp, arrayUnion } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { db } from "./firebase.js";
import { h, btn, setMsg, session, canWrite, table, skeleton } from "./ui.js";
import { ask, toast } from "./dialog.js";
import { BUSINESS_NAME } from "./config.js";

const today = () => new Date().toLocaleDateString("en-CA");
const bike = (e) => e.brand + " " + e.modelName + " (" + e.regNo + ")";
const who = (e) => (e.col === "own" ? e.sellerName : e.customerName) || "";
const phone = (n) => { const d = String(n || "").replace(/\D/g, ""); return d.length === 10 ? "977" + d : d; };
const isDue = (e) => e.ownership === "no" && e.followUpDate && e.followUpDate <= today();
// a remark saved before history existed still shows as the first entry
const earlier = (e) => (!e.followUps?.length && e.followUpRemarks ? [{ date: "", remark: e.followUpRemarks, next: e.followUpDate || "", by: "" }] : []);
const historyOf = (e) => [...earlier(e), ...(e.followUps || [])];

/* ---- Add a follow-up ---- */
let chosen = null;
const date = h("input", { type: "date", readonly: true }), note = h("textarea", { maxlength: 300, required: true, placeholder: "What did they say?" });
const next = h("input", { type: "date" }), title = h("h3", {}), msg = h("div", { class: "status", hidden: true });
const saveBtn = h("button", { class: "btn", type: "submit" }, "Save");
const form = h("form", { class: "panel modal", hidden: true }, title, h("label", {}, "Follow-up date (today)", date), h("label", {}, "Remarks", note),
  h("label", {}, "Next follow-up date", next), msg, h("p", {}, saveBtn, btn("Cancel", "", () => (form.hidden = true))));
function add(e) {
  chosen = e; form.reset(); title.textContent = "Follow-up: " + e.regNo;
  date.value = today(); next.min = today(); setMsg(msg, ""); form.hidden = false;
}
const update = (e, data) => updateDoc(doc(db, e.col, e.id), { ...data, updatedAt: serverTimestamp() })
  .then(() => logActivity(data.ownership === "yes" ? "naamsari done" : "follow-up", e.col, e.regNo));
form.addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const remark = note.value.trim();
  if (!remark) return setMsg(msg, "Write the remarks.", "error");
  if (next.value && next.value < today()) return setMsg(msg, "Next date cannot be in the past.", "error");
  saveBtn.disabled = true;
  try {
    await update(chosen, { followUps: arrayUnion(...earlier(chosen), { date: today(), at: Date.now(), remark, next: next.value, by: session.role }), followUpRemarks: remark, followUpDate: next.value });
    form.hidden = true; await loadFollow(); toast("Follow-up saved.");
  } catch (err) { setMsg(msg, "Could not save: " + (err.code || err.message), "error"); }
  finally { saveBtn.disabled = false; }
});

/* ---- All remarks ---- */
const view = h("div", { class: "panel modal", hidden: true });
function showAll(e) {
  const all = historyOf(e).slice().reverse();
  view.replaceChildren(h("h3", {}, "Remarks: " + e.regNo), h("div", { class: "muted" }, who(e) + " \u00b7 " + bike(e)),
    ...(all.length ? all.map((f) => h("div", { class: "step" }, h("strong", {}, f.date || "Earlier"), f.by ? h("small", {}, "by " + f.by) : "",
      h("div", {}, f.remark), f.next ? h("div", { class: "muted" }, "Next follow-up: " + f.next) : "")) : [h("p", { class: "muted" }, "No remarks yet.")]),
    btn("Close", "btn", () => (view.hidden = true)));
  view.hidden = false;
}

function actions(e) {
  const a = [["View remarks", () => showAll(e)]];
  if (canWrite(e.col)) a.push(["Add follow-up", () => add(e)], ["Naamsari done", async () => {
    if (!(await ask({ title: "Naamsari done?", text: "Mark " + e.regNo + " ownership as transferred.", ok: "Yes, done" }))) return;
    try { await update(e, { ownership: "yes", followUpDate: "" }); await loadFollow(); }
    catch (err) { toast("Could not save: " + (err.code || err.message), "error"); }
  }]);
  if (e.mobile) a.push(["Call", () => (location.href = "tel:" + e.mobile)], ["WhatsApp", () => open("https://wa.me/" + phone(e.mobile) + "?text=" + encodeURIComponent("Namaste " + who(e) + " ji, " + bike(e) + " ko naamsari baki xa. " + BUSINESS_NAME), "_blank", "noopener")]);
  return a;
}

const notifyBtn = btn("\ud83d\udd14 Turn on notifications", "", async () => {
  const ok = (await Notification.requestPermission()) === "granted";
  notifyBtn.hidden = ok;
  if (ok) { try { localStorage.removeItem("rms-notified"); } catch (e) { /* ignore */ } remind(); }
  else toast("Notifications are blocked in this browser.", "error");
});

export async function loadFollow() {
  const box = document.getElementById("follow-root");
  notifyBtn.hidden = !("Notification" in window) || Notification.permission === "granted";
  if (!box.querySelector("table, .empty")) box.replaceChildren(skeleton());
  try {
    const get = async (col) => (await getDocs(collection(db, col))).docs.map((d) => ({ id: d.id, col, ...d.data() }));
    const books = [...(await get("exchange")), ...(await get("own"))].filter((e) => e.ownership === "no")
      .sort((a, b) => (a.followUpDate || "9").localeCompare(b.followUpDate || "9"));
    box.replaceChildren(h("h3", {}, "Naamsari baki: " + books.length + " \u00b7 Due: " + books.filter(isDue).length), h("p", {}, notifyBtn),
      table([["Next date", (e) => !e.followUpDate ? "Not set" : isDue(e) ? h("span", { class: "badge rejected" }, "DUE " + e.followUpDate) : e.followUpDate],
        ["Name", who], ["Mobile", (e) => e.mobile], ["Bike", bike], ["Last remark", (e) => e.followUpRemarks], ["Remarks", (e) => historyOf(e).length || ""],
        ["Source", (e) => (e.col === "own" ? "Own stock" : "Exchange")], ["Blue book", (e) => e.blueBookHolder]], books, actions, "secFollow", "No pending naamsari."));
  } catch (err) { box.replaceChildren(h("div", { class: "status error" }, "Could not load: " + (err.code || err.message))); }
}
document.getElementById("secFollow").append(form, view);

/* ---- Reminders: menu badge, message on screen and phone notification ---- */
let stops = [], timer = null, rows = {};
const mine = (col) => session.role === "admin" || (col === "exchange" ? session.role === "showroom" : session.role === "recondition");
async function remind() {
  const due = Object.values(rows).flat().filter(isDue);
  [document.querySelector('[data-sec="secFollow"]'), document.getElementById("menu-btn")].forEach((b) => (b.dataset.count = due.length || ""));
  if (!due.length) return;
  const key = today() + ":" + due.length;
  try { if (localStorage.getItem("rms-notified") === key) return; localStorage.setItem("rms-notified", key); } catch (e) { /* storage blocked */ }
  const text = due.length + " naamsari follow-up due: " + due.slice(0, 3).map((e) => who(e) + " (" + e.regNo + ")").join(", ");
  toast(text);
  try {
    if (window.Notification?.permission === "granted") (await navigator.serviceWorker.ready).showNotification("RMS follow-up", { body: text, tag: "follow-up" });
  } catch (e) { /* this browser cannot show notifications */ }
}
export function watchFollow() {
  stopFollow();
  navigator.serviceWorker?.register("sw.js").catch(() => {});
  stops = ["exchange", "own"].filter(mine).map((col) => onSnapshot(collection(db, col), (s) => { rows[col] = s.docs.map((d) => d.data()); remind(); }, () => {}));
  timer = setInterval(remind, 30 * 60 * 1000); // catches the change of day while the app stays open
}
export function stopFollow() {
  stops.forEach((s) => s()); stops = []; rows = {}; clearInterval(timer);
  form.hidden = true; view.hidden = true;
  [document.querySelector('[data-sec="secFollow"]'), document.getElementById("menu-btn")].forEach((b) => delete b.dataset.count);
}
