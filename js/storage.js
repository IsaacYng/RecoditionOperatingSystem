// Storage page (admin only): usage, export, limits. Also opening import and export from the add form.
import { db, auth } from "./firebase.js";
import { collection, doc, getDoc, getDocs, setDoc, Timestamp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { APPS_SCRIPT_URL } from "./config.js";
import { h, btn, session, canWrite, skeleton } from "./ui.js";
import { toast, ask } from "./dialog.js";

const COLS = { exchange: "Exchange", ledger: "Ledger", melas: "Mela", own: "Own stock", items: "Items", issues: "Complaints", activity: "Activity log", rms_staff: "Team", settings: "Settings" };
const MB = 1024 ** 2, GB = 1024 ** 3, FREE_DB = GB, PRICE = 0.15; // USD per GiB-month, approximate, varies by region
const size = (n) => n >= GB ? (n / GB).toFixed(2) + " GB" : n >= MB ? (n / MB).toFixed(2) + " MB" : (n / 1024).toFixed(1) + " KB";
// default limits in MB (940 of the free 1024); the admin can change any of them
const DEFAULTS = { drive: 5120, exchange: 300, ledger: 150, activity: 150, issues: 100, own: 100, items: 100, melas: 20, rms_staff: 10, settings: 10 };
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
function meter(label, used, limit) {
  const pct = used / limit * 100;
  return h("div", { class: "st-card" + (pct > 80 ? " warn" : "") },
    h("div", { class: "st-head" }, h("span", {}, label), h("strong", {}, pct < 0.1 && used ? "<0.1%" : pct.toFixed(1) + "%")),
    h("div", { class: "st-num" }, size(used), h("small", {}, " of " + size(limit))),
    h("progress", { max: 100, value: Math.min(100, pct), "aria-label": label }),
    h("div", { class: "muted" }, size(Math.max(limit - used, 0)) + " free"),
    pct > 80 ? h("div", { class: "status error" }, "Almost full. Export old data first, then delete it, or upgrade the plan.") : "");
}

async function drive() {
  const res = await fetch(APPS_SCRIPT_URL, { method: "POST", body: JSON.stringify({ action: "usage", idToken: await auth.currentUser.getIdToken() }) });
  const out = await res.json();
  if (!out.success) throw new Error(out.error);
  return out;
}

// Restore from an "Export all" file: only records that are missing are added, nothing is overwritten.
function restoreButton() {
  const input = h("input", { type: "file", accept: ".json,application/json", hidden: true });
  const stamp = (k, v) => (/At$/.test(k) && typeof v === "string" && /^\d{4}-\d\d-\d\dT/.test(v) ? Timestamp.fromDate(new Date(v)) : v);
  input.addEventListener("change", async () => {
    const file = input.files[0];
    input.value = "";
    if (!file) return;
    try {
      const data = JSON.parse(await file.text()), todo = [];
      for (const c of ["melas", "exchange", "own", "ledger", "items", "issues"]) {
        const have = new Set((await getDocs(collection(db, c))).docs.map((d) => d.id));
        for (const r of data[c] || []) if (r.id && !have.has(r.id)) todo.push([c, r]);
      }
      if (!todo.length) return toast("Nothing is missing. No records to restore.");
      if (!(await ask({ title: "Restore " + todo.length + " record(s)?", text: "Only missing records are added.", ok: "Restore" }))) return;
      let done = 0, failed = 0;
      for (const [c, { id, ...fields }] of todo) {
        for (const k of Object.keys(fields)) fields[k] = stamp(k, fields[k]);
        try { await setDoc(doc(db, c, id), fields); done++; } catch { failed++; }
      }
      toast(done + " restored" + (failed ? ", " + failed + " not allowed" : "") + ".", failed ? "error" : undefined);
      loadStorage();
    } catch (e) { toast("Could not restore: " + (e.code || e.message), "error"); }
  });
  return h("span", {}, btn("Restore backup", "", () => input.click()), input);
}

export async function loadStorage() {
  if (session.role !== "admin") return root.replaceChildren(h("p", { class: "muted" }, "Admin only."));
  root.replaceChildren(skeleton("cards", 4));
  try {
    const data = {};
    for (const c of Object.keys(COLS)) data[c] = (await getDocs(collection(db, c))).docs.map((d) => ({ id: d.id, ...d.data() }));
    const limits = (await getDoc(doc(db, "settings", "quota"))).data() || {};
    // rough estimate: field bytes + document overhead, doubled for indexes
    const rows = Object.entries(data).map(([c, list]) => ({ c, list, bytes: list.reduce((n, r) => n + (new TextEncoder().encode(JSON.stringify(r)).length + 32) * 2, 0) }));
    const total = rows.reduce((n, r) => n + r.bytes, 0);
    const driveBox = h("div", {}, skeleton("rows", 3));
    const what = h("input", { type: "number", min: 0, step: "any", placeholder: "e.g. 5" }), cost = h("div", { class: "muted" });
    const calc = () => { const gb = Number(what.value) || total / GB; cost.textContent = "Database storage cost for " + gb.toFixed(3) + " GB: about $" + (Math.max(gb - 1, 0) * PRICE).toFixed(2) + " per month (reads, writes and network are extra)."; };
    what.addEventListener("input", calc); calc();
    const max = (c) => limits[c] || DEFAULTS[c];
    const limitCell = (r) => {
      const input = h("input", { type: "number", min: 0, step: "any", value: max(r.c), "aria-label": "Limit in MB for " + COLS[r.c] });
      input.addEventListener("change", async () => {
        try { await setDoc(doc(db, "settings", "quota"), { [r.c]: Number(input.value) || 0 }, { merge: true }); limits[r.c] = Number(input.value) || 0; input.value = max(r.c); draw(); toast("Limit saved."); }
        catch (e) { toast("Could not save: " + (e.code || e.message), "error"); }
      });
      return input;
    };
    const list = h("div", { class: "st-list" });
    const line = (r) => {
      const pct = r.bytes / (max(r.c) * MB) * 100;
      const [cls, text] = pct > 100 ? ["rejected", "Over limit"] : pct > 80 ? ["open", "Near limit"] : ["solved", "Healthy"];
      return h("div", { class: "st-row" },
        h("div", { class: "st-head" }, h("strong", {}, COLS[r.c]), h("span", { class: "badge " + cls }, text)),
        h("progress", { max: 100, value: Math.min(100, pct), "aria-label": COLS[r.c] + " usage" }),
        h("div", { class: "muted" }, r.list.length + " records \u00b7 " + size(r.bytes) + " of " + max(r.c) + " MB"),
        h("div", { class: "st-tools" }, h("label", {}, "Limit (MB)", limitCell(r)), btn("Export CSV", "", () => csv(r.c, r.list))));
    };
    function draw() { list.replaceChildren(...[...rows].sort((a, b) => b.bytes - a.bytes).map(line)); }
    draw();
    const exportAll = () => save("rms-backup.json", JSON.stringify(data, (k, v) => v?.seconds !== undefined && v?.nanoseconds !== undefined ? new Date(v.seconds * 1000).toISOString() : v), "application/json");
    root.replaceChildren(
      h("div", { class: "st-grid" }, meter("Firebase database (estimate)", total, FREE_DB), driveBox),
      h("div", { class: "st-title" }, h("h3", {}, "Data by type"), btn("Export all (JSON)", "btn", exportAll), restoreButton()), list,
      h("div", { class: "st-card" }, h("h3", {}, "Pay as you go"), h("label", {}, "Expected database size in GB", what), cost),
      h("p", { class: "muted" }, "Daily free quota: 50,000 reads, 20,000 writes, 20,000 deletes. Exact usage is shown in Firebase Console > Usage."));
    drive().then((d) => {
      const photos = h("div"), input = h("input", { type: "number", min: 1, step: "any", value: limits.drive || DEFAULTS.drive });
      const drawPhotos = () => photos.replaceChildren(meter("RMS photos (" + d.files + " files)", d.folder, (limits.drive || DEFAULTS.drive) * MB));
      input.addEventListener("change", async () => {
        try { const n = Number(input.value) || 0; await setDoc(doc(db, "settings", "quota"), { drive: n }, { merge: true }); limits.drive = n; input.value = n || DEFAULTS.drive; drawPhotos(); toast("Limit saved."); }
        catch (e) { toast("Could not save: " + (e.code || e.message), "error"); }
      });
      drawPhotos();
      driveBox.replaceChildren(meter("Google Drive (whole account)", d.used, d.limit), photos, h("div", { class: "st-card st-tools" }, h("label", {}, "Photos limit (MB)", input)));
    })
      .catch((e) => driveBox.replaceChildren(h("p", { class: "status error" }, "Drive usage not available: " + e.message)));
  } catch (e) { root.replaceChildren(h("p", { class: "status error" }, "Could not load: " + (e.code || e.message))); }
}

const nav = document.getElementById("nav-storage"), who = document.getElementById("who");
new MutationObserver(() => {
  nav.hidden = !who.textContent.includes("(Admin)");
  document.documentElement.classList.toggle("is-admin", !nav.hidden); // shows the import buttons
}).observe(who, { childList: true });

const PAGES = { exchange: ["exchange-root", "secExchange"], own: ["own-root", ""], ledger: ["ledger-root", "secLedger"] };
function openImport(kind) {
  if (!canWrite(kind)) return toast("Your role cannot import here.", "error");
  const sec = PAGES[kind][1];
  const mela = sec ? document.querySelector('#drawer [data-sec="' + sec + '"]').dataset.place || "" : "";
  document.dispatchEvent(new CustomEvent("rms-import", { detail: { kind, mela } }));
}
document.addEventListener("rms-page-import", (e) => openImport(e.detail));
document.addEventListener("rms-export", (e) => csv(e.detail.col, e.detail.rows));
