// Splits a long form (sections marked with h4) into three steps.
import { h, btn } from "./ui.js";

const NAMES = ["Customer", "Old bike", "Money & blue book"];
const stepOf = (title) => (/blue ?book|amount|valuation|money|payment|owner|note|other|tax/i.test(title) ? 2 : /old/i.test(title) ? 1 : 0);

export function makeSteps(form) {
  if (form.querySelectorAll(":scope > h4").length < 3) return;
  let now = 0, at = 0;
  const parts = [];
  for (const el of [...form.children].slice(1)) {
    if (el.tagName === "H4") at = stepOf(el.textContent);
    if (el.matches(".scan")) at = 2;
    if (el.matches(".cf-save")) continue;
    if (el.matches(".cf-xl")) parts.push([el, 0]);
    else if (el.matches("h4, label, .scan")) parts.push([el, at]);
  }
  const dots = NAMES.map((n, i) => h("button", { type: "button", onclick: () => (i < now || valid()) && show(i) }, h("b", {}, i + 1), n));
  const back = btn("Back", "", () => show(now - 1)), next = btn("Next", "st-next", () => valid() && show(now + 1));
  form.children[0].after(h("div", { class: "steps" }, dots));
  const save = form.querySelector(":scope > .cf-save");
  form.append(h("div", { class: "step-bar" }, back, next, save));
  function valid() {
    const bad = parts.filter(([, s]) => s === now).flatMap(([el]) => [...el.querySelectorAll("input, select, textarea")]).find((f) => !f.checkValidity());
    bad?.reportValidity();
    return !bad;
  }
  // a field left alone on its row takes the full width
  function widen() {
    let run = [];
    for (const el of [...form.children, null]) {
      if (el?.tagName === "LABEL" && !el.querySelector("textarea, input[type=file]")) { el.classList.remove("wide"); if (!el.hidden && !el.classList.contains("step-off")) run.push(el); continue; }
      if (el && (el.hidden || el.classList.contains("step-off"))) continue;
      if (run.length % 2) run.at(-1).classList.add("wide");
      run = [];
    }
  }
  form.addEventListener("change", () => queueMicrotask(widen));
  function show(i) {
    now = i;
    parts.forEach(([el, s]) => el.classList.toggle("step-off", s !== now));
    dots.forEach((d, k) => d.classList.toggle("on", k === now));
    back.hidden = now === 0; next.hidden = now === 2;
    save.hidden = now !== 2;
    widen();
    form.scrollTop = 0;
  }
  // a required field on another step must never block saving silently
  form.addEventListener("invalid", (e) => { const p = parts.find(([el]) => el.contains(e.target)); if (p && p[1] !== now) { show(p[1]); e.target.focus(); } }, true);
  new MutationObserver(() => !form.hidden && show(0)).observe(form, { attributes: true, attributeFilter: ["hidden"] });
  show(0);
}
