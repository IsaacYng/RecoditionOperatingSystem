import { collection, query, where, getDocs, onSnapshot } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { db } from "./firebase.js";
import { h, btn, money, session, canSee, table } from "./ui.js";
import { APP_NAME, BUSINESS_NAME } from "./config.js";

const all = async (col) => (await getDocs(collection(db, col))).docs.map((d) => d.data());
const today = () => new Date().toLocaleDateString("en-CA");
const total = (e) => e.total ?? e.valuation ?? 0;
const due = (e) => e.payment === "received" ? 0 : Math.max(total(e) - (e.paidAmount || 0), 0);
const bike = (e) => e.brand + " " + e.modelName + " (" + e.regNo + ")";
const phone = (n) => { const d = String(n || "").replace(/\D/g, ""); return d.length === 10 ? "977" + d : d; };
const link = (label, href) => h("a", { class: "btn", href, target: href.startsWith("tel:") ? "_self" : "_blank", rel: "noopener" }, label);
const wa = (num, text) => link("WhatsApp", "https://wa.me/" + num + "?text=" + encodeURIComponent(text));
const rowOf = (t, sub, acts) => h("div", { class: "row" }, h("div", { class: "info" }, h("strong", {}, t), h("div", { class: "muted" }, sub)), h("div", { class: "row-actions" }, acts));

/* ---- Follow-up ---- */
export async function loadFollow() {
  const box = document.getElementById("follow-root");
  box.replaceChildren(h("div", { class: "muted" }, "Loading..."));
  try {
    const ex = await all("exchange");
    const books = ex.filter((e) => e.ownership === "no").sort((a, b) => (a.followUpDate || "9").localeCompare(b.followUpDate || "9"));
    const pay = ex.filter((e) => due(e) > 0);
    const act = (e, text) => e.mobile ? [["Call", () => (location.href = "tel:" + e.mobile)], ["WhatsApp", () => open("https://wa.me/" + phone(e.mobile) + "?text=" + encodeURIComponent(text), "_blank", "noopener")]] : [];
    box.replaceChildren(
      h("h3", {}, "Blue book / naamsari"),
      table([["Date", (e) => !e.followUpDate ? "" : e.followUpDate <= today() ? "DUE " + e.followUpDate : e.followUpDate], ["Customer", (e) => e.customerName], ["Mobile", (e) => e.mobile], ["Bike", bike], ["Blue book", (e) => e.blueBookHolder], ["Remarks", (e) => e.followUpRemarks]],
        books, (e) => act(e, "Namaste " + (e.customerName || "") + " ji, " + bike(e) + " ko naamsari baki xa. " + BUSINESS_NAME), "secFollow", "No pending naamsari."),
      h("h3", {}, "Payment from recondition: " + money(pay.reduce((s, e) => s + due(e), 0))),
      table([["Bike", bike], ["Customer", (e) => e.customerName], ["Baki", (e) => money(due(e))]], pay,
        (e) => [["WhatsApp", () => open("https://wa.me/?text=" + encodeURIComponent(bike(e) + " ko baki payment " + money(due(e)) + " xa. " + BUSINESS_NAME), "_blank", "noopener")]], "secLedger", "No pending payment."));
  } catch (err) { box.replaceChildren(h("div", { class: "status error" }, "Could not load: " + (err.code || err.message))); }
}

/* ---- Exchange slip (Print / Save as PDF) ---- */
export function printSlip(e) {
  document.getElementById("slip")?.remove();
  const rows = [["Customer", e.customerName], ["Address", e.address], ["Mobile", [e.mobile, e.altMobile].filter(Boolean).join(", ")], ["New model", e.newModel], ["Chassis no.", e.chassisNo],
    ["Old bike", e.brand + " " + e.modelName], ["Make year", e.makeYear], ["Registration no.", e.regNo], ["Valuation", money(e.valuation || 0)],
    ["Additional (offer)", money(e.additional || 0)], ["Total", money(total(e))], ["Blue book with", e.blueBookHolder], ["Ownership transferred", e.ownership === "yes" ? "Yes" : "No"]];
  document.body.append(h("div", { id: "slip" }, h("h2", {}, BUSINESS_NAME), h("h3", {}, "Exchange Slip"), h("p", {}, "Date: " + today()),
    h("table", {}, rows.map(([k, v]) => h("tr", {}, h("th", {}, k), h("td", {}, String(v || "-"))))),
    h("div", { class: "signs" }, h("span", {}, "Customer signature"), h("span", {}, "Authorized signature"))));
  document.body.classList.add("slip-print");
  addEventListener("afterprint", () => { document.body.classList.remove("slip-print"); document.getElementById("slip")?.remove(); }, { once: true });
  window.print();
}

/* ---- Excel (CSV) download ---- */
const cell = (v) => {
  let s = v?.toDate ? v.toDate().toLocaleDateString("en-CA") : String(v ?? "");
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
  } catch (err) { alert("Download failed: " + (err.code || err.message)); }
}
export function loadReports() {
  const list = [["exchange", "Exchange", "secExchange"], ["items", "Stock", "secStock"], ["ledger", "Ledger", "secLedger"], ["issues", "Complaints", "secIssues"], ["own", "Own stock", "secOwn"]];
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
