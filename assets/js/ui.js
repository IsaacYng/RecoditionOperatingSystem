export const $ = (id) => document.getElementById(id);
export function setMsg(el, text, type) {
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
const WRITE = { items: ["admin", "recondition"], exchange: ["admin", "showroom"], ledger: ["admin", "showroom"], issues: ["admin", "recondition"] };
export const canWrite = (col) => WRITE[col].includes(session.role);
export const canSee = (sec) => sec === "secTeam" ? session.role === "admin"
  : sec === "secStock" ? session.role !== "showroom"
  : sec === "secLedger" ? session.role !== "recondition" : true;
