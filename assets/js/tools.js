import { ask, toast } from "./dialog.js";
import { collection, query, where, getDocs, onSnapshot, updateDoc, doc, serverTimestamp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { db } from "./firebase.js";
import { h, btn, money, session, canSee, canWrite, table, skeleton } from "./ui.js";
import { APP_NAME, BUSINESS_NAME } from "./config.js";

const all = async (col) => (await getDocs(collection(db, col))).docs.map((d) => d.data());
const today = () => new Date().toLocaleDateString("en-CA");
const bike = (e) => e.brand + " " + e.modelName + " (" + e.regNo + ")";
const phone = (n) => { const d = String(n || "").replace(/\D/g, ""); return d.length === 10 ? "977" + d : d; };

/* ---- Follow-up (naamsari only) ---- */
let chosen = null;
const fDate = h("input", { type: "date" }), fNote = h("textarea", { maxlength: 300 }), fTitle = h("h3", {});
const fForm = h("form", { class: "panel modal", hidden: true }, fTitle, h("label", {}, "Follow-up date", fDate), h("label", {}, "Remarks", fNote),
  h("p", {}, h("button", { class: "btn", type: "submit" }, "Save"), btn("Cancel", "", () => (fForm.hidden = true))));
async function save(e, data) {
  try { await updateDoc(doc(db, e.col, e.id), { ...data, updatedAt: serverTimestamp() }); fForm.hidden = true; await loadFollow(); }
  catch (err) { toast("Could not save: " + (err.code || err.message), "error"); }
}
fForm.addEventListener("submit", (ev) => { ev.preventDefault(); save(chosen, { followUpDate: fDate.value, followUpRemarks: fNote.value.trim() }); });
function edit(e) {
  chosen = e; fTitle.textContent = "Follow-up: " + e.regNo; fDate.value = e.followUpDate || ""; fNote.value = e.followUpRemarks || ""; fForm.hidden = false;
}
document.getElementById("secFollow").append(fForm);
const who = (e) => e.col === "own" ? e.sellerName : e.customerName;
function actions(e) {
  const a = [];
  if (canWrite(e.col)) a.push(["Set follow-up", () => edit(e)], ["Naamsari done", async () => (await ask({ title: "Naamsari done?", text: "Mark " + e.regNo + " ownership as transferred.", ok: "Yes, done" })) && save(e, { ownership: "yes", followUpDate: "" })]);
  if (e.mobile) a.push(["Call", () => (location.href = "tel:" + e.mobile)], ["WhatsApp", () => open("https://wa.me/" + phone(e.mobile) + "?text=" + encodeURIComponent("Namaste " + (who(e) || "") + " ji, " + bike(e) + " ko naamsari baki xa. " + BUSINESS_NAME), "_blank", "noopener")]);
  return a;
}
export async function loadFollow() {
  const box = document.getElementById("follow-root");
  if (!box.querySelector("table, .empty")) box.replaceChildren(skeleton());
  try {
    const get = async (col) => (await getDocs(collection(db, col))).docs.map((d) => ({ id: d.id, col, ...d.data() }));
    const books = [...(await get("exchange")), ...(await get("own"))].filter((e) => e.ownership === "no")
      .sort((a, b) => (a.followUpDate || "9").localeCompare(b.followUpDate || "9"));
    box.replaceChildren(h("h3", {}, "Naamsari baki: " + books.length),
      table([["Date", (e) => !e.followUpDate ? "Not set" : e.followUpDate <= today() ? "DUE " + e.followUpDate : e.followUpDate], ["Source", (e) => e.col === "own" ? "Own stock" : "Exchange"],
        ["Name", who], ["Mobile", (e) => e.mobile], ["Bike", bike], ["Blue book", (e) => e.blueBookHolder], ["Remarks", (e) => e.followUpRemarks]],
        books, actions, "secFollow", "No pending naamsari."));
  } catch (err) { box.replaceChildren(h("div", { class: "status error" }, "Could not load: " + (err.code || err.message))); }
}

/* ---- Excel (CSV) download ---- */
const cell = (v) => {
  let s = v?.toDate ? v.toDate().toLocaleDateString("en-CA") : (v && typeof v === "object" ? JSON.stringify(v) : String(v ?? ""));
  if (typeof v !== "number" && /^[=+\-@]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
};
async function download(col) {
  try {
    const data = await all(col);
    const keys = [...new Set(data.flatMap(Object.keys))].filter((k) => !/fileid|updatedAt/i.test(k));
    const csv = "\ufeff" + [keys, ...data.map((d) => keys.map((k) => d[k]))].map((r) => r.map(cell).join(",")).join("\r\n");
    const a = h("a", { href: URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" })), download: col + "-" + today() + ".csv" });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  } catch (err) { toast("Download failed: " + (err.code || err.message), "error"); }
}
export function loadReports() {
  const list = [["exchange", "Exchange", "secExchange"], ["ledger", "Ledger", "secLedger"], ["issues", "Complaints", "secIssues"], ["own", "Own stock", "secOwn"]];
  document.getElementById("report-root").replaceChildren(h("div", { class: "row-actions" },
    list.filter(([, , s]) => canSee(s)).map(([c, l]) => btn("Download " + l + " (Excel)", "btn", () => download(c)))));
}

/* ---- Complaint badge (live while the app is open) ---- */
let stop = null;
export function watchIssues() {
  stopWatch();
  if (session.role === "viewer") return;
  const statuses = session.role === "recondition" ? ["approved", "rejected"] : ["open"];
  stop = onSnapshot(query(collection(db, "issues"), where("status", "in", statuses)), (snap) => {
    const b = document.querySelector('[data-sec="secIssues"]');
    b.dataset.count = snap.size || "";
    document.title = (snap.size ? "(" + snap.size + ") " : "") + APP_NAME;
  }, () => {});
}
export function stopWatch() {
  stop?.(); stop = null;
  delete document.querySelector('[data-sec="secIssues"]').dataset.count;
  document.title = APP_NAME;
}
