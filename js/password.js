// Every password box gets a show / hide eye
const OPEN = "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6z";
const SHUT = "M3 3l18 18M10.6 5.1A10 10 0 0122 12a17 17 0 01-3 3.6M6.6 6.6A17 17 0 002 12s4 7 10 7a10 10 0 004.4-1M9.9 9.9a3 3 0 004.2 4.2";

function addEye(input) {
  if (input.dataset.eye) return;
  input.dataset.eye = "1";
  const wrap = document.createElement("span"), eye = document.createElement("button");
  wrap.className = "pw";
  eye.type = "button";
  eye.className = "pw-eye";
  const paint = (shown) => {
    input.type = shown ? "text" : "password";
    eye.title = shown ? "Hide password" : "Show password";
    eye.setAttribute("aria-label", eye.title);
    eye.setAttribute("aria-pressed", shown);
    eye.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="' + (shown ? SHUT : OPEN) + '"/></svg>';
  };
  input.replaceWith(wrap);
  wrap.append(input, eye);
  paint(false);
  eye.addEventListener("click", () => paint(input.type === "password"));
  input.form?.addEventListener("reset", () => paint(false)); // a closed form never keeps a password readable
}
const scan = (root) => root.querySelectorAll('input[type="password"]').forEach(addEye);
scan(document);
new MutationObserver((list) => list.forEach((m) => m.addedNodes.forEach((n) => n.nodeType === 1 && scan(n.parentNode || n)))).observe(document.body, { childList: true, subtree: true });
