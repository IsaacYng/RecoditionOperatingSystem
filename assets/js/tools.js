import { ask, toast } from "./dialog.js";
import { collection, query, where, getDocs, onSnapshot, updateDoc, doc, serverTimestamp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { db } from "./firebase.js";
import { h, btn, money, session, canSee, canWrite, table, skeleton } from "./ui.js";
import { APP_NAME, BUSINESS_NAME } from "./config.js";

const all = async (col) => (await getDocs(collection(db, col))).docs.map((d) => d.data());
const today = () => new Date().toLocaleDateString("en-CA");
const bike = (e) => e.brand + " " + e.modelName + " (" + e.regNo + ")";
const phone = (n) => { const d = String(n || "").replace(/\D/g, ""); return d.length === 10 ? "977" + d : d; };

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
