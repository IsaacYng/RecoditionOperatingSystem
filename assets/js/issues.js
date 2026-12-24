import { collection, addDoc, updateDoc, doc, getDocs, query, orderBy, limit, serverTimestamp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { db, auth } from "./firebase.js";
import { h, btn, setMsg, session, canWrite } from "./ui.js";
import { processPhoto } from "./drive-upload.js";

const msg = h("div", { class: "status", hidden: true });
const list = h("div");
const bike = h("select", { required: true });
const text = h("textarea", { maxlength: 500, required: true });
const proof = h("input", { type: "file", accept: "image/*" });
const send = h("button", { class: "btn", type: "submit" }, "Send complaint");
const form = h("form", { class: "panel", hidden: true }, h("h3", {}, "New complaint"),
  h("label", {}, "Exchange bike", bike), h("label", {}, "Problem (e.g. tyre missing)", text),
  h("label", {}, "Proof photo (optional)", proof), h("p", {}, send));

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!bike.value || !text.value.trim()) return setMsg(msg, "Choose a bike and write the problem.", "error");
  send.disabled = true;
  try {
    const up = proof.files[0] ? await processPhoto(proof.files[0], (t) => setMsg(msg, t, "loading")) : null;
    await addDoc(collection(db, "issues"), {
      bikeId: bike.value, bikeName: bike.selectedOptions[0].textContent, text: text.value.trim(),
      proofUrl: up ? up.imageUrl : "", status: "open", reply: "", by: auth.currentUser.uid, createdAt: serverTimestamp()
    });
    form.reset();
    await loadIssues();
    setMsg(msg, "Complaint sent to showroom.", "ok");
  } catch (err) { setMsg(msg, "Could not send: " + (err.code || err.message), "error"); }
  finally { send.disabled = false; }
});

async function decide(id, status) {
  const reply = prompt("Reply (optional):", "");
  if (reply === null) return;
  try {
    await updateDoc(doc(db, "issues", id), { status, reply: reply.trim(), updatedAt: serverTimestamp() });
    await loadIssues();
  } catch (err) { setMsg(msg, "Could not update: " + (err.code || err.message), "error"); }
}

function row(id, c) {
  const info = h("div", { class: "info" }, h("strong", {}, c.bikeName), h("div", {}, c.text),
    h("div", { class: "muted" }, "Status: " + c.status + (c.reply ? " \u00b7 Showroom: " + c.reply : "")),
    c.proofUrl ? h("a", { href: c.proofUrl, target: "_blank", rel: "noopener" }, "View proof") : "");
  const acts = c.status === "open" && ["admin", "showroom"].includes(session.role)
    ? [btn("Approve", "btn", () => decide(id, "approved")), btn("Reject", "", () => decide(id, "rejected"))] : [];
  return h("div", { class: "row" }, info, acts);
}

export async function loadIssues() {
  form.hidden = !canWrite("issues");
  setMsg(msg, "");
  const get = (col) => getDocs(query(collection(db, col), orderBy("createdAt", "desc"), limit(300)));
  try {
    if (!form.hidden) {
      const ex = await get("exchange");
      bike.replaceChildren(...ex.docs.map((d) => h("option", { value: d.id }, d.data().brand + " " + d.data().modelName + " - " + d.data().regNo)));
    }
    const snap = await get("issues");
    list.replaceChildren(...(snap.size ? snap.docs.map((d) => row(d.id, d.data())) : [h("div", { class: "muted" }, "No complaints yet.")]));
  } catch (err) { setMsg(msg, "Could not load: " + (err.code || err.message), "error"); }
}
document.getElementById("issues-root").append(form, msg, list);
export const resetIssues = () => { list.replaceChildren(); form.reset(); setMsg(msg, ""); };
