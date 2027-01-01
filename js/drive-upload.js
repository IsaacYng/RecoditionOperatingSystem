import { APPS_SCRIPT_URL } from "./config.js";
import { auth } from "./firebase.js";

const MAX_WIDTH = 1000;
const TARGET_BYTES = 200 * 1024;

function toBlob(canvas, quality) {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not compress image."))), "image/jpeg", quality)
  );
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("This file is not a valid image.")); };
    img.src = url;
  });
}

/** Resizes to max 1000px width and compresses as JPEG (quality 0.8, lowered if still above ~200KB). */
const HEIC = "https://cdn.jsdelivr.net/npm/heic-to@1.1.14/dist/iife/heic-to.js";
const isHeic = (f) => /\.(heic|heif)$/i.test(f.name || "") || /hei[cf]/i.test(f.type);

// iPhone / Samsung HEIC photos are turned into JPEG first (the converter is downloaded only when needed)
export async function fromHeic(file) {
  if (!window.HeicTo) await new Promise((ok, fail) => {
    const s = document.createElement("script");
    s.src = HEIC; s.onload = ok; s.onerror = () => { s.remove(); fail(new Error("Could not load the HEIC converter. Check the internet.")); };
    document.head.append(s);
  });
  try { return await window.HeicTo({ blob: file, type: "image/jpeg", quality: 0.9 }); }
  catch (e) { throw new Error("This HEIC photo could not be converted."); }
}

export async function compressImage(file) {
  if (!file.type.startsWith("image/") && !isHeic(file)) throw new Error("Please select an image file.");
  const box = document.createElement("div");
  box.id = "uploading";
  box.setAttribute("role", "status");
  box.innerHTML = "<div><span></span><progress max='100'></progress></div>";
  document.body.append(box);
  let percent = 0;
  const set = (p, text) => { percent = p; box.querySelector("progress").value = p; box.querySelector("span").textContent = text + " " + Math.round(p) + "%"; };
  // while the converter works there is no real progress to read, so the number creeps up
  let timer = null;
  try {
    let source = file;
    if (isHeic(file)) {
      set(5, "Converting HEIC");
      timer = setInterval(() => set(percent + (60 - percent) * 0.05, "Converting HEIC"), 200);
      source = await fromHeic(file);
      clearInterval(timer);
    }
    set(65, "Compressing photo");
    const blob = await shrink(source, (p) => set(p, "Compressing photo"));
    set(100, "Compressed to " + Math.round(blob.size / 1024) + " KB");
    await new Promise((r) => setTimeout(r, 400));
    return blob;
  } finally { clearInterval(timer); box.remove(); }
}

async function shrink(file, progress) {
  const img = await loadImage(file);
  const scale = Math.min(1, MAX_WIDTH / img.width);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  progress(75);
  let quality = 0.8;
  let blob = await toBlob(canvas, quality);
  progress(85);
  while (blob.size > TARGET_BYTES && quality > 0.5) {
    quality -= 0.1;
    blob = await toBlob(canvas, quality);
    progress(95);
  }
  return blob;
}

function toBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1]);
    r.onerror = () => reject(new Error("Could not read image."));
    r.readAsDataURL(blob);
  });
}

// Progress bar. Apps Script cannot report real upload progress, so the % is estimated from the last upload time.
function progressBar(kind = "photo") {
  const box = document.createElement("div");
  box.id = "uploading";
  box.setAttribute("role", "status");
  box.innerHTML = "<div><i class='up-icon' aria-hidden='true'><svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'><path d='M12 16V4M7 9l5-5 5 5M4 17v3h16v-3'/></svg></i><strong></strong><b></b><progress max='100'></progress><small>Please keep the app open</small></div>";
  document.body.append(box);
  const label = box.querySelector("strong"), percent = box.querySelector("b"), bar = box.querySelector("progress"), start = Date.now();
  let usual = 8000;
  try { usual = Number(localStorage.getItem("rms-upload-ms")) || usual; } catch (e) { /* storage blocked */ }
  const set = (p, text) => { bar.value = p; label.textContent = text || "Uploading " + kind; percent.textContent = p + "%"; box.classList.toggle("done", p === 100); };
  const draw = () => set(Math.round(5 + 90 * (1 - Math.exp((-1.8 * (Date.now() - start)) / usual))));
  draw();
  const timer = setInterval(draw, 200);
  return {
    async done() {
      clearInterval(timer);
      try { localStorage.setItem("rms-upload-ms", String(Date.now() - start)); } catch (e) { /* ignore */ }
      set(100, "Uploaded");
      await new Promise((r) => setTimeout(r, 500));
    },
    close() { clearInterval(timer); box.remove(); }
  };
}

/** Sends the image to Apps Script with a progress bar. Returns { fileId, imageUrl }. */
export async function uploadToDrive(blob, fileName) {
  const progress = progressBar(blob.type === "application/pdf" ? "blue book" : "photo");
  try {
    const result = await send(blob, fileName);
    await progress.done();
    return result;
  } finally { progress.close(); }
}

async function send(blob, fileName) {
  if (!APPS_SCRIPT_URL || APPS_SCRIPT_URL.includes("PASTE")) {
    throw new Error("Apps Script URL is not set in js/config.js.");
  }
  if (!auth.currentUser) throw new Error("Please log in again.");
  const idToken = await auth.currentUser.getIdToken();
  const res = await fetch(APPS_SCRIPT_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({
      idToken,
      fileName,
      mimeType: blob.type || "image/jpeg",
      base64: await toBase64(blob)
    })
  });
  const data = await res.json();
  if (!data.success) throw new Error(data.error || "Upload failed.");
  return { fileId: data.fileId, imageUrl: data.imageUrl };
}

/** Compress + upload in one step. Returns { fileId, imageUrl }. */
export async function processPhoto(file, onStatus = () => {}, name = "") {
  onStatus("Compressing photo...");
  const blob = await compressImage(file);
  onStatus("Uploading photo (" + Math.round(blob.size / 1024) + " KB)...");
  return uploadToDrive(blob, name ? name + ".jpg" : file.name);
}
