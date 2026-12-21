import { APP_NAME, ITEMS_COLLECTION, PAGE_SIZE } from "./config.js";
import { db } from "./firebase.js";
import { collection, query, orderBy, limit, startAfter, getDocs } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";

const $ = (id) => document.getElementById(id);
let items = [];
let lastDoc = null;
let hasMore = false;

document.title = APP_NAME;
$("app-name").textContent = APP_NAME;

function setState(text, type) {
  $("state").hidden = !text;
  $("state").textContent = text || "";
  $("state").className = "status " + (type || "");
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
  body.append(h, p, d, b);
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
  if (!items.length) setState("No items yet.", "");
  else if (!shown.length) setState("No items match your search.", "");
  else setState("");
  $("more").hidden = !hasMore;
}

async function load() {
  $("more").disabled = true;
  if (!items.length) setState("Loading...", "loading");
  try {
    const parts = [collection(db, ITEMS_COLLECTION), orderBy("createdAt", "desc")];
    if (lastDoc) parts.push(startAfter(lastDoc));
    parts.push(limit(PAGE_SIZE));
    const snap = await getDocs(query(...parts));
    snap.forEach((d) => items.push({ id: d.id, ...d.data() }));
    lastDoc = snap.docs.length ? snap.docs[snap.docs.length - 1] : lastDoc;
    hasMore = snap.size === PAGE_SIZE;
    render();
  } catch (err) {
    setState("Could not load items: " + (err.code || err.message), "error");
  } finally {
    $("more").disabled = false;
  }
}

$("search").addEventListener("input", render);
$("filter").addEventListener("change", render);
$("more").addEventListener("click", load);
load();
