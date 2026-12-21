import { APP_NAME, APP_FULL_NAME, BUSINESS_NAME, ITEMS_COLLECTION, PAGE_SIZE } from "./config.js";
import { auth, db } from "./firebase.js";
import { compressImage, uploadToDrive } from "./drive-upload.js";
import { signInWithEmailAndPassword, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import {
  collection, addDoc, updateDoc, deleteDoc, doc, getDocs, query, orderBy, limit, startAfter, serverTimestamp
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";

const $ = (id) => document.getElementById(id);
let items = [];
let lastDoc = null;
let hasMore = false;
let editingId = null;

document.title = APP_NAME + " - " + APP_FULL_NAME;
$("app-name").textContent = APP_NAME;
document.querySelectorAll("[data-business]").forEach((el) => (el.textContent = BUSINESS_NAME));

function setMsg(el, text, type) {
  el.hidden = !text;
  el.textContent = text || "";
  el.className = "status " + (type || "");
}

/* ---------- Auth ---------- */
onAuthStateChanged(auth, (user) => {
  $("login").hidden = !!user;
  $("app").hidden = !user;
  $("userbar").hidden = !user;
  if (user) {
    $("who").textContent = user.email;
    loadItems(true);
  } else {
    items = [];
    $("list").replaceChildren();
    closeForm();
  }
});

$("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  setMsg($("login-msg"), "Logging in...", "loading");
  try {
    await signInWithEmailAndPassword(auth, $("email").value.trim(), $("password").value);
    $("password").value = "";
    setMsg($("login-msg"), "");
  } catch (err) {
    setMsg($("login-msg"), "Login failed: " + (err.code || err.message), "error");
  }
});
$("logout").addEventListener("click", () => signOut(auth));

/* ---------- List ---------- */
async function loadItems(reset) {
  if (reset) { items = []; lastDoc = null; setMsg($("msg"), "Loading items...", "loading"); }
  $("more").disabled = true;
  try {
    const parts = [collection(db, ITEMS_COLLECTION), orderBy("createdAt", "desc")];
    if (lastDoc) parts.push(startAfter(lastDoc));
    parts.push(limit(PAGE_SIZE));
    const snap = await getDocs(query(...parts));
    snap.forEach((d) => items.push({ id: d.id, ...d.data() }));
    if (snap.docs.length) lastDoc = snap.docs[snap.docs.length - 1];
    hasMore = snap.size === PAGE_SIZE;
    setMsg($("msg"), "");
    render();
  } catch (err) {
    setMsg($("msg"), "Could not load items: " + (err.code || err.message), "error");
  } finally {
    $("more").disabled = false;
  }
}

function button(label, cls, handler) {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = label;
  if (cls) b.className = cls;
  b.addEventListener("click", handler);
  return b;
}

function makeCard(item) {
  const card = document.createElement("article");
  card.className = "card";
  if (item.imageUrl) {
    const img = document.createElement("img");
    img.src = item.imageUrl;
    img.alt = item.title;
    img.loading = "lazy";
    card.appendChild(img);
  } else {
    const ph = document.createElement("div");
    ph.className = "noimg";
    ph.textContent = "No photo";
    card.appendChild(ph);
  }
  const body = document.createElement("div");
  body.className = "body";
  const h = document.createElement("h3");
  h.textContent = item.title;
  const p = document.createElement("div");
  p.className = "price";
  p.textContent = "Rs. " + Number(item.price).toLocaleString();
  const d = document.createElement("div");
  d.className = "desc";
  d.textContent = item.description || "";
  const b = document.createElement("span");
  b.className = "badge " + item.status;
  b.textContent = item.status;
  const actions = document.createElement("div");
  actions.className = "actions";
  actions.append(
    button("Edit", "", () => openForm(item)),
    button(item.status === "sold" ? "Mark available" : "Mark sold", "", () => toggleStatus(item)),
    button("Delete", "btn danger", () => removeItem(item))
  );
  body.append(h, p, d, b, actions);
  card.appendChild(body);
  return card;
}

function render() {
  const term = $("search").value.trim().toLowerCase();
  const status = $("filter").value;
  const shown = items.filter((i) =>
    (status === "all" || i.status === status) &&
    (!term || (i.title + " " + (i.description || "")).toLowerCase().includes(term))
  );
  $("list").replaceChildren(...shown.map(makeCard));
  $("count").textContent = items.length
    ? "Showing " + shown.length + " of " + items.length + " loaded item(s)"
    : "No items yet. Tap \"+ Add item\" to create one.";
  $("more").hidden = !hasMore;
}
$("search").addEventListener("input", render);
$("filter").addEventListener("change", render);
$("more").addEventListener("click", () => loadItems(false));

/* ---------- Form ---------- */
function closeForm() {
  editingId = null;
  $("item-form").reset();
  $("preview").hidden = true;
  $("form-panel").hidden = true;
}

function openForm(item) {
  closeForm();
  $("form-panel").hidden = false;
  if (item) {
    editingId = item.id;
    $("title").value = item.title;
    $("price").value = item.price;
    $("description").value = item.description || "";
    $("status").value = item.status;
    if (item.imageUrl) { $("preview").src = item.imageUrl; $("preview").hidden = false; }
  }
  $("form-title").textContent = item ? "Edit item" : "Add item";
  $("save").textContent = item ? "Update item" : "Add item";
  $("form-panel").scrollIntoView({ behavior: "smooth" });
}

$("add-btn").addEventListener("click", () => openForm(null));
$("cancel").addEventListener("click", () => { closeForm(); setMsg($("msg"), ""); });

$("photo").addEventListener("change", () => {
  const f = $("photo").files[0];
  if (f) { $("preview").src = URL.createObjectURL(f); $("preview").hidden = false; }
});

$("item-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const title = $("title").value.trim();
  const priceText = $("price").value;
  const price = Number(priceText);
  if (!title) return setMsg($("msg"), "Title is required.", "error");
  if (priceText === "" || !Number.isFinite(price) || price < 0) return setMsg($("msg"), "Enter a valid price (0 or more).", "error");

  $("save").disabled = true;
  try {
    const data = { title, price, description: $("description").value.trim(), status: $("status").value };
    const file = $("photo").files[0];
    if (file) {
      setMsg($("msg"), "Compressing photo...", "loading");
      const blob = await compressImage(file);
      setMsg($("msg"), "Uploading photo (" + Math.round(blob.size / 1024) + " KB)...", "loading");
      const up = await uploadToDrive(blob, file.name);
      data.imageUrl = up.imageUrl;
      data.imageId = up.fileId;
    }
    setMsg($("msg"), "Saving item...", "loading");
    data.updatedAt = serverTimestamp();
    const wasEdit = !!editingId;
    if (wasEdit) {
      await updateDoc(doc(db, ITEMS_COLLECTION, editingId), data);
    } else {
      if (!data.imageUrl) { data.imageUrl = ""; data.imageId = ""; }
      data.createdAt = serverTimestamp();
      await addDoc(collection(db, ITEMS_COLLECTION), data);
    }
    closeForm();
    await loadItems(true);
    setMsg($("msg"), wasEdit ? "Item updated." : "Item added.", "ok");
  } catch (err) {
    setMsg($("msg"), "Error: " + (err.code || err.message), "error");
  } finally {
    $("save").disabled = false;
  }
});

/* ---------- Quick actions ---------- */
async function toggleStatus(item) {
  const next = item.status === "sold" ? "available" : "sold";
  try {
    await updateDoc(doc(db, ITEMS_COLLECTION, item.id), { status: next, updatedAt: serverTimestamp() });
    item.status = next;
    render();
  } catch (err) {
    setMsg($("msg"), "Could not change status: " + (err.code || err.message), "error");
  }
}

async function removeItem(item) {
  if (!confirm('Delete "' + item.title + '"? This cannot be undone.')) return;
  try {
    await deleteDoc(doc(db, ITEMS_COLLECTION, item.id));
    items = items.filter((i) => i.id !== item.id);
    if (editingId === item.id) closeForm();
    render();
    setMsg($("msg"), "Item deleted.", "ok");
  } catch (err) {
    setMsg($("msg"), "Delete failed: " + (err.code || err.message), "error");
  }
}
