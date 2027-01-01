import { openViewer } from "./viewer.js";
import { toast } from "./dialog.js";
export const $ = (id) => document.getElementById(id);
export function setMsg(el, text, type) {
  if (type === "ok" && text) { toast(text); text = ""; }
  el.hidden = !text;
  el.textContent = text || "";
  el.className = "status " + (type || "");
}
export const money = (n) => "Rs. " + Number(n || 0).toLocaleString();
/** Safe element builder: h("div", {class:"x", onclick:fn}, "text", childEl, [more]) */
export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  kids.flat().forEach((c) => el.append(c instanceof Node ? c : document.createTextNode(String(c))));
  return el;
}
export const btn = (label, cls, onclick) => h("button", { type: "button", class: cls || "", onclick }, label);
/** Filled in after login: role is "admin" | "staff"; root is true for the main admin. */
export const session = { role: null, root: false };

export const ROLES = { admin: "Admin", showroom: "Showroom", recondition: "Recondition", viewer: "Viewer" };
const WRITE = { items: ["admin", "showroom", "recondition"], exchange: ["admin", "showroom"], ledger: ["admin", "showroom"], issues: ["admin", "recondition"], own: ["admin", "recondition"], "import-undo": ["admin"], melas: ["admin", "showroom"] };
export const canWrite = (col) => WRITE[col].includes(session.role);
// whoever keeps a list may also delete from it (complaints have their own rules)
export const canDelete = (col) => col !== "issues" && canWrite(col);
export const canSee = () => true; // every role can view; canWrite() limits add / edit / delete

// Tap any photo to see it large
document.addEventListener("click", (e) => {
  const img = e.target.closest(".card img, .row img, img.preview, #preview");
  if (img) showPhoto(img.src);
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape") document.getElementById("lightbox")?.remove(); });

// ---- Icons, Excel-style table, 3-dot menu ----
const PATHS = {
  secDashboard: "M3 3h8v8H3zM13 3h8v5h-8zM13 10h8v11h-8zM3 13h8v8H3z", secStock: "M3 8l9-5 9 5v8l-9 5-9-5zM3 8l9 5 9-5M12 13v8",
  secOwn: "M5 14a3 3 0 100 6 3 3 0 000-6zM19 14a3 3 0 100 6 3 3 0 000-6zM5 17l4-7h7l3 7M9 10l3 7h3M14 5h3l1 5",
  secExchange: "M4 7h14l-4-4M20 17H6l4 4", secLedger: "M5 3h14v18H5zM9 8h6M9 12h6M9 16h4", secIssues: "M4 5h16v11H9l-5 4zM12 8v3M12 13v.5",
  secFollow: "M5 5h14v15H5zM5 10h14M9 3v4M15 3v4", secReports: "M12 3v12M7 10l5 5 5-5M4 20h16", secActivity: "M12 7v5l3 2M12 3a9 9 0 100 18 9 9 0 000-18z", secImport: "M12 16V4M7 9l5-5 5 5M4 20h16", secMela: "M5 21V4M5 4h13l-3 4 3 4H5", secTeam: "M9 11a4 4 0 100-8 4 4 0 000 8zM2 21c0-8 14-8 14 0M17 4a4 4 0 010 7M18 15c3 1 4 3 4 6"
};
export function icon(name, size = 18) {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"), p = document.createElementNS(s.namespaceURI, "path");
  Object.entries({ viewBox: "0 0 24 24", width: size, height: size, fill: "none", stroke: "currentColor", "stroke-width": 1.8, "stroke-linecap": "round", "stroke-linejoin": "round", class: "ico" }).forEach(([k, v]) => s.setAttribute(k, v));
  p.setAttribute("d", PATHS[name] || PATHS.secStock); s.append(p); return s;
}
export const showPhoto = (url, name, mime) => openViewer(url, name, mime);
const closeMenu = () => document.getElementById("menu")?.remove();
document.addEventListener("click", (e) => { if (!e.target.closest(".dots")) closeMenu(); });
document.addEventListener("scroll", closeMenu, true);
export function openMenu(at, acts) {
  closeMenu();
  const m = h("div", { id: "menu" }, acts.map(([l, fn, danger]) => h("button", { type: "button", class: danger ? "danger" : "", onclick: fn }, l)));
  document.body.append(m);
  const r = at.getBoundingClientRect();
  m.style.left = Math.max(8, r.right - m.offsetWidth) + "px";
  m.style.top = Math.min(r.bottom + 4, innerHeight - m.offsetHeight - 8) + "px";
}
// friendly empty screen: icon, what is missing, what to do next
const HINTS = {
  secExchange: "Tap Add to record an exchange bike.",
  secLedger: "Payments and exchange amounts will appear here. Mela money is in Mela Ledger.",
  secStock: "Exchange and own bikes that are not sold appear here.",
  secOwn: "Tap Add to record a bike bought directly.",
  secFollow: "All caught up. Nothing to follow up.",
  secIssues: "No trouble reported. Tap Add to raise one.",
  secMela: "Create a mela from the menu to start.",
  secReports: "Records will appear here once data is added."
};
export function emptyState(iconName, title, hint = HINTS[iconName], action) {
  if (/matches your search/.test(title)) hint = "Try another name, mobile or bike number.";
  if (/sold/.test(title)) hint = "Bikes marked as sold appear here with their profit.";
  return h("div", { class: "empty empty-state" }, h("div", { class: "empty-ring" }, icon(iconName, 40)),
    h("strong", {}, title.replace(/\.$/, "")), hint ? h("p", {}, hint) : "", action || "");
}
export function table(cols, rows, actions, iconName, empty) {
  if (!rows.length) return emptyState(iconName, empty);
  return h("div", { class: "xl" }, h("table", {},
    h("thead", {}, h("tr", {}, ["S.N", ...cols.map((c) => c[0]), ...(actions ? ["Actions"] : [])].map((t) => h("th", {}, t)))),
    h("tbody", {}, rows.map((row, i) => {
      const acts = actions ? actions(row) : [];
      return h("tr", {}, h("td", {}, i + 1), cols.map(([t, fn]) => h("td", { "data-label": t }, fn(row) || "-")),
        actions ? h("td", { class: "td-act" }, h("span", { class: "quick" }, cols.length > 4 ? h("button", { type: "button", class: "more", "aria-expanded": "false", onclick: (e) => {
          const open = e.currentTarget.closest("tr").classList.toggle("open");
          e.currentTarget.textContent = open ? "Less" : "More";
          e.currentTarget.setAttribute("aria-expanded", open);
        } }, "More") : ""), acts.length ? h("button", { type: "button", class: "dots", title: "Actions", onclick: (e) => openMenu(e.currentTarget, acts) }, "\u22ee") : "") : []);
    }))));
}

// Grey shimmer placeholders while data is on the way ("cards" for the dashboard, otherwise table rows)
export function skeleton(kind = "rows", n = kind === "cards" ? 6 : 4) {
  return h("div", { class: "sk-wrap sk-" + kind, role: "status", "aria-label": "Loading" },
    Array.from({ length: n }, () => h("div", { class: "sk" })));
}

// How money was paid. "Others" opens a box to write what it was.
export const PAY_METHODS = ["Cash", "Bank", "Cheque", "QR Transfer", "IPS Deposit", "Others"];
export function payMethod() {
  const select = h("select", {}, PAY_METHODS.map((m) => h("option", { value: m }, m)));
  const other = h("input", { type: "text", maxlength: 80, placeholder: "e.g. bike adjustment" });
  const label = h("label", { class: "pay-other", hidden: true }, "Remarks: what is it? *", other);
  const sync = () => {
    label.hidden = select.value !== "Others";
    other.required = !label.hidden;
    if (label.hidden) other.value = "";
  };
  select.addEventListener("change", () => { sync(); if (!label.hidden) other.focus(); });
  return { select, label, sync, text: () => (select.value === "Others" ? "Others: " + other.value.trim() : select.value) };
}

// Progress card with a percentage, how many are done and how many are left.
export function progressCard(title, note) {
  const percent = h("b", { class: "del-percent" }, "0%"), bar = h("progress", { max: 100, value: 0, "aria-label": title });
  const left = h("p", {}, "Please wait...");
  const box = h("div", { class: "load-back del-back work", role: "status" }, h("div", { class: "load-card del-card" }, h("strong", {}, title), percent, bar, left, h("small", {}, note)));
  document.body.append(box);
  return {
    // done may be a fraction (2.5 = third item half way); waits so the screen can draw
    set: (done, total) => {
      const p = Math.round((done / total) * 100), whole = Math.floor(done);
      bar.value = p; percent.textContent = p + "%";
      left.textContent = whole + " done \u00b7 " + (total - whole) + " left";
      return new Promise((r) => setTimeout(r, 60));
    },
    close: () => box.remove()
  };
}
