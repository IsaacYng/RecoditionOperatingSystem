import { auth, db } from "./firebase.js";
import { ITEMS_COLLECTION } from "./config.js";
import { compressImage, uploadToDrive } from "./drive-upload.js";
import { signInWithEmailAndPassword, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import {
  collection, addDoc, updateDoc, deleteDoc, doc, getDocs, query, orderBy, limit, serverTimestamp
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";

const $ = (id) => document.getElementById(id);
let items = [];
let editingId = null;

function setMsg(el, text, type) {
  el.hidden = !text;
  el.textContent = text || "";
  el.className = "status " + (type || "");
}

onAuthStateChanged(auth, (user) => {
  $("login").hidden = !!user;
  $("panel").hidden = !user;
  if (user) {
    $("who").textContent = user.email;
    loadItems();
  }
});

$("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  setMsg($("login-msg"), "Logging in...", "loading");
  try {
    await signInWithEmailAndPassword(auth, $("email").value.trim(), $("password").value);
    setMsg($("login-msg"), "");
  } catch (err) {
    setMsg($("login-msg"), "Login failed: " + (err.code || err.message), "error");
  }
});

$("logout").addEventListener("click", () => signOut(auth));

async function loadItems() {
  try {
    const snap = await getDocs(query(collection(db, ITEMS_COLLECTION), orderBy("createdAt", "desc"), limit(100)));
    items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderList();
  } catch (err) {
    setMsg($("msg"), "Could not load items: " + (err.code || err.message), "error");
  }
}

function renderList() {
  const box = $("items");
  box.replaceChildren();
  if (!items.length) {
    box.textContent = "No items yet.";
    return;
  }
  items.forEach((item) => {
    const row = document.createElement("div");
    row.className = "row";
    let thumb;
    if (item.imageUrl) {
      thumb = document.createElement("img");
      thumb.src = item.imageUrl;
      thumb.alt = "";
    } else {
      thumb = document.createElement("div");
      thumb.className = "noimg";
    }
    const info = document.createElement("div");
    info.className = "info";
    const t = document.createElement("div");
    t.textContent = item.title;
    t.style.fontWeight = "600";
    const s = document.createElement("div");
    s.textContent = "Rs. " + Number(item.price).toLocaleString() + " - " + item.status;
    info.append(t, s);
    const edit = document.createElement("button");
    edit.textContent = "Edit";
    edit.addEventListener("click", () => startEdit(item.id));
    const del = document.createElement("button");
    del.textContent = "Delete";
    del.className = "btn danger";
    del.addEventListener("click", () => removeItem(item.id));
    row.append(thumb, info, edit, del);
    box.appendChild(row);
  });
}

function resetForm() {
  editingId = null;
  $("item-form").reset();
  $("preview").hidden = true;
  $("form-title").textContent = "Add item";
  $("save").textContent = "Add item";
  $("cancel").hidden = true;
}

function startEdit(id) {
  const item = items.find((i) => i.id === id);
  if (!item) return;
  editingId = id;
  $("title").value = item.title;
  $("price").value = item.price;
  $("description").value = item.description || "";
  $("status").value = item.status;
  $("photo").value = "";
  $("preview").hidden = !item.imageUrl;
  if (item.imageUrl) $("preview").src = item.imageUrl;
  $("form-title").textContent = "Edit item";
  $("save").textContent = "Update item";
  $("cancel").hidden = false;
  window.scrollTo({ top: 0, behavior: "smooth" });
}

$("cancel").addEventListener("click", () => { resetForm(); setMsg($("msg"), ""); });

$("photo").addEventListener("change", () => {
  const f = $("photo").files[0];
  if (f) {
    $("preview").src = URL.createObjectURL(f);
    $("preview").hidden = false;
  }
});

$("item-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const msg = $("msg");
  const title = $("title").value.trim();
  const priceText = $("price").value;
  const price = Number(priceText);
  if (!title) return setMsg(msg, "Title is required.", "error");
  if (priceText === "" || !Number.isFinite(price) || price < 0) return setMsg(msg, "Enter a valid price (0 or more).", "error");

  $("save").disabled = true;
  try {
    const data = { title, price, description: $("description").value.trim(), status: $("status").value };
    const file = $("photo").files[0];
    if (file) {
      setMsg(msg, "Compressing photo...", "loading");
      const blob = await compressImage(file);
      setMsg(msg, "Uploading photo to Google Drive (" + Math.round(blob.size / 1024) + " KB)...", "loading");
      const up = await uploadToDrive(blob, file.name);
      data.imageUrl = up.imageUrl;
      data.imageId = up.fileId;
    }
    setMsg(msg, "Saving item...", "loading");
    data.updatedAt = serverTimestamp();
    if (editingId) {
      await updateDoc(doc(db, ITEMS_COLLECTION, editingId), data);
    } else {
      if (!data.imageUrl) { data.imageUrl = ""; data.imageId = ""; }
      data.createdAt = serverTimestamp();
      await addDoc(collection(db, ITEMS_COLLECTION), data);
    }
    const wasEdit = !!editingId;
    resetForm();
    await loadItems();
    setMsg(msg, wasEdit ? "Item updated." : "Item added.", "ok");
  } catch (err) {
    setMsg(msg, "Error: " + (err.code || err.message), "error");
  } finally {
    $("save").disabled = false;
  }
});

async function removeItem(id) {
  const item = items.find((i) => i.id === id);
  if (!item || !confirm('Delete "' + item.title + '"? This cannot be undone.')) return;
  try {
    await deleteDoc(doc(db, ITEMS_COLLECTION, id));
    if (editingId === id) resetForm();
    await loadItems();
    setMsg($("msg"), "Item deleted.", "ok");
  } catch (err) {
    setMsg($("msg"), "Delete failed: " + (err.code || err.message), "error");
  }
}
