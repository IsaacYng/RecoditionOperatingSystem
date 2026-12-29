// One styled dropdown for every <select> and every input with a suggestion list
let pop = null, field = null;
const close = () => { pop?.remove(); pop = field = null; };

const norm = (s) => String(s || "").toLowerCase().replace(/^bajaj/, "").replace(/[^a-z0-9]/g, "");
const modelOf = (el) => el.form?.querySelector('[data-list="dos-models"], [list="dos-models"]')?.value || "";
function options(el, term) {
  if (el.tagName === "SELECT") return [...el.options].filter((o) => !o.disabled).map((o) => [o.value, o.textContent]);
  const q = term.trim().toLowerCase();
  const model = el.dataset.list === "dos-chassis" ? norm(modelOf(el)) : "";
  if (el.dataset.list === "dos-chassis" && el.form && !model) return [];
  return [...(document.getElementById(el.dataset.list)?.options || [])].filter((o) => !model || norm(o.dataset.model) === model).map((o) => [o.value, o.value, o.label !== o.value ? o.label : ""])
    .filter((o) => !q || (o[1] + " " + (o[2] || "")).toLowerCase().includes(q)).slice(0, 60);
}
function place() {
  if (!pop) return;
  const r = field.getBoundingClientRect(), vh = window.visualViewport?.height || innerHeight;
  const below = vh - r.bottom - 12, above = r.top - 12, up = below < 180 && above > below;
  Object.assign(pop.style, { left: r.left + "px", width: r.width + "px", maxHeight: Math.max(Math.min(up ? above : below, 300), 120) + "px",
    top: up ? "auto" : r.bottom + 4 + "px", bottom: up ? innerHeight - r.top + 4 + "px" : "auto" });
}
function open(el, term = "") {
  const items = options(el, term);
  close();
  const chassis = el.dataset.list === "dos-chassis";
  const none = chassis && !items.length && (!term || !modelOf(el));
  if ((!items.length && !none) || el.disabled) return;
  field = el;
  pop = document.createElement("div");
  pop.id = "dd";
  pop.addEventListener("mousedown", (e) => e.preventDefault()); // keep the keyboard and focus
  if (none) pop.append(Object.assign(document.createElement("small"), { textContent: modelOf(el) ? "No DOS chassis for this model. You can type it." : "Choose the new bike model first." }));
  items.forEach(([value, label, sub]) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    if (sub) b.append(Object.assign(document.createElement("small"), { textContent: sub }));
    if (value === el.value) b.className = "on";
    b.onclick = () => {
      el.value = value;
      close();
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      close();
    };
    pop.append(b);
  });
  document.body.append(pop);
  place();
}
// Swap the browser's own suggestion popup for ours
function adopt(el) {
  if (el?.matches?.("input[list]")) { el.dataset.list = el.getAttribute("list"); el.removeAttribute("list"); el.autocomplete = "off"; }
  return el?.matches?.("input[data-list]");
}
document.addEventListener("focusin", (e) => { if (adopt(e.target)) open(e.target, e.target.value); else if (e.target !== field) close(); });
document.addEventListener("input", (e) => { if (e.isTrusted && adopt(e.target)) open(e.target, e.target.value); });
document.addEventListener("mousedown", (e) => {
  const sel = e.target.closest("select");
  if (sel) { e.preventDefault(); if (field === sel) close(); else { sel.focus(); open(sel); } return; }
  if (field && e.target !== field && !e.target.closest("#dd")) close();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" || e.key === "Tab") close();
  else if (e.target.matches("select") && ["Enter", " ", "ArrowDown"].includes(e.key)) { e.preventDefault(); open(e.target); }
});
document.addEventListener("scroll", (e) => { if (e.target !== pop) place(); }, true);
window.visualViewport?.addEventListener("resize", place);
