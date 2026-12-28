// Storage page (admin only): usage, export, limits. Also the per-page "Bulk import" buttons.
import { db, auth } from "./firebase.js";
import { collection, doc, getDoc, getDocs, setDoc } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { APPS_SCRIPT_URL } from "./config.js";
import { h, btn, table, session, canWrite } from "./ui.js";
import { toast } from "./dialog.js";

const COLS = { exchange: "Exchange", ledger: "Ledger", melas: "Mela", own: "Own stock", items: "Items", issues: "Complaints", activity: "Activity log", rms_staff: "Team", settings: "Settings" };
const MB = 1024 ** 2, GB = 1024 ** 3, FREE_DB = GB, PRICE = 0.15; // USD per GiB-month, approximate, varies by region
const size = (n) => n >= GB ? (n / GB).toFixed(2) + " GB" : n >= MB ? (n / MB).toFixed(2) + " MB" : (n / 1024).toFixed(1) + " KB";
const root = document.getElementById("storage-root");

function save(name, text, type) {
  const a = h("a", { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  document.body.append(a); a.click(); a.remove();
}
const plain = (v) => v?.toDate ? v.toDate().toISOString() : v && typeof v === "object" ? JSON.stringify(v) : String(v ?? "");
const cell = (v) => { let s = plain(v); if (typeof v === "string" && /^[=+\-@]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
function csv(col, rows) {
  const keys = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  save("rms-" + col + ".csv", "\ufeff" + [keys, ...rows.map((r) => keys.map((k) => r[k]))].map((r) => r.map(cell).join(",")).join("\n"), "text/csv;charset=utf-8");
}
const meter = (label, used, limit) => h("div", { class: "panel" }, h("strong", {}, label),
  h("progress", { max: 100, value: Math.min(100, used / limit * 100), style: "width:100%" }),
  h("div", { class: "muted" }, size(used) + " used, " + size(Math.max(limit - used, 0)) + " left of " + size(limit)),
  used > limit * 0.8 ? h("div", { class: "status error" }, "Almost full. Export old data first, then delete it, or upgrade the plan.") : "");

async function drive() {
  const res = await fetch(APPS_SCRIPT_URL, { method: "POST", body: JSON.stringify({ action: "usage", idToken: await auth.currentUser.getIdToken() }) });
  const out = await res.json();
  if (!out.success) throw new Error(out.error);
  return out;
}

export async function loadStorage() {
  if (session.role !== "admin") return root.replaceChildren(h("p", { class: "muted" }, "Admin only."));
  root.replaceChildren(h("p", { class: "muted" }, "Calculating..."));
  try {
    const data = {};
    for (const c of Object.keys(COLS)) data[c] = (await getDocs(collection(db, c))).docs.map((d) => ({ id: d.id, ...d.data() }));
    const limits = (await getDoc(doc(db, "settings", "quota"))).data() || {};
    // rough estimate: field bytes + document overhead, doubled for indexes
    const rows = Object.entries(data).map(([c, list]) => ({ c, list, bytes: list.reduce((n, r) => n + (new TextEncoder().encode(JSON.stringify(r)).length + 32) * 2, 0) }));
    const total = rows.reduce((n, r) => n + r.bytes, 0);
    const driveBox = h("div", {}, h("p", { class: "muted" }, "Reading Google Drive..."));
    const what = h("input", { type: "number", min: 0, step: "any", placeholder: "e.g. 5" }), cost = h("div", { class: "muted" });
    const calc = () => { const gb = Number(what.value) || total / GB; cost.textContent = "Database storage cost for " + gb.toFixed(3) + " GB: about $" + (Math.max(gb - 1, 0) * PRICE).toFixed(2) + " per month (reads, writes and network are extra)."; };
    what.addEventListener("input", calc); calc();
    const limitCell = (r) => {
      const input = h("input", { type: "number", min: 0, step: "any", value: limits[r.c] || "", placeholder: "MB", style: "width:6em", "aria-label": "Limit in MB for " + COLS[r.c] });
      input.addEventListener("change", async () => {
        try { await setDoc(doc(db, "settings", "quota"), { [r.c]: Number(input.value) || 0 }, { merge: true }); toast("Limit saved."); }
        catch (e) { toast("Could not save: " + (e.code || e.message), "error"); }
      });
      return input;
    };
    const state = (r) => !limits[r.c] ? "" : r.bytes > limits[r.c] * MB ? "Over limit" : r.bytes > limits[r.c] * MB * 0.8 ? "Near limit" : "OK";
    root.replaceChildren(meter("Firebase database (estimate)", total, FREE_DB), driveBox,
      table([["Data", (r) => COLS[r.c]], ["Records", (r) => r.list.length], ["Size", (r) => size(r.bytes)], ["Limit (MB)", limitCell], ["State", state], ["Export", (r) => btn("CSV", "", () => csv(r.c, r.list))]], rows, null, "secStorage", ""),
      h("p", {}, btn("Export everything (JSON)", "btn", () => save("rms-backup.json", JSON.stringify(data, (k, v) => v?.seconds !== undefined && v?.nanoseconds !== undefined ? new Date(v.seconds * 1000).toISOString() : v), "application/json"))),
      h("div", { class: "panel" }, h("strong", {}, "Pay as you go"), h("label", {}, "Expected database size in GB", what), cost),
      h("p", { class: "muted" }, "Daily free quota: 50,000 reads, 20,000 writes, 20,000 deletes. Exact usage is shown only in Firebase Console > Usage."));
    drive().then((d) => driveBox.replaceChildren(meter("Google Drive (whole account)", d.used, d.limit), h("p", { class: "muted" }, "RMS photos folder: " + d.files + " files, " + size(d.folder))))
      .catch((e) => driveBox.replaceChildren(h("p", { class: "status error" }, "Drive usage not available: " + e.message)));
  } catch (e) { root.replaceChildren(h("p", { class: "status error" }, "Could not load: " + (e.code || e.message))); }
}

const nav = document.getElementById("nav-storage"), who = document.getElementById("who");
new MutationObserver(() => (nav.hidden = !who.textContent.includes("(Admin)"))).observe(who, { childList: true });

for (const [id, kind, sec] of [["exchange-root", "exchange", "secExchange"], ["own-root", "own", ""], ["ledger-root", "ledger", "secLedger"]]) {
  queueMicrotask(() => document.querySelector("#" + id + " .toolbar")?.append(btn("Bulk import", "", () => {
    if (!canWrite(kind)) return toast("Your role cannot import here.", "error");
    const mela = sec ? document.querySelector('#drawer [data-sec="' + sec + '"]').dataset.place || "" : "";
    document.dispatchEvent(new CustomEvent("rms-import", { detail: { kind, mela } }));
  })));
}
