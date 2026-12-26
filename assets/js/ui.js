import { fetchPhoto } from "./photo.js";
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
const WRITE = { items: ["admin", "recondition"], exchange: ["admin", "showroom"], ledger: ["admin", "showroom"], issues: ["admin", "recondition"], own: ["admin", "recondition"] };
export const canWrite = (col) => WRITE[col].includes(session.role);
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
  secFollow: "M5 5h14v15H5zM5 10h14M9 3v4M15 3v4", secReports: "M12 3v12M7 10l5 5 5-5M4 20h16", secTeam: "M9 11a4 4 0 100-8 4 4 0 000 8zM2 21c0-8 14-8 14 0M17 4a4 4 0 010 7M18 15c3 1 4 3 4 6"
};
export function icon(name, size = 18) {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"), p = document.createElementNS(s.namespaceURI, "path");
  Object.entries({ viewBox: "0 0 24 24", width: size, height: size, fill: "none", stroke: "currentColor", "stroke-width": 1.8, "stroke-linecap": "round", "stroke-linejoin": "round", class: "ico" }).forEach(([k, v]) => s.setAttribute(k, v));
  p.setAttribute("d", PATHS[name] || PATHS.secStock); s.append(p); return s;
}
// Why did a photo fail? The browser gives no reason, so check the internet and Drive separately
const reachable = async (url) => {
  const stop = new AbortController(), t = setTimeout(() => stop.abort(), 7000);
  try { await fetch(url + "?t=" + Date.now(), { mode: "no-cors", cache: "no-store", signal: stop.signal }); return true; }
  catch (e) { return false; }
  finally { clearTimeout(t); }
};
async function diagnose() {
  if (!navigator.onLine || !(await reachable("https://www.gstatic.com/generate_204")))
    return ["No internet", "Turn on mobile data or Wi-Fi, then press Retry."];
  if (!(await reachable("https://drive.google.com/favicon.ico")))
    return ["Google Drive is not reachable", "The internet works but Drive does not open. Try again after a while."];
  return ["Photo file problem", "Internet and Drive are working. The photo may be deleted from Drive, or its sharing is turned off. " + (session.role === "admin" ? "Press Check in Drive to see which." : "Please tell the admin.")];
}

export function showPhoto(url) {
  document.getElementById("lightbox")?.remove();
  const id = (url.match(/(?:[?&]id=|\/d\/)([\w-]{20,})/) || [])[1];
  const info = h("div", { class: "lb-load", role: "status" });
  const img = h("img", { alt: "Photo" });
  const box = h("div", { id: "lightbox", onclick: (e) => e.target === box && box.remove() }, info, img,
    h("button", { type: "button", class: "lb-close", onclick: () => box.remove() }, "Close"));
  let slow, attempt = 0;
  const show = (...kids) => info.replaceChildren(...kids);
  const problem = (title, text) => show(h("h3", {}, title), h("p", {}, text),
    h("div", { class: "lb-acts" }, h("button", { type: "button", onclick: load }, "Retry"),
      id && session.role === "admin" ? h("a", { href: "https://drive.google.com/file/d/" + id + "/view", target: "_blank", rel: "noopener" }, "Check in Drive") : ""));
  function load() {
    clearTimeout(slow);
    const mine = ++attempt;
    info.hidden = false; img.hidden = true;
    show(h("span", { class: "spin" }), h("p", {}, "Loading photo..."));
    img.onload = () => { clearTimeout(slow); info.hidden = true; img.hidden = false; };
    img.onerror = async () => {
      clearTimeout(slow);
      show(h("span", { class: "spin" }), h("p", {}, "Finding the problem..."));
      const why = await diagnose();
      if (mine === attempt) problem(...why);
    };
    slow = setTimeout(() => problem("Slow internet", "The photo is still loading. Wait a little, or press Retry."), 15000);
    fetchPhoto(url).then((src) => {
      if (mine !== attempt) return;
      img.dataset.tried = src; // already resolved, the observer must not fetch it again
      img.src = attempt > 1 && src === url ? url + (url.includes("?") ? "&" : "?") + "retry=" + attempt : src;
    }).catch(async (err) => {
      clearTimeout(slow);
      if (mine !== attempt) return;
      if (/TRASHED/.test(err.message)) return problem("Photo is in Drive Trash", "Ask the admin to restore it within 30 days.");
      if (/NOT_FOUND/.test(err.message)) return problem("Photo deleted from Drive", "Edit the record and upload the photo again.");
      if (/Unauthorized/.test(err.message)) return problem("No permission", "Log out, log in again, or tell the admin.");
      problem(...(await diagnose()));
    });
  }
  document.body.append(box);
  load();
}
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
export function table(cols, rows, actions, iconName, empty) {
  if (!rows.length) return h("div", { class: "empty" }, icon(iconName, 56), h("div", {}, empty));
  return h("div", { class: "xl" }, h("table", {},
    h("thead", {}, h("tr", {}, ["S.N", ...cols.map((c) => c[0]), ...(actions ? ["Actions"] : [])].map((t) => h("th", {}, t)))),
    h("tbody", {}, rows.map((row, i) => {
      const acts = actions ? actions(row) : [];
      return h("tr", {}, h("td", {}, i + 1), cols.map(([, fn]) => h("td", {}, fn(row) || "-")),
        actions ? h("td", {}, acts.length ? h("button", { type: "button", class: "dots", title: "Actions", onclick: (e) => openMenu(e.currentTarget, acts) }, "\u22ee") : "") : []);
    }))));
}

// Grey shimmer placeholders while data is on the way ("cards" for the dashboard, otherwise table rows)
export function skeleton(kind = "rows", n = kind === "cards" ? 6 : 4) {
  return h("div", { class: "sk-wrap sk-" + kind, role: "status", "aria-label": "Loading" },
    Array.from({ length: n }, () => h("div", { class: "sk" })));
}
