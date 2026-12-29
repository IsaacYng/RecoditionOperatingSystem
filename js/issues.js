import { logActivity } from "./log.js";
import { collection, addDoc, updateDoc, deleteDoc, doc, getDocs, query, orderBy, limit, serverTimestamp, arrayUnion } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { db, auth } from "./firebase.js";
import { h, btn, setMsg, session, canWrite, table, showPhoto, skeleton } from "./ui.js";
import { ask } from "./dialog.js";
import { trashPhoto } from "./photo.js";
import { compressImage, uploadToDrive } from "./drive-upload.js";

// Complaints are never overwritten: every step is added to "history" and every proof file is kept.
const TYPES = ["Payment", "Naamsari (pass)", "Blue book", "Other"];
const MIME = { heic: "image/heic", heif: "image/heif", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", pdf: "application/pdf", csv: "text/csv", txt: "text/plain",
  xls: "application/vnd.ms-excel", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" };
const ext = (name) => name.split(".").pop().toLowerCase();

const msg = h("div", { class: "status", hidden: true }), formMsg = h("div", { class: "status", hidden: true }), list = h("div");
const type = h("select", {}, TYPES.map((t) => h("option", { value: t }, t)));
const otherType = h("input", { maxlength: 60, placeholder: "Which kind of problem?" });
const otherBox = h("label", { hidden: true }, "Remarks (Other)", otherType);
const showOther = () => (otherBox.hidden = type.value !== "Other");
type.addEventListener("change", showOther);
const typeValue = () => (type.value === "Other" && otherType.value.trim() ? "Other: " + otherType.value.trim() : type.value);
const topic = h("input", { maxlength: 80, required: true, placeholder: "e.g. Payment not matching" });
const text = h("textarea", { maxlength: 1000, required: true, placeholder: "What happened?" });
const proof = h("input", { type: "file", multiple: true, accept: Object.keys(MIME).map((e) => "." + e).join(",") });
const picked = h("div", { class: "muted" });
const title = h("h3", {});
const send = h("button", { class: "btn", type: "submit" }, "Submit");
let editing = null, mode = "new";
const close = () => { form.hidden = true; form.reset(); otherBox.hidden = true; picked.textContent = ""; editing = null; setMsg(formMsg, ""); };
const form = h("form", { class: "panel modal", hidden: true }, title,
  h("label", {}, "Type", type), otherBox, h("label", {}, "Topic", topic), h("label", {}, "Description", text),
  h("label", {}, "Evidence: photos, PDF, Excel, Word (you can choose many)", proof), picked, formMsg, h("p", {}, send, btn("Cancel", "", close)));
const addBtn = btn("+ New complaint", "btn", () => open(null, "new"));

// old complaints had one photo in proofUrl
const filesOf = (c) => [...(c.proofUrl ? [{ url: c.proofUrl, name: "Proof photo", mime: "image/jpeg" }] : []), ...(c.files || [])];
const snapshot = (c, action, extra = {}) => ({ at: Date.now(), by: session.role, action, type: c.type || "Other", topic: c.topic || "", text: c.text || "", reply: c.reply || "", ...extra });
// complaints made before history existed get their first state saved before anything changes
const historyFor = (c, entry) => arrayUnion(...(c.history?.length ? [] : [snapshot(c, "earlier", { at: 0, files: filesOf(c) })]), entry);

function open(c, m) {
  close(); editing = c; mode = m; form.hidden = false;
  title.textContent = { new: "New complaint", edit: "Edit complaint", resubmit: "Resubmit complaint" }[m];
  if (!c) return;
  const saved = c.type || "Other";
  type.value = saved.startsWith("Other") ? "Other" : saved; otherType.value = saved.startsWith("Other: ") ? saved.slice(7) : ""; showOther(); topic.value = c.topic || ""; text.value = c.text;
  if (filesOf(c).length) picked.textContent = filesOf(c).length + " earlier file(s) are kept. New files are added.";
}
proof.addEventListener("change", () => (picked.textContent = [...proof.files].map((f) => f.name).join(", ")));

async function upload(file, i, total, label = type.value + " - " + topic.value.trim(), status = formMsg) {
  const mime = MIME[ext(file.name)] || file.type;
  if (!Object.values(MIME).includes(mime)) throw new Error(file.name + ": this file type is not allowed.");
  const image = mime.startsWith("image/");
  const blob = image ? await compressImage(file) : new Blob([file], { type: mime });
  if (blob.size > 8 * 1024 * 1024) throw new Error(file.name + " is bigger than 8 MB.");
  setMsg(status, "Uploading file " + (i + 1) + " of " + total + "...", "loading");
  const up = await uploadToDrive(blob, "Complaint - " + label + " - " + file.name.replace(/\.[^.]+$/, ""));
  return { url: up.imageUrl, name: file.name, mime: image ? "image/jpeg" : mime };
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!topic.value.trim() || !text.value.trim()) return setMsg(formMsg, "Fill topic and description.", "error");
  send.disabled = true;
  const added = [];
  try {
    const chosen = [...proof.files];
    for (let i = 0; i < chosen.length; i++) added.push(await upload(chosen[i], i, chosen.length));
    const fields = { type: typeValue(), topic: topic.value.trim(), text: text.value.trim() };
    if (editing) {
      const action = mode === "resubmit" ? "resubmitted" : "edited";
      const data = { ...fields, files: [...(editing.files || []), ...added], updatedAt: serverTimestamp(),
        history: historyFor(editing, snapshot({ ...editing, ...fields, reply: "" }, action, { files: added })) };
      if (mode === "resubmit") data.status = "open";
      await updateDoc(doc(db, "issues", editing.id), data);
    } else {
      await addDoc(collection(db, "issues"), { ...fields, files: added, history: [snapshot(fields, "submitted", { files: added })],
        status: "open", reply: "", by: auth.currentUser.uid, createdAt: serverTimestamp() });
    }
    logActivity(editing ? mode : "submitted", "issues", fields.topic);
    close();
    await loadIssues();
    setMsg(msg, "Saved.", "ok");
  } catch (err) {
    added.forEach((f) => trashPhoto(f.url)); // nothing was saved, so these uploads are not needed
    setMsg(formMsg, "Could not save: " + (err.code || err.message), "error");
  } finally { send.disabled = false; }
});

// reply plus proof (photos or PDF) when a complaint is rejected
function askRejection(c) {
  const reply = h("textarea", { rows: 3, maxlength: 500, required: true });
  const picker = h("input", { type: "file", accept: "image/*,application/pdf", multiple: !/; wv\)/.test(navigator.userAgent) });
  const note = h("div", { class: "status", hidden: true });
  const ok = h("button", { type: "submit", class: "btn" }, "Reject");
  const cancel = btn("Cancel", "", () => box.remove());
  const box = h("form", { class: "panel modal reject-form" }, h("h3", {}, "Reject complaint"),
    h("label", {}, "Reason *", reply), h("label", {}, "Proof: photo or PDF", picker), note, h("p", {}, ok, " ", cancel));
  box.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!reply.value.trim()) return setMsg(note, "Write the reason.", "error");
    ok.disabled = cancel.disabled = true;
    const added = [];
    try {
      const files = [...picker.files];
      for (let i = 0; i < files.length; i++) added.push(await upload(files[i], i, files.length, "Rejection - " + c.topic, note));
      await change(c, "rejected", reply.value.trim(), added);
      box.remove();
    } catch (err) {
      added.forEach((f) => trashPhoto(f.url));
      setMsg(note, "Could not reject: " + (err.code || err.message), "error");
      ok.disabled = cancel.disabled = false;
    }
  });
  document.getElementById("app").append(box);
  reply.focus();
}

async function change(c, status, given, files = []) {
  if (status === "rejected" && given === true) return askRejection(c);
  const data = { status, updatedAt: serverTimestamp() };
  if (given === true) {
    const reply = await ask({ title: "Approve complaint", text: "Reply to recondition", ok: "Approve", input: true });
    if (reply === null) return;
    data.reply = reply.trim();
  } else if (typeof given === "string") data.reply = given;
  data.history = historyFor(c, snapshot({ ...c, reply: data.reply || "" }, status, { files }));
  try { await updateDoc(doc(db, "issues", c.id), data); logActivity(status, "issues", c.topic); await loadIssues(); }
  catch (err) {
    if (status === "rejected") throw err; // the reject form shows it
    setMsg(msg, "Could not update: " + (err.code || err.message), "error");
  }
}
async function remove(c) {
  if (!(await ask({ title: "Delete this complaint?", text: "Its history and files are removed too.", ok: "Delete", danger: true }))) return;
  try { await deleteDoc(doc(db, "issues", c.id)); logActivity("deleted", "issues", c.topic); filesOf(c).forEach((f) => trashPhoto(f.url)); await loadIssues(); }
  catch (err) { setMsg(msg, "Could not delete: " + (err.code || err.message), "error"); }
}

/* ---- Details, files and history ---- */
const view = h("div", { class: "panel modal", hidden: true });
const openFile = (f) => showPhoto(f.url, f.name, f.mime);
const chips = (files) => h("div", { class: "files" }, files.map((f) => btn((f.mime.startsWith("image/") ? "\ud83d\uddbc " : "\ud83d\udcc4 ") + f.name, "", () => openFile(f))));
function details(c) {
  const steps = c.history?.length ? c.history : [snapshot(c, "submitted", { at: 0 })];
  view.replaceChildren(h("h3", {}, c.topic || c.bikeName || "Complaint"),
    h("div", { class: "muted" }, (c.type || "Other") + " \u00b7 " + c.status + (c.bikeName ? " \u00b7 " + c.bikeName : "")),
    h("p", {}, c.text), chips(filesOf(c)), h("h4", {}, "History"),
    ...steps.map((s) => h("div", { class: "step" }, h("strong", {}, s.action + " by " + s.by), h("small", {}, s.at ? new Date(s.at).toLocaleString() : "before history"),
      h("div", {}, s.topic + ": " + s.text), s.reply ? h("div", { class: "muted" }, "Reply: " + s.reply) : "", s.files?.length ? chips(s.files) : "")),
    btn("Close", "btn", () => (view.hidden = true)));
  view.hidden = false;
}

function actions(c) {
  const admin = session.role === "admin", a = [["View details & history", () => details(c)]];
  const mine = admin || (session.role === "recondition" && c.by === auth.currentUser.uid);
  if (c.status === "open" && (admin || session.role === "showroom"))
    a.push(["Approve", () => change(c, "approved", true)], ["Reject", () => change(c, "rejected", true)]);
  if (mine && c.status === "approved") a.push(["Mark solved", () => change(c, "solved")]);
  if (mine && ["approved", "rejected"].includes(c.status)) a.push(["Resubmit", () => open(c, "resubmit")]);
  if (admin) a.push(["Edit", () => open(c, "edit")], ["Delete", () => remove(c), true]);
  return a;
}
const cols = [["Type", (c) => c.type || "Other"], ["Topic", (c) => c.topic], ["Status", (c) => h("span", { class: "badge " + c.status }, c.status)],
  ["Files", (c) => filesOf(c).length || ""], ["Description", (c) => c.text], ["Showroom reply", (c) => c.reply]];

export async function loadIssues() {
  addBtn.hidden = !canWrite("issues");
  setMsg(msg, "");
  if (!list.childElementCount) list.replaceChildren(skeleton());
  try {
    const snap = await getDocs(query(collection(db, "issues"), orderBy("createdAt", "desc"), limit(300)));
    list.replaceChildren(table(cols, snap.docs.map((d) => ({ id: d.id, ...d.data() })), actions, "secIssues", "No complaints yet."));
  } catch (err) { list.replaceChildren(); setMsg(msg, "Could not load: " + (err.code || err.message), "error"); }
}
document.getElementById("issues-root").append(h("div", { class: "toolbar" }, addBtn), form, view, msg, list);
export const resetIssues = () => { list.replaceChildren(); view.hidden = true; close(); setMsg(msg, ""); };
