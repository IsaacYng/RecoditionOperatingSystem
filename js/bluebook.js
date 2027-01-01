// "Add blue book" from a record. Recondition and viewer uploads wait for approval.
import { collection, doc, getDoc, getDocs, setDoc, updateDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { db, auth } from "./firebase.js";
import { h, btn, setMsg, session } from "./ui.js";
import { ask, toast } from "./dialog.js";
import { createScanner, viewScan } from "./scan.js";
import { uploadToDrive } from "./drive-upload.js";
import { trashPhoto } from "./photo.js";
import { logActivity } from "./log.js";

export const canApprove = (col) => session.role === "admin" || (session.role === "showroom" && col === "exchange");
const request = (col, id) => doc(db, "bluebook_requests", col + "_" + id);
const drive = (fileId) => "https://lh3.googleusercontent.com/d/" + fileId;
const popup = (title, ...kids) => {
  const box = h("div", { class: "ent-back" }, h("div", { class: "ent-box", role: "dialog", "aria-label": title },
    h("div", { class: "ent-head" }, h("h3", {}, title), h("button", { type: "button", class: "ent-x", "aria-label": "Close", onclick: () => box.remove() }, "\u00d7")),
    h("div", { class: "ent-list" }, ...kids)));
  document.getElementById("app").querySelector(".sec:not([hidden])").append(box);
  return box;
};

export async function addBlueBook(col, item) {
  const direct = canApprove(col);
  let old = null;
  if (!direct) {
    try { old = (await getDoc(request(col, item.id))).data(); } catch { /* none yet */ }
    if (old?.status === "pending") return toast("A blue book is already waiting for approval.", "error");
  }
  const label = [item.customerName || item.sellerName, item.regNo].filter(Boolean).join(" - ");
  const scanner = createScanner(), note = h("div", { class: "status", hidden: true });
  const save = btn(direct ? "Save blue book" : "Send for approval", "btn bb-save", async () => {
    const wait = scanner.blocked();
    if (wait) return setMsg(note, wait, "error");
    const pdf = scanner.getPdf();
    if (!pdf) return setMsg(note, "Scan or choose a photo first.", "error");
    save.disabled = true;
    try {
      const up = await uploadToDrive(pdf, "Blue book - " + label);
      if (direct) await updateDoc(doc(db, col, item.id), { blueBookPdfId: up.fileId });
      else await setDoc(request(col, item.id), { col, recordId: item.id, label, fileId: up.fileId, by: auth.currentUser.uid, byEmail: auth.currentUser.email || "", status: "pending", reason: "", createdAt: serverTimestamp() });
      logActivity(direct ? "added blue book" : "sent blue book for approval", col, label);
      box.remove();
      toast(direct ? "Blue book saved." : "Sent. It will show after approval.");
      document.dispatchEvent(new CustomEvent("rms-reload"));
    } catch (e) {
      const why = e.code === "permission-denied" ? "Permission denied. The new Firebase rules are not published yet." : e.code || e.message;
      setMsg(note, "Not saved: " + why, "error"); toast("Not saved: " + why, "error"); save.disabled = false;
    }
  });
  const box = popup("Add blue book", h("p", { class: "muted" }, label),
    old?.status === "rejected" ? h("div", { class: "status error" }, "Last upload was rejected: " + old.reason) : "",
    scanner.el, note, save);
}

export async function pendingBlueBooks() {
  if (!canApprove("exchange")) return null; // not an approver
  const snap = await getDocs(collection(db, "bluebook_requests"));
  return snap.docs.map((d) => d.data()).filter((r) => r.status === "pending" && canApprove(r.col));
}

export function reviewBlueBooks(list) {
  const rows = list.map((r) => {
    const row = h("div", { class: "home-card" }, h("h3", {}, r.label || "Record"), h("p", { class: "muted" }, "From " + r.byEmail));
    const finish = async (work, done) => {
      row.querySelectorAll("button").forEach((b) => (b.disabled = true));
      try { await work(); row.remove(); toast(done); document.dispatchEvent(new CustomEvent("rms-reload")); }
      catch (e) { toast("Could not finish: " + (e.code || e.message), "error"); row.querySelectorAll("button").forEach((b) => (b.disabled = false)); }
    };
    row.append(h("div", { class: "bb-acts" }, btn("View", "", () => viewScan(r.fileId)),
      btn("Approve", "btn", () => finish(async () => {
        await updateDoc(doc(db, r.col, r.recordId), { blueBookPdfId: r.fileId });
        await updateDoc(request(r.col, r.recordId), { status: "approved", updatedAt: serverTimestamp() });
        logActivity("approved blue book", r.col, r.label);
      }, "Blue book approved.")),
      btn("Reject", "", async () => {
        const reason = await ask({ title: "Reject blue book", text: "Why is it rejected?", ok: "Reject", input: true });
        if (!reason?.trim()) return;
        finish(async () => {
          await updateDoc(request(r.col, r.recordId), { status: "rejected", reason: reason.trim(), updatedAt: serverTimestamp() });
          trashPhoto(drive(r.fileId));
          logActivity("rejected blue book", r.col, r.label);
        }, "Blue book rejected.");
      })));
    return row;
  });
  popup("Blue books to approve", ...(rows.length ? rows : [h("p", { class: "muted" }, "Nothing is waiting for approval.")]));
}
