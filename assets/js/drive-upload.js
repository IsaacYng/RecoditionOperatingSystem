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
export async function compressImage(file) {
  if (!file.type.startsWith("image/")) throw new Error("Please select an image file.");
  const img = await loadImage(file);
  const scale = Math.min(1, MAX_WIDTH / img.width);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  let quality = 0.8;
  let blob = await toBlob(canvas, quality);
  while (blob.size > TARGET_BYTES && quality > 0.5) {
    quality -= 0.1;
    blob = await toBlob(canvas, quality);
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

/** Sends the image to Apps Script. Returns { fileId, imageUrl }. */
export async function uploadToDrive(blob, fileName) {
  if (!APPS_SCRIPT_URL || APPS_SCRIPT_URL.includes("PASTE")) {
    throw new Error("Apps Script URL is not set in assets/js/config.js.");
  }
  if (!auth.currentUser) throw new Error("Please log in again.");
  const idToken = await auth.currentUser.getIdToken();
  const res = await fetch(APPS_SCRIPT_URL, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({
      idToken,
      fileName,
      mimeType: "image/jpeg",
      base64: await toBase64(blob)
    })
  });
  const data = await res.json();
  if (!data.success) throw new Error(data.error || "Upload failed.");
  return { fileId: data.fileId, imageUrl: data.imageUrl };
}

/** Compress + upload in one step. Returns { fileId, imageUrl }. */
export async function processPhoto(file, onStatus = () => {}) {
  onStatus("Compressing photo...");
  const blob = await compressImage(file);
  onStatus("Uploading photo (" + Math.round(blob.size / 1024) + " KB)...");
  return uploadToDrive(blob, file.name);
}
