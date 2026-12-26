import { trashPhoto } from "./photo.js";
import { ask } from "./dialog.js";
import { collection, addDoc, updateDoc, deleteDoc, doc, getDocs, query, orderBy, limit, serverTimestamp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { db, auth } from "./firebase.js";
import { h, btn, setMsg, session, canWrite, table, showPhoto, skeleton } from "./ui.js";
import { processPhoto } from "./drive-upload.js";

const msg = h("div", { class: "status", hidden: true });
const list = h("div");
const bike = h("select", { required: true });
const topic = h("input", { maxlength: 80, required: true, placeholder: "e.g. Tyre missing" });
const text = h("textarea", { maxlength: 500, required: true, placeholder: "What happened?" });
const proof = h("input", { type: "file", accept: "image/*" });
const preview = h("img", { class: "preview", alt: "Evidence", hidden: true });
const title = h("h3", {});
const send = h("button", { class: "btn", type: "submit" }, "Submit");
const formMsg = h("div", { class: "status", hidden: true });
let editing = null, mode = "new";
const close = () => { form.hidden = true; form.reset(); preview.hidden = true; editing = null; setMsg(formMsg, ""); };
const form = h("form", { class: "panel modal", hidden: true }, title,
  h("label", {}, "Exchange bike", bike), h("label", {}, "Topic", topic), h("label", {}, "Description", text),
  h("label", {}, "Evidence photo", proof), preview, formMsg, h("p", {}, send, " ", btn("Cancel", "", close)));
const addBtn = btn("+ New complaint", "btn", () => open(null, "new"));

function open(c, m) {
  close(); editing = c; mode = m; form.hidden = false;
  title.textContent = { new: "New complaint", edit: "Edit complaint", resubmit: "Resubmit complaint" }[m];
  if (!c) return;
  if (![...bike.options].some((o) => o.value === c.bikeId)) bike.append(h("option", { value: c.bikeId }, c.bikeName));
  bike.value = c.bikeId; topic.value = c.topic || ""; text.value = c.text;
  if (c.proofUrl) { preview.src = c.proofUrl; preview.hidden = false; }
}
proof.addEventListener("change", () => {
  if (proof.files[0]) { preview.src = URL.createObjectURL(proof.files[0]); preview.hidden = false; }
});

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!bike.value || !topic.value.trim() || !text.value.trim()) return setMsg(formMsg, "Fill bike, topic and description.", "error");
  send.disabled = true;
  try {
    const up = proof.files[0] ? await processPhoto(proof.files[0], (t) => setMsg(formMsg, t, "loading"), "Complaint - " + bike.selectedOptions[0].textContent + " - " + topic.value.trim()) : null;
    const data = {
      bikeId: bike.value, bikeName: bike.selectedOptions[0].textContent, topic: topic.value.trim(), text: text.value.trim(),
      proofUrl: up ? up.imageUrl : editing?.proofUrl || "", updatedAt: serverTimestamp()
    };
    if (mode === "resubmit") data.status = "open";
    if (editing) await updateDoc(doc(db, "issues", editing.id), data);
    if (up && editing?.proofUrl) trashPhoto(editing.proofUrl);
    else await addDoc(collection(db, "issues"), { ...data, status: "open", reply: "", by: auth.currentUser.uid, createdAt: serverTimestamp() });
    close();
    await loadIssues();
    setMsg(msg, "Saved.", "ok");
  } catch (err) { setMsg(formMsg, "Could not save: " + (err.code || err.message), "error"); }
  finally { send.disabled = false; }
});

async function change(id, status, askReply) {
  const data = { status, updatedAt: serverTimestamp() };
  if (askReply) {
    const reply = await ask({ title: status === "approved" ? "Approve complaint" : "Reject complaint", text: "Reply to recondition", ok: status === "approved" ? "Approve" : "Reject", input: true });
    if (reply === null) return;
    data.reply = reply.trim();
  }
  try { await updateDoc(doc(db, "issues", id), data); await loadIssues(); }
  catch (err) { setMsg(msg, "Could not update: " + (err.code || err.message), "error"); }
}
async function remove(id, proofUrl) {
  if (!(await ask({ title: "Delete this complaint?", text: "This cannot be undone.", ok: "Delete", danger: true }))) return;
  try { await deleteDoc(doc(db, "issues", id));
    trashPhoto(proofUrl); await loadIssues(); }
  catch (err) { setMsg(msg, "Could not delete: " + (err.code || err.message), "error"); }
}

function actions(c) {
  const admin = session.role === "admin", a = [];
  const mine = admin || (session.role === "recondition" && c.by === auth.currentUser.uid);
  if (c.proofUrl) a.push(["View proof", () => showPhoto(c.proofUrl)]);
  if (c.status === "open" && (admin || session.role === "showroom"))
    a.push(["Approve", () => change(c.id, "approved", true)], ["Reject", () => change(c.id, "rejected", true)]);
  if (mine && c.status === "approved") a.push(["Mark solved", () => change(c.id, "solved")]);
  if (mine && ["approved", "rejected"].includes(c.status)) a.push(["Resubmit", () => open(c, "resubmit")]);
  if (admin) a.push(["Edit", () => open(c, "edit")], ["Delete", () => remove(c.id, c.proofUrl), true]);
  return a;
}
const cols = [["Topic", (c) => c.topic], ["Bike", (c) => c.bikeName], ["Status", (c) => h("span", { class: "badge " + c.status }, c.status)], ["Description", (c) => c.text], ["Showroom reply", (c) => c.reply]];

export async function loadIssues() {
  addBtn.hidden = !canWrite("issues");
  setMsg(msg, "");
  if (!list.childElementCount) list.replaceChildren(skeleton());
  const get = (col) => getDocs(query(collection(db, col), orderBy("createdAt", "desc"), limit(300)));
  try {
    if (canWrite("issues")) {
      const ex = await get("exchange");
      bike.replaceChildren(...ex.docs.map((d) => h("option", { value: d.id }, d.data().brand + " " + d.data().modelName + " - " + d.data().regNo)));
    }
    const snap = await get("issues");
    list.replaceChildren(table(cols, snap.docs.map((d) => ({ id: d.id, ...d.data() })), actions, "secIssues", "No complaints yet."));
  } catch (err) { list.replaceChildren(); setMsg(msg, "Could not load: " + (err.code || err.message), "error"); }
}
document.getElementById("issues-root").append(h("div", { class: "toolbar" }, addBtn), form, msg, list);
export const resetIssues = () => { list.replaceChildren(); close(); setMsg(msg, ""); };
