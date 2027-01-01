// Camera scan of a blue book: pages -> one PDF (built here, no library).
import { progressCard, h, btn } from "./ui.js";
import { fetchPhoto } from "./photo.js";
import { openViewer } from "./viewer.js";
import { fromHeic } from "./drive-upload.js";
import { editPage } from "./edit.js";
import { autoCrop, findCorners } from "./crop.js";
import { toast } from "./dialog.js";
import { auth } from "./firebase.js";
import { APPS_SCRIPT_URL } from "./config.js";

/** pages: [{ bytes: Uint8Array (JPEG), w, h }] -> PDF Blob, one A4 page per photo */
export function buildPdf(pages) {
  const enc = new TextEncoder(), parts = [], offsets = [];
  let size = 0;
  const put = (x) => { const b = typeof x === "string" ? enc.encode(x) : x; parts.push(b); size += b.length; };
  const obj = (n, ...body) => { offsets[n] = size; put(n + " 0 obj\n"); body.forEach(put); put("\nendobj\n"); };
  put("%PDF-1.4\n");
  obj(1, "<</Type/Catalog/Pages 2 0 R>>");
  obj(2, "<</Type/Pages/Count " + pages.length + "/Kids[" + pages.map((_, i) => 3 + i * 3 + " 0 R").join(" ") + "]>>");
  pages.forEach((p, i) => {
    const n = 3 + i * 3, scale = Math.min(575 / p.w, 822 / p.h), w = p.w * scale, ht = p.h * scale;
    const draw = "q " + w.toFixed(2) + " 0 0 " + ht.toFixed(2) + " " + ((595 - w) / 2).toFixed(2) + " " + ((842 - ht) / 2).toFixed(2) + " cm /I Do Q";
    obj(n, "<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</XObject<</I " + (n + 2) + " 0 R>>>>/Contents " + (n + 1) + " 0 R>>");
    obj(n + 1, "<</Length " + draw.length + ">>stream\n" + draw + "\nendstream");
    obj(n + 2, "<</Type/XObject/Subtype/Image/Width " + p.w + "/Height " + p.h + "/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length " + p.bytes.length + ">>stream\n", p.bytes, "\nendstream");
  });
  const xref = size;
  put("xref\n0 " + offsets.length + "\n0000000000 65535 f \n");
  offsets.slice(1).forEach((o) => put(String(o).padStart(10, "0") + " 00000 n \n"));
  put("trailer\n<</Size " + offsets.length + "/Root 1 0 R>>\nstartxref\n" + xref + "\n%%EOF");
  return new Blob(parts, { type: "application/pdf" });
}

async function toPage(file, crop = true) {
  if (!file.size) throw new Error("the file is empty. Download the photo to the phone first");
  try { return await readPage(file, crop); }
  catch (e) {
    // the browser cannot show it (HEIC and similar): convert to JPEG, then try again
    let jpeg;
    try { jpeg = await fromHeic(file); } catch { throw e; }
    return readPage(jpeg, crop);
  }
}
async function readPage(file, crop) {
  const img = new Image();
  await new Promise((ok, fail) => {
    const timer = setTimeout(() => fail(new Error("the photo took too long to open")), 15000);
    img.onload = () => { clearTimeout(timer); ok(); };
    img.onerror = () => { clearTimeout(timer); fail(new Error("the photo could not be opened")); };
    img.src = URL.createObjectURL(file);
  });
  const s = Math.min(1, 1600 / Math.max(img.width, img.height));
  let c = h("canvas", {});
  c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  URL.revokeObjectURL(img.src);
  await stage?.(0.4);
  let cropped = false;
  if (crop) try { const out = autoCrop(c); cropped = out !== c; c = out; } catch (e) { console.warn("Auto crop failed", e); }
  await stage?.(0.7);
  const data = c.toDataURL("image/jpeg", 0.75); // toBlob can stall in some web views
  const bytes = Uint8Array.from(atob(data.split(",")[1]), (x) => x.charCodeAt(0));
  await stage?.(0.9);
  return { bytes, w: c.width, h: c.height, url: data, cropped };
}

function download(href, name) {
  const a = h("a", { href, download: name });
  document.body.append(a); a.click(); a.remove();
}

// line icons for the camera and editor buttons
export const svg = (d) => {
  const el = document.createElement("span");
  el.className = "ci"; el.setAttribute("aria-hidden", "true");
  el.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="' + d + '"/></svg>';
  return el;
};

// Live camera (phone camera or webcam). Calls onShot(blob, crop); onShot returns the page thumbnail.
async function liveCamera(onShot, fallback) {
  let stream, track, box, facing = "environment", torch = false, crop = false, taken = 0;
  const video = h("video", { playsinline: true, autoplay: true });
  video.muted = true;
  const round = (text, label, cls, fn) => h("button", { type: "button", class: cls, "aria-label": label, onclick: fn }, text);
  const zooms = h("div", { class: "cam-zoom" }), count = h("span", { class: "cam-count", role: "status" }, "Keep the paper inside the frame");
  const flash = round(svg("M13 2 4 14h7l-1 8 9-12h-7z"), "Flash", "cam-ico", () => { torch = !torch; flash.classList.toggle("on", torch); track.applyConstraints({ advanced: [{ torch }] }).catch(() => {}); });
  const auto = round("AUTO", "Auto crop", "cam-mode", () => setMode(true));
  const manual = round("MANUAL", "No auto crop", "cam-mode on", () => setMode(false));
  const setMode = (on) => { crop = on; auto.classList.toggle("on", on); manual.classList.toggle("on", !on); };
  const done = round("Done", "Finish", "cam-done", () => close());
  const last = round("", "Done", "cam-last", () => close());
  // live outline: shows what auto crop will cut
  const outline = document.createElementNS("http://www.w3.org/2000/svg", "svg"), poly = document.createElementNS("http://www.w3.org/2000/svg", "polygon");
  outline.setAttribute("class", "cam-outline"); outline.setAttribute("preserveAspectRatio", "none"); outline.append(poly);
  const small = h("canvas", {});
  const seen = () => {
    const k = Math.max(video.clientWidth / video.videoWidth, video.clientHeight / video.videoHeight) || 1;
    const w = Math.min(video.videoWidth, video.clientWidth / k), h2 = Math.min(video.videoHeight, video.clientHeight / k);
    return [(video.videoWidth - w) / 2, (video.videoHeight - h2) / 2, w, h2];
  };
  const watch = setInterval(() => {
    if (!crop || !video.videoWidth) return poly.setAttribute("points", "");
    const [sx, sy, sw, sh] = seen(), s = 240 / Math.max(sw, sh);
    small.width = Math.round(sw * s); small.height = Math.round(sh * s);
    const x = small.getContext("2d", { willReadFrequently: true });
    x.drawImage(video, sx, sy, sw, sh, 0, 0, small.width, small.height);
    const q = findCorners(x.getImageData(0, 0, small.width, small.height).data, small.width, small.height);
    outline.setAttribute("viewBox", "0 0 " + small.width + " " + small.height);
    poly.setAttribute("points", q ? q.join(" ") : "");
    if (!taken && count.textContent !== "Saving...") count.textContent = q ? "Paper found, take the photo" : "Point at the paper";
  }, 400);
  const stop = () => stream?.getTracks().forEach((t) => t.stop());
  const close = () => { clearInterval(watch); stop(); box.remove(); };
  const start = async () => {
    stop();
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
    video.srcObject = stream;
    track = stream.getVideoTracks()[0];
    const can = track.getCapabilities?.() || {};
    torch = false; flash.classList.remove("on"); flash.hidden = !can.torch;
    zooms.replaceChildren(...(can.zoom ? [0.5, 1, 2].filter((z) => z >= can.zoom.min && z <= can.zoom.max) : []).map((z) =>
      round(z + "x", "Zoom " + z, z === 1 ? "on" : "", (e) => {
        track.applyConstraints({ advanced: [{ zoom: z }] }).catch(() => {});
        [...zooms.children].forEach((b) => b.classList.toggle("on", b === e.currentTarget));
      })));
  };
  const shutter = round("", "Take photo", "cam-shutter", () => {
    if (!video.videoWidth) return;
    const c = h("canvas", {});
    const [sx, sy, sw, sh] = seen();
    c.width = Math.round(sw); c.height = Math.round(sh);
    c.getContext("2d").drawImage(video, sx, sy, sw, sh, 0, 0, c.width, c.height);
    count.textContent = "Saving...";
    shutter.disabled = true;
    // straight from the canvas: no blob callback that may never come
    setTimeout(async () => {
      try {
        const data = c.toDataURL("image/jpeg", 0.92);
        const bytes = Uint8Array.from(atob(data.split(",")[1]), (x) => x.charCodeAt(0));
        const page = await onShot(new Blob([bytes], { type: "image/jpeg" }), crop);
        if (page.error) count.textContent = page.error;
        else {
          last.replaceChildren(h("img", { src: page.url, alt: "" }));
          count.textContent = ++taken + " saved" + (crop ? (page.cropped ? ", cropped" : ", edges not found (full photo)") : "") + ". Tap the picture when done.";
        }
      } catch (e) { count.textContent = "Not saved: " + e.message; }
      shutter.disabled = false;
    }, 30);
  });
  const flip = round(svg("M3 12a9 9 0 0 1 15-6.7L21 8M21 3v5h-5M21 12a9 9 0 0 1-15 6.7L3 16M3 21v-5h5"), "Switch camera", "cam-flip", () => { facing = facing === "environment" ? "user" : "environment"; start().catch(() => toast("Could not switch camera.", "error")); });
  box = h("div", { class: "cam cam-live", role: "dialog", "aria-label": "Camera" },
    h("div", { class: "cam-top" }, round("\u00d7", "Close camera", "cam-ico", close), flash),
    h("div", { class: "cam-view" }, video, outline, count, zooms),
    h("div", { class: "cam-ctl" }, h("div", { class: "cam-modes" }, auto, manual), h("div", { class: "cam-row" }, last, shutter, flip)));
  try {
    await start();
    document.body.append(box);
  } catch {
    close();
    toast("Camera not available. Allow camera permission, or choose a photo.", "error");
    fallback();
  }
}

const PDFJS = "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/"; // same version as the viewer
/** every page of a PDF file (up to `room`) -> photo blobs */
async function pdfToImages(file, room) {
  if (!window.pdfjsLib) await new Promise((ok, fail) => document.head.append(h("script", { src: PDFJS + "pdf.min.js", onload: ok, onerror: () => fail(new Error("Could not load the PDF reader. Check the internet.")) })));
  window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS + "pdf.worker.min.js";
  const pdf = await window.pdfjsLib.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false }).promise;
  const out = [];
  for (let n = 1; n <= Math.min(pdf.numPages, room); n++) {
    const page = await pdf.getPage(n), base = page.getViewport({ scale: 1 });
    const view = page.getViewport({ scale: 1600 / Math.max(base.width, base.height) });
    const c = h("canvas", {});
    c.width = view.width; c.height = view.height;
    await page.render({ canvasContext: c.getContext("2d"), viewport: view }).promise;
    out.push(await new Promise((r) => c.toBlob(r, "image/jpeg", 0.9)));
  }
  if (pdf.numPages > room) toast("Only the first " + room + " pages were added.", "error");
  return out;
}

// real checkpoints inside one photo: opened 0.4, resized 0.7, compressed 0.9
let stage = null;
function preparing(title = "Preparing photo") {
  const card = progressCard(title, "Converting and compressing");
  let at = 0, of = 1;
  stage = (part) => card.set(at + part, of);
  return {
    step: (n, total) => { if (!total) return new Promise((r) => setTimeout(r, 60)); at = n - 1; of = total; return card.set(at + 0.1, of); },
    finish: () => card.set(of, of),
    close: () => { stage = null; card.close(); }
  };
}

export function createScanner() {
  let pages = [];
  // dirty: the person changed the photos; busy: still loading or reading them
  let dirty = false, busy = 0, failed = false, round = 0;
  const MAX = 5;
  const input = h("input", { type: "file", accept: "image/*,.heic,.heif", multiple: !/; wv\)/.test(navigator.userAgent), hidden: true }); // many in-app web views lose a multiple selection
  const pdfInput = h("input", { type: "file", accept: "application/pdf", hidden: true });
  const tile = (label, icon, fn) => { const b = h("button", { type: "button", class: "scan-tile", onclick: fn }, svg(icon), h("span", {}, label)); return b; };
  const thumbs = h("div", { class: "scan-pages" });
  const warn = h("div", { class: "scan-warn", role: "alert", hidden: true });
  let saved = null; // what load() was asked for, to try again
  const keep = btn("Save PDF to phone", "", () => download(URL.createObjectURL(buildPdf(pages)), "blue-book.pdf"));
  const shoot = tile("Scan", "M4 8h3l2-3h6l2 3h3v12H4zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z", () => liveCamera(add, () => input.click()));
  const draw = () => {
    thumbs.replaceChildren(...pages.map((p, i) => h("div", { class: "scan-page" },
      h("button", { type: "button", class: "scan-edit", "aria-label": "Crop or enhance page " + (i + 1), onclick: () => editPage(p.url, (c) => {
        const url = c.toDataURL("image/jpeg", 0.8);
        pages[i] = { bytes: Uint8Array.from(atob(url.split(",")[1]), (x) => x.charCodeAt(0)), w: c.width, h: c.height, url };
        dirty = true; draw();
      }) }, h("img", { src: p.url, alt: "" })),
      h("button", { type: "button", class: "scan-x", "aria-label": "Remove page " + (i + 1), onclick: () => { pages.splice(i, 1); dirty = true; draw(); } }, "\u00d7"),
      h("small", {}, "Page " + (i + 1) + " \u00b7 Edit"))));
    keep.hidden = !pages.length;
    shoot.querySelector("span:last-child").textContent = pages.length ? "Scan next" : "Scan";
  };
  async function add(blob, crop) {
    let page;
    if (pages.length >= MAX) return { error: "Only " + MAX + " photos are allowed. Remove one first." };
    busy++;
    try { pages.push(page = await toPage(blob, crop)); dirty = true; }
    catch (e) { toast("Could not read this photo: " + e.message, "error"); return { error: "Not saved: " + e.message }; }
    finally { busy--; }
    draw();
    return page || { error: "Not saved. Try again." };
  }
  pdfInput.addEventListener("change", async () => {
    const f = pdfInput.files[0];
    pdfInput.value = "";
    if (!f) return;
    if (pages.length >= MAX) return toast("Only " + MAX + " pages are allowed. Remove one first.", "error");
    busy++;
    toast("Reading the PDF...");
    const wait = preparing("Reading the PDF");
    try {
      await wait.step();
      const found = await pdfToImages(f, MAX - pages.length);
      for (let i = 0; i < found.length; i++) { await wait.step(i + 1, found.length); await add(found[i], false); }
      await wait.finish();
    } catch (e) { toast("Could not read the PDF: " + e.message, "error"); }
    finally { wait.close(); busy--; }
  });
  input.addEventListener("change", async () => {
    const files = [...input.files];
    let added = 0;
    const wait = preparing();
    try {
      for (let i = 0; i < files.length; i++) {
        await wait.step(i + 1, files.length);
        if (!(await add(files[i], false))?.error) added++;
      }
      await wait.finish();
    } finally { wait.close(); }
    if (files.length > 1) toast(added + " of " + files.length + " photos added.", added < files.length ? "error" : undefined);
    input.value = "";
  });
  draw();
  return {
    el: h("div", { class: "scan" }, h("p", { class: "scan-title" }, "Blue book pages (up to 5)"),
      h("div", { class: "scan-tiles" }, shoot, tile("Photo", "M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 9h.01", () => input.click()), tile("PDF file", "M6 3h9l4 4v14H6zM15 3v4h4M12 11v6M9 14l3-3 3 3", () => pdfInput.click())),
      warn, thumbs, keep, input, pdfInput),
    getPdf: () => (dirty && pages.length ? buildPdf(pages) : null),
    removedAll: () => dirty && !pages.length,
    // why saving must wait, or "" when it can go ahead
    blocked: () => (busy ? "Photos are still loading. Try Save again in a moment." : failed && dirty ? "Choose Try again or Replace old photos first." : ""),
    reset: () => { round++; pages = []; dirty = failed = false; busy = 0; warn.hidden = true; draw(); },
    // show what is already saved, so it can be removed or added to
    load: async function load(fileId, photoUrl) {
      const mine = round;
      saved = [fileId, photoUrl]; failed = false; warn.hidden = true;
      busy++;
      try {
        const found = [];
        if (fileId) for (const url of scanPages(await fetchScan(fileId))) {
          const img = new Image(); img.src = url; await img.decode();
          found.push({ bytes: new Uint8Array(await (await fetch(url)).arrayBuffer()), w: img.width, h: img.height, url });
        }
        if (photoUrl) found.push(await toPage(await (await fetch(await fetchPhoto(photoUrl))).blob(), false));
        if (mine === round) { pages = [...found, ...pages]; draw(); }
      } catch (e) {
        if (mine !== round) return;
        failed = true; warn.hidden = false;
        warn.replaceChildren(h("p", {}, "The photos saved earlier could not be loaded (" + e.message + ")."),
          btn("Try again", "", () => load(...saved)),
          btn("Replace old photos", "", () => { failed = false; dirty = true; warn.hidden = true; draw(); }));
      }
      finally { if (mine === round) busy--; }
    }
  };
}

const cache = new Map(); // opened once, then instant
async function fetchScan(fileId) {
  if (cache.has(fileId)) return cache.get(fileId);
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 60000);
  try {
    const idToken = await auth.currentUser.getIdToken();
    const res = await fetch(APPS_SCRIPT_URL, { method: "POST", body: JSON.stringify({ action: "view", idToken, fileId }), signal: stop.signal });
    const out = await res.json();
    if (!out.success) throw new Error(out.error);
    cache.set(fileId, out.base64);
    return out.base64;
  } catch (e) {
    throw stop.signal.aborted ? new Error("It took too long. Check your internet connection.") : e;
  } finally { clearTimeout(timer); }
}

/** Takes the JPEG pages back out of a PDF made by buildPdf (phones cannot show a PDF inside a page). */
export function scanPages(base64) {
  const bin = atob(base64), found = /\/DCTDecode\/Length (\d+)>>stream\n/g, out = [];
  for (let m; (m = found.exec(bin)); found.lastIndex += Number(m[1])) out.push("data:image/jpeg;base64," + btoa(bin.substr(found.lastIndex, Number(m[1]))));
  return out;
}

// centred placeholder page with a moving shine while Drive answers
function loader() {
  let seconds = 0, cancelled = false;
  const note = h("p", {}, "Opening blue book...");
  const tick = setInterval(() => (note.textContent = "Opening blue book... " + ++seconds + "s"), 1000);
  const close = () => { clearInterval(tick); box.remove(); };
  const box = h("div", { class: "load-back", role: "status" }, h("div", { class: "load-card" },
    h("div", { class: "load-page", "aria-hidden": "true" }, h("i", {}), h("i", {}), h("i", {}), h("i", {}), h("i", {})),
    note, btn("Cancel", "", () => { cancelled = true; close(); })));
  document.body.append(box);
  return { close, cancelled: () => cancelled };
}

export async function viewScan(fileId) {
  const wait = loader();
  try {
    const [first, ...more] = scanPages(await fetchScan(fileId));
    if (wait.cancelled()) return;
    wait.close();
    if (!first) return downloadScan(fileId);
    openViewer(first, "Blue book", "image/jpeg", { more, download: () => downloadScan(fileId) });
  } catch (e) {
    wait.close();
    if (!wait.cancelled()) toast("Could not open the blue book: " + e.message, "error");
  }
}

export async function downloadScan(fileId) {
  try { download("data:application/pdf;base64," + await fetchScan(fileId), "blue-book.pdf"); }
  catch (e) { toast("Could not download the PDF: " + e.message, "error"); }
}
