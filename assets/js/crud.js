import { collection, addDoc, updateDoc, deleteDoc, doc, getDocs, query, orderBy, limit, serverTimestamp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { db } from "./firebase.js";
import { h, btn, setMsg, session, canWrite } from "./ui.js";
import { processPhoto } from "./drive-upload.js";

/** Generic add / edit / delete / search list used by Exchange and Ledger. */
export function createCrud(cfg) {
  const root = document.getElementById(cfg.root);
  let items = [], editingId = null;
  const inputs = {};
  const msg = h("div", { class: "status", hidden: true });
  const search = h("input", { type: "search", placeholder: "Search..." });
  const count = h("div", { class: "count" });
  const list = h("div");
  const title = h("h3", {});
  const form = h("form", { class: "panel", hidden: true }, title);

  cfg.fields.forEach((f) => {
    let input;
    if (f.type === "select") input = h("select", {}, f.options.map(([v, l]) => h("option", { value: v }, l)));
    else if (f.type === "textarea") input = h("textarea", { maxlength: 300 });
    else input = h("input", { type: f.type || "text", step: f.step, min: f.min, max: f.max, maxlength: f.maxlength, list: f.list, required: f.required });
    inputs[f.name] = input;
    form.append(h("label", {}, f.label + (f.required ? " *" : ""), input));
  });

  let photoInput = null, preview = null;
  if (cfg.photo) {
    photoInput = h("input", { type: "file", accept: "image/*" });
    preview = h("img", { class: "preview", alt: "", hidden: true });
    photoInput.addEventListener("change", () => {
      const f = photoInput.files[0];
      if (f) { preview.src = URL.createObjectURL(f); preview.hidden = false; }
    });
    form.append(h("label", {}, cfg.photo.label, photoInput), preview);
  }
  const save = h("button", { class: "btn", type: "submit" }, "Save");
  form.append(h("p", {}, save, " ", btn("Cancel", "", closeForm)));

  function closeForm() {
    editingId = null; form.reset(); form.hidden = true;
    if (preview) preview.hidden = true;
  }
  function openForm(item) {
    closeForm(); form.hidden = false;
    title.textContent = (item ? "Edit " : "Add ") + cfg.noun;
    if (item) {
      editingId = item.id;
      cfg.fields.forEach((f) => (inputs[f.name].value = item[f.name] ?? (f.options ? f.options[0][0] : "")));
      if (cfg.photo && item[cfg.photo.url]) { preview.src = item[cfg.photo.url]; preview.hidden = false; }
    } else if (cfg.defaults) {
      Object.entries(cfg.defaults()).forEach(([k, v]) => (inputs[k].value = v));
    }
    form.scrollIntoView({ behavior: "smooth" });
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const data = {};
    for (const f of cfg.fields) {
      const v = inputs[f.name].value.trim();
      data[f.name] = f.type === "number" ? Number(v) : v;
    }
    const bad = cfg.validate && cfg.validate(data);
    if (bad) return setMsg(msg, bad, "error");
    save.disabled = true;
    try {
      const file = photoInput && photoInput.files[0];
      if (file) {
        const up = await processPhoto(file, (t) => setMsg(msg, t, "loading"));
        data[cfg.photo.url] = up.imageUrl;
        data[cfg.photo.id] = up.fileId;
      } else if (!editingId && cfg.photo) {
        data[cfg.photo.url] = ""; data[cfg.photo.id] = "";
      }
      setMsg(msg, "Saving...", "loading");
      data.updatedAt = serverTimestamp();
      const wasEdit = !!editingId;
      if (wasEdit) await updateDoc(doc(db, cfg.col, editingId), data);
      else { data.createdAt = serverTimestamp(); await addDoc(collection(db, cfg.col), data); }
      closeForm();
      await load();
      setMsg(msg, wasEdit ? "Updated." : "Added.", "ok");
    } catch (err) {
      setMsg(msg, "Error: " + (err.code || err.message), "error");
    } finally { save.disabled = false; }
  });

  function makeRow(item) {
    const [t, ...lines] = cfg.row(item);
    const info = h("div", { class: "info" }, h("strong", {}, t), lines.map((l) => h("div", { class: "muted" }, l)));
    const kids = [];
    if (cfg.photo && item[cfg.photo.url]) kids.push(h("img", { src: item[cfg.photo.url], alt: "", loading: "lazy" }));
    kids.push(info);
    if (canWrite(cfg.col)) kids.push(btn("Edit", "", () => openForm(item)));
    if (session.role === "admin") kids.push(btn("Delete", "btn danger", () => remove(item)));
    return h("div", { class: "row" }, kids);
  }
  function render() {
    const term = search.value.trim().toLowerCase();
    const shown = items.filter((i) => !term || cfg.searchKeys.some((k) => String(i[k] ?? "").toLowerCase().includes(term)));
    list.replaceChildren(...shown.map(makeRow));
    count.textContent = items.length ? "Showing " + shown.length + " of " + items.length : "No records yet. Tap + Add " + cfg.noun + ".";
  }
  async function remove(item) {
    if (!confirm("Delete this " + cfg.noun + "? This cannot be undone.")) return;
    try {
      await deleteDoc(doc(db, cfg.col, item.id));
      items = items.filter((i) => i.id !== item.id);
      render(); cfg.onChange && cfg.onChange(items);
      setMsg(msg, "Deleted.", "ok");
    } catch (err) {
      setMsg(msg, err.code === "permission-denied" ? "Only the admin can delete records." : "Delete failed: " + (err.code || err.message), "error");
    }
  }
  async function load() {
    addBtn.hidden = !canWrite(cfg.col);
    try {
      const snap = await getDocs(query(collection(db, cfg.col), orderBy(cfg.sort || "createdAt", "desc"), limit(500)));
      items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      render(); cfg.onChange && cfg.onChange(items);
    } catch (err) { setMsg(msg, "Could not load: " + (err.code || err.message), "error"); }
  }

  const addBtn = btn("+ Add " + cfg.noun, "btn", () => openForm(null));
  search.addEventListener("input", render);
  root.append(h("div", { class: "toolbar" }, search, addBtn), form, msg, count, list);
  return { load, getItems: () => items, reset() { items = []; list.replaceChildren(); closeForm(); } };
}
