// Our own alerts, confirms and toasts instead of the browser's plain boxes
const el = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls || "", textContent: text || "" });

export function toast(text, type = "ok") {
  document.getElementById("toast")?.remove();
  const t = el("div", type);
  t.id = "toast";
  t.setAttribute("role", type === "error" ? "alert" : "status");
  t.append(el("span", "toast-ico", type === "error" ? "!" : "\u2713"), el("span", "", text));
  document.body.append(t);
  setTimeout(() => t.remove(), type === "error" ? 5000 : 2800);
}

// Resolves to true/false, or with input: the typed text/null
export function ask({ title, text = "", ok = "OK", danger = false, input = false }) {
  return new Promise((done) => {
    const back = el("div"), box = el("div", "dlg" + (danger ? " danger" : "")), acts = el("div", "dlg-acts");
    back.id = "dialog";
    box.setAttribute("role", "alertdialog");
    box.setAttribute("aria-modal", "true");
    box.setAttribute("aria-label", title);
    const field = input ? Object.assign(el("textarea"), { maxLength: 300, placeholder: "Write here (optional)" }) : null;
    const no = Object.assign(el("button", "", "Cancel"), { type: "button" });
    const yes = Object.assign(el("button", "yes", ok), { type: "button" });
    const close = (value) => { back.remove(); document.removeEventListener("keydown", key); done(value); };
    const key = (e) => { if (e.key === "Escape") close(input ? null : false); };
    no.onclick = () => close(input ? null : false);
    yes.onclick = () => close(input ? field.value : true);
    back.onclick = (e) => { if (e.target === back) no.onclick(); };
    acts.append(no, yes);
    box.append(el("div", "dlg-ico", danger ? "!" : "?"), el("h3", "", title), el("p", "", text), ...(field ? [field] : []), acts);
    back.append(box);
    document.body.append(back);
    document.addEventListener("keydown", key);
    (field || (danger ? no : yes)).focus();
  });
}
