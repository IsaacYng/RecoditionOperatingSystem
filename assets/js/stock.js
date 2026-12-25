import { ITEMS_COLLECTION, PAGE_SIZE } from "./config.js";
import { db } from "./firebase.js";
import { compressImage, uploadToDrive } from "./drive-upload.js";
import { collection, addDoc, updateDoc, deleteDoc, doc, getDocs, query, orderBy, limit, startAfter, serverTimestamp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { $, setMsg, session, canWrite, table, showPhoto, money, h } from "./ui.js";

let items = [];
let lastDoc = null;
let hasMore = false;
let editingId = null;

export const loadStock = () => { $("add-btn").hidden = !canWrite("items"); return loadItems(true); };
export function resetStock() { items = []; $("list").replaceChildren(); closeForm(); }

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

function render() {
  const term = $("search").value.trim().toLowerCase();
  const status = $("filter").value;
  const shown = items.filter((i) => (status === "all" || i.status === status) && (!term || (i.title + " " + (i.description || "")).toLowerCase().includes(term)));
  $("list").replaceChildren(table(
    [["Title", (i) => i.title], ["Buy", (i) => money(i.buyPrice || 0)], ["Cost", (i) => money(i.expense || 0)], ["Sale", (i) => money(i.price || 0)], ["Status", (i) => h("span", { class: "badge " + i.status }, i.status)], ["Description", (i) => i.description]],
    shown, (i) => [
      ...(i.imageUrl ? [["View photo", () => showPhoto(i.imageUrl)]] : []),
      ...(canWrite("items") ? [["Edit", () => openForm(i)], [i.status === "sold" ? "Mark available" : "Mark sold", () => toggleStatus(i)]] : []),
      ...(session.role === "admin" ? [["Delete", () => removeItem(i), true]] : [])
    ], "secStock", "No other stock items."));
  $("count").textContent = items.length ? "Showing " + shown.length + " of " + items.length : "";
  $("more").hidden = !hasMore;
  loadTotal();
}

async function loadTotal() {
  const get = async (col) => (await getDocs(collection(db, col))).docs.map((d) => ({ id: d.id, col, ...d.data() }));
  try {
    const [ex, own, other] = await Promise.all([get("exchange"), get("own"), get(ITEMS_COLLECTION)]);
    const rows = [...ex, ...own].filter((b) => !b.sold);
    const n = rows.length + other.filter((i) => i.status !== "sold").length;
    $("total-stock").replaceChildren(h("h3", {}, "Total stock: " + n + " (Exchange " + ex.filter((b) => !b.sold).length + ", Own " + own.filter((b) => !b.sold).length + ", Other " + (n - rows.length) + ")"),
      table([["Source", (b) => b.col === "own" ? "Own" : "Showroom exchange"], ["Bike", (b) => b.brand + " " + b.modelName], ["Year", (b) => b.makeYear], ["Reg no", (b) => b.regNo], ["Value", (b) => money(b.col === "own" ? b.valuation || 0 : b.total ?? b.valuation ?? 0)]],
        rows, (b) => [
          ...(b.blueBookUrl ? [["View blue book", () => showPhoto(b.blueBookUrl)]] : []),
          ...(canWrite("items") ? [["Mark sold", async () => {
            if (!confirm("Mark " + b.regNo + " as sold?")) return;
            try { await updateDoc(doc(db, b.col, b.id), { sold: true, updatedAt: serverTimestamp() }); loadTotal(); }
            catch (err) { setMsg($("msg"), "Could not update: " + (err.code || err.message), "error"); }
          }]] : [])
        ], "secStock", "No bikes in stock."));
  } catch (err) { $("total-stock").textContent = "Could not load total stock: " + (err.code || err.message); }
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
    $("buyPrice").value = item.buyPrice || "";
    $("expense").value = item.expense || "";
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
    const data = { title, price, buyPrice: Number($("buyPrice").value) || 0, expense: Number($("expense").value) || 0, description: $("description").value.trim(), status: $("status").value };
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
