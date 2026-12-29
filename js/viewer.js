// In-app viewer for photos and PDFs: fixed area, zoom, print, download
import { fetchPhoto } from "./photo.js";
import { session } from "./ui.js";
import { toast } from "./dialog.js";

const PDFJS = "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/";
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const script = (src) => new Promise((ok, fail) => {
  const s = el("script", { src, onload: ok, onerror: () => { s.remove(); fail(new Error("Could not load the PDF tool. Check the internet.")); } });
  document.head.append(s);
});

const ICONS = {
  "Zoom out": "M11 4a7 7 0 100 14 7 7 0 000-14zM20 20l-4-4M8 11h6", "Zoom in": "M11 4a7 7 0 100 14 7 7 0 000-14zM20 20l-4-4M8 11h6M11 8v6",
  Fit: "M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5", Rotate: "M20 12a8 8 0 11-3-6.2M20 4v5h-5", Print: "M7 9V3h10v6M7 17H4V9h16v8h-3M7 14h10v7H7z",
  Download: "M12 3v12M7 10l5 5 5-5M4 21h16", Close: "M6 6l12 12M18 6L6 18"
};
// a button with a drawn icon and, when wanted, its name under or beside it
function action(label, fn, { text = label, cls = "" } = {}) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"), path = document.createElementNS(svg.namespaceURI, "path");
  Object.entries({ viewBox: "0 0 24 24", width: 22, height: 22, fill: "none", stroke: "currentColor", "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round" }).forEach(([k, v]) => svg.setAttribute(k, v));
  path.setAttribute("d", ICONS[label]);
  svg.append(path);
  return el("button", { type: "button", title: label, ariaLabel: label, className: cls, onclick: fn }, svg, ...(text ? [el("em", { textContent: text })] : []));
}

const reachable = async (url) => {
  const stop = new AbortController(), t = setTimeout(() => stop.abort(), 7000);
  try { await fetch(url + "?t=" + Date.now(), { mode: "no-cors", cache: "no-store", signal: stop.signal }); return true; }
  catch (e) { return false; }
  finally { clearTimeout(t); }
};
async function why(err) {
  const m = String(err?.message || "");
  if (/TRASHED/.test(m)) return ["File is in Drive Trash", "Ask the admin to restore it within 30 days."];
  if (/NOT_FOUND/.test(m)) return ["File deleted from Drive", "Edit the record and upload it again."];
  if (/Unauthorized/.test(m)) return ["No permission", "Log out, log in again, or tell the admin."];
  if (!navigator.onLine || !(await reachable("https://www.gstatic.com/generate_204"))) return ["No internet", "Turn on mobile data or Wi-Fi, then press Retry."];
  if (!(await reachable("https://drive.google.com/favicon.ico"))) return ["Google Drive is not reachable", "Try again after a while."];
  return ["File problem", "Internet and Drive work, but this file did not open. " + (session.role === "admin" ? "Check the file in Drive." : "Please tell the admin.")];
}

// opts.more: further image pages. opts.download: replaces the single-image download.
export function openViewer(url, name = "Photo", mime = "image/jpeg", opts = {}) {
  document.getElementById("lightbox")?.remove();
  let zoom = 1, src = "", pinch = 0, attempt = 0;
  const page = el("div", { className: "vw-page" });
  const stage = el("div", { className: "vw-stage" }, page);
  const level = el("span", { textContent: "100%" });
  const setZoom = (z) => { zoom = Math.min(5, Math.max(0.5, z)); page.style.width = zoom * 100 + "%"; level.textContent = Math.round(zoom * 100) + "%"; };
  const tool = (text, fn, title = text) => el("button", { type: "button", textContent: text, onclick: fn, title, ariaLabel: title });
  const printBtn = action("Print", print, { cls: "main" }), saveBtn = action("Download", opts.download || download, { cls: "main" });
  // turns every page a quarter, so a wide page can fill a tall phone screen
  const turnBtn = action("Rotate", () => {
    page.replaceChildren(...[...page.children].map((n) => {
      const w = n.naturalWidth || n.width, ht = n.naturalHeight || n.height;
      const c = el("canvas", { width: ht, height: w }), g = c.getContext("2d");
      g.translate(ht, 0); g.rotate(Math.PI / 2); g.drawImage(n, 0, 0, w, ht);
      return c;
    }));
    setZoom(1);
  });
  const close = () => { attempt++; document.removeEventListener("keydown", key); box.remove(); };
  const key = (e) => e.key === "Escape" && close();
  const kind = mime === "application/pdf" ? "PDF" : mime.startsWith("image/") ? "Photo" : "File";
  const info = el("small", { textContent: kind });
  const count = el("span", { className: "vw-count" });
  const fitBtn = action("Fit", () => setZoom(1));
  const card = el("div", { className: "vw-card" },
    el("div", { className: "vw-top" }, el("div", { className: "vw-name" }, el("strong", { textContent: name }), info), saveBtn, action("Close", close, { text: "", cls: "shut" })),
    el("div", { className: "vw-frame" },
      el("div", { className: "vw-status" }, count, level),
      stage),
    el("div", { className: "vw-bar" }, action("Zoom out", () => setZoom(zoom - 0.25)), action("Zoom in", () => setZoom(zoom + 0.25)), fitBtn, turnBtn, printBtn));
  const box = el("div", { id: "lightbox", onclick: (e) => e.target === box && close() }, card);
  // "page 2 / 5" follows the scrolling
  const pageNow = () => {
    const pages = [...page.children].filter((n) => /^(IMG|CANVAS)$/.test(n.tagName));
    const middle = stage.getBoundingClientRect().top + stage.clientHeight / 2;
    const at = pages.findIndex((n) => n.getBoundingClientRect().bottom >= middle);
    count.textContent = pages.length ? (at < 0 ? pages.length : at + 1) + " / " + pages.length : "";
  };
  stage.addEventListener("scroll", pageNow, { passive: true });
  new MutationObserver(pageNow).observe(page, { childList: true });
  box.setAttribute("role", "dialog");
  const distance = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  stage.addEventListener("touchstart", (e) => { if (e.touches.length === 2) pinch = distance(e.touches) / zoom; }, { passive: true });
  stage.addEventListener("touchmove", (e) => { if (e.touches.length === 2 && pinch) { e.preventDefault(); setZoom(distance(e.touches) / pinch); } }, { passive: false });
  stage.addEventListener("touchend", () => (pinch = 0), { passive: true });
  stage.addEventListener("dblclick", () => setZoom(zoom > 1 ? 1 : 2.5));

  const wait = (text) => page.replaceChildren(el("div", { className: "vw-msg" }, el("span", { className: "spin" }), el("p", { textContent: text })));
  async function load() {
    const mine = ++attempt;
    setZoom(1);
    printBtn.disabled = saveBtn.disabled = turnBtn.disabled = true;
    wait("Loading...");
    const slow = setTimeout(() => mine === attempt && wait("Still loading, the network is slow..."), 8000);
    try {
      const got = await fetchPhoto(url);
      if (mine !== attempt) return;
      src = got;
      if (src.startsWith("data:")) info.textContent = kind + " \u00b7 " + ((src.length - src.indexOf(",")) * 0.75 / 1024).toFixed(1) + " KB";
      saveBtn.disabled = false;
      if (mime.startsWith("image/")) {
        const img = el("img", { alt: name });
        img.dataset.tried = src; // already resolved
        await new Promise((ok, fail) => { img.onload = ok; img.onerror = fail; img.src = src; });
        if (mine !== attempt) return;
        page.replaceChildren(img, ...(opts.more || []).map((u, i) => el("img", { alt: name + " page " + (i + 2), src: u })));
        printBtn.disabled = turnBtn.disabled = false;
      } else if (mime === "application/pdf") {
        if (!window.pdfjsLib) await script(PDFJS + "pdf.min.js");
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS + "pdf.worker.min.js";
        const pdf = await window.pdfjsLib.getDocument({ data: await (await fetch(src)).arrayBuffer(), isEvalSupported: false }).promise;
        const pages = [];
        for (let i = 1; i <= Math.min(pdf.numPages, 20); i++) {
          const p = await pdf.getPage(i), view = p.getViewport({ scale: 2 });
          const canvas = el("canvas", { width: view.width, height: view.height });
          await p.render({ canvasContext: canvas.getContext("2d"), viewport: view }).promise;
          if (mine !== attempt) return;
          pages.push(canvas);
          page.replaceChildren(...pages);
        }
        if (pdf.numPages > 20) toast("Showing the first 20 pages. Download to see all.");
        printBtn.disabled = turnBtn.disabled = false;
      } else {
        page.replaceChildren(el("div", { className: "vw-msg" }, el("p", { textContent: "This type cannot be shown here. Press Download to open it." })));
      }
    } catch (err) {
      if (mine !== attempt) return;
      const [title, text] = await why(err);
      if (mine !== attempt) return;
      page.replaceChildren(el("div", { className: "vw-msg" }, el("h3", { textContent: title }), el("p", { textContent: text }), tool("Retry", load)));
    } finally { clearTimeout(slow); }
  }
  function print() {
    const area = el("div", { id: "printArea" }, ...[...page.children].map((n) => el("img", { src: n.tagName === "CANVAS" ? n.toDataURL("image/jpeg", 0.9) : n.src })));
    document.body.append(area);
    document.body.classList.add("viewer-print");
    addEventListener("afterprint", () => { document.body.classList.remove("viewer-print"); area.remove(); }, { once: true });
    Promise.all([...area.children].map((i) => i.decode().catch(() => {}))).then(() => window.print());
  }
  async function download() {
    try {
      const blob = await (await fetch(src)).blob();
      const file = /\.\w{2,5}$/.test(name) ? name : name + ".jpg";
      const a = el("a", { href: URL.createObjectURL(blob), download: file });
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      toast("Download started.");
    } catch (e) { window.open(src, "_blank", "noopener"); }
  }
  document.addEventListener("keydown", key);
  document.body.append(box);
  load();
}
