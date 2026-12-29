// Camera scan of a blue book: pages -> one PDF (built here, no library).
import { h, btn } from "./ui.js";
import { fetchPhoto } from "./photo.js";
import { openViewer } from "./viewer.js";
import { autoCrop } from "./crop.js";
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
  const img = new Image();
  img.src = URL.createObjectURL(file);
  await img.decode();
  const s = Math.min(1, 1600 / Math.max(img.width, img.height));
  let c = h("canvas", {});
  c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  URL.revokeObjectURL(img.src);
  if (crop) c = autoCrop(c);
  const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.75));
  return { bytes: new Uint8Array(await blob.arrayBuffer()), w: c.width, h: c.height, url: c.toDataURL("image/jpeg", 0.3) };
}

function download(href, name) {
  const a = h("a", { href, download: name });
  document.body.append(a); a.click(); a.remove();
}

// Live camera (phone camera or webcam). Calls onShot(blob, crop); onShot returns the page thumbnail.
async function liveCamera(onShot, fallback) {
  let stream, track, box, facing = "environment", torch = false, crop = true, taken = 0;
  const video = h("video", { playsinline: true, autoplay: true });
  video.muted = true;
  const round = (text, label, cls, fn) => h("button", { type: "button", class: cls, "aria-label": label, onclick: fn }, text);
  const zooms = h("div", { class: "cam-zoom" }), count = h("span", { class: "cam-count", role: "status" }, "Keep the paper inside the frame");
  const flash = round("\u26a1", "Flash", "cam-ico", () => { torch = !torch; flash.classList.toggle("on", torch); track.applyConstraints({ advanced: [{ torch }] }).catch(() => {}); });
  const auto = round("AUTO CROP", "Auto crop", "cam-mode on", () => { crop = !crop; auto.classList.toggle("on", crop); });
  const last = round("", "Done", "cam-last", () => close());
  const stop = () => stream?.getTracks().forEach((t) => t.stop());
  const close = () => { stop(); box.remove(); };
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
    c.width = video.videoWidth; c.height = video.videoHeight;
    c.getContext("2d").drawImage(video, 0, 0);
    count.textContent = "Saving...";
    c.toBlob(async (b) => {
      const url = await onShot(b, crop);
      if (url) { last.replaceChildren(h("img", { src: url, alt: "" })); count.textContent = ++taken + " page(s). Tap the picture when done."; }
    }, "image/jpeg", 0.92);
  });
  const flip = round("\u21bb", "Switch camera", "cam-flip", () => { facing = facing === "environment" ? "user" : "environment"; start().catch(() => toast("Could not switch camera.", "error")); });
  box = h("div", { class: "cam cam-live", role: "dialog", "aria-label": "Camera" },
    h("div", { class: "cam-top" }, flash, count, round("\u00d7", "Close camera", "cam-ico cam-close", close)),
    h("div", { class: "cam-view" }, video, zooms),
    h("div", { class: "cam-ctl" }, auto, h("div", { class: "cam-row" }, last, shutter, flip)));
  try {
    await start();
    document.body.append(box);
  } catch {
    stop();
    toast("Camera not available. Allow camera permission, or choose a photo.", "error");
    fallback();
  }
}

export function createScanner() {
  let pages = [];
  // dirty: the person changed the photos; busy: still loading or reading them
  let dirty = false, busy = 0, failed = false, round = 0;
  const MAX = 5;
  const input = h("input", { type: "file", accept: "image/*", multiple: true, hidden: true });
  const thumbs = h("div", { class: "scan-pages" });
  const keep = btn("Save PDF to phone", "", () => download(URL.createObjectURL(buildPdf(pages)), "blue-book.pdf"));
  const shoot = btn("Scan blue book", "", () => liveCamera(add, () => input.click()));
  const draw = () => {
    thumbs.replaceChildren(...pages.map((p, i) => h("button", { type: "button", "aria-label": "Remove page " + (i + 1), onclick: () => { pages.splice(i, 1); dirty = true; draw(); } },
      h("img", { src: p.url, alt: "Page " + (i + 1) }), h("span", {}, "\u00d7"))));
    keep.hidden = !pages.length;
    shoot.textContent = pages.length ? "Scan next page" : "Scan blue book";
  };
  async function add(blob, crop) {
    let page;
    if (pages.length >= MAX) return void toast("Only " + MAX + " photos are allowed.", "error");
    busy++;
    try { pages.push(page = await toPage(blob, crop)); dirty = true; }
    catch { toast("Could not read this photo. Try again.", "error"); }
    finally { busy--; }
    draw();
    return page?.url;
  }
  input.addEventListener("change", async () => {
    for (const f of [...input.files]) await add(f);
    input.value = "";
  });
  draw();
  return {
    el: h("div", { class: "scan" }, shoot, btn("Choose photo", "", () => input.click()), keep, thumbs, input),
    getPdf: () => (dirty && pages.length ? buildPdf(pages) : null),
    removedAll: () => dirty && !pages.length,
    // why saving must wait, or "" when it can go ahead
    blocked: () => (busy ? "Photos are still loading. Try Save again in a moment." : failed && dirty ? "The saved photos could not be loaded. Close and open Edit again." : ""),
    reset: () => { round++; pages = []; dirty = failed = false; busy = 0; draw(); },
    // show what is already saved, so it can be removed or added to
    load: async (fileId, photoUrl) => {
      const mine = round;
      busy++;
      try {
        const found = [];
        if (fileId) for (const url of scanPages(await fetchScan(fileId))) {
          const img = new Image(); img.src = url; await img.decode();
          found.push({ bytes: new Uint8Array(await (await fetch(url)).arrayBuffer()), w: img.width, h: img.height, url });
        }
        if (photoUrl) found.push(await toPage(await (await fetch(await fetchPhoto(photoUrl))).blob(), false));
        if (mine === round) { pages = [...found, ...pages]; draw(); }
      } catch { if (mine === round) { failed = true; toast("Could not load the saved photos.", "error"); } }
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

// same viewer as photos: zoom, rotate, print, download
export const viewScan = (fileId) => openViewer("https://lh3.googleusercontent.com/d/" + fileId, "Blue book.pdf", "application/pdf");

export async function downloadScan(fileId) {
  try { download("data:application/pdf;base64," + await fetchScan(fileId), "blue-book.pdf"); }
  catch (e) { toast("Could not download the PDF: " + e.message, "error"); }
}
