// Private Drive photos are fetched through Apps Script with the user's login
import { APPS_SCRIPT_URL } from "./config.js";
import { auth } from "./firebase.js";

import { toast } from "./dialog.js";

const cache = new Map();
const isDrive = (url) => String(url).startsWith("https://lh3.googleusercontent.com/d/");

export async function fetchPhoto(url) {
  if (!isDrive(url) || !auth.currentUser) return url;
  const fileId = url.slice(url.indexOf("/d/") + 3).split(/[=?]/)[0];
  if (cache.has(fileId)) return cache.get(fileId);
  const idToken = await auth.currentUser.getIdToken();
  const res = await fetch(APPS_SCRIPT_URL, { method: "POST", body: JSON.stringify({ action: "view", idToken, fileId }) });
  const data = await res.json();
  if (data.success && data.base64) {
    const src = "data:" + data.mimeType + ";base64," + data.base64;
    cache.set(fileId, src);
    return src;
  }
  if (/TRASHED|NOT_FOUND|Unauthorized/.test(data.error)) throw new Error(data.error);
  return url; // Apps Script not updated yet: old public link
}

// Previews and thumbnails that point at Drive are swapped for the private copy
function swap(img) {
  const url = img.getAttribute("src");
  if (!isDrive(url) || img.dataset.tried === url) return;
  img.dataset.tried = url;
  fetchPhoto(url).then((src) => { if (src !== url && img.getAttribute("src") === url) img.src = src; }).catch(() => {});
}
new MutationObserver((list) => list.forEach((m) => {
  if (m.type === "attributes") return m.target.tagName === "IMG" && swap(m.target);
  m.addedNodes.forEach((n) => { if (n.nodeType === 1) [n, ...n.querySelectorAll("img")].forEach((x) => x.tagName === "IMG" && swap(x)); });
})).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["src"] });

// Moves a photo to Drive Trash (restorable for 30 days) when its record is deleted or the photo is replaced
export async function trashPhoto(url) {
  if (!isDrive(url) || !auth.currentUser) return;
  const fileId = url.slice(url.indexOf("/d/") + 3).split(/[=?]/)[0];
  try {
    const idToken = await auth.currentUser.getIdToken();
    const res = await fetch(APPS_SCRIPT_URL, { method: "POST", body: JSON.stringify({ action: "trash", idToken, fileId }) });
    const data = await res.json();
    if (!data.success) throw new Error(data.error);
    cache.delete(fileId);
  } catch (e) { toast("Record saved, but the old photo is still in Drive: " + e.message, "error"); }
}
