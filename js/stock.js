import { viewScan } from "./scan.js";
import { logActivity } from "./log.js";
import { ask, toast } from "./dialog.js";
import { db } from "./firebase.js";
import { collection, updateDoc, doc, getDocs, serverTimestamp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { $, canWrite, table, showPhoto, money, h, skeleton } from "./ui.js";

export const loadStock = () => {
  if (!$("total-stock").childElementCount) $("total-stock").replaceChildren(skeleton());
  return loadTotal();
};
export const resetStock = () => { $("total-stock").replaceChildren(); saleForm.hidden = true; };

async function loadTotal() {
  const get = async (col) => (await getDocs(collection(db, col))).docs.map((d) => ({ id: d.id, col, ...d.data() }));
  try {
    const [ex, own] = await Promise.all([get("exchange"), get("own")]);
    const rows = [...ex, ...own].filter((b) => !b.sold);
    const gone = [...ex, ...own].filter((b) => b.sold).sort((x, y) => (y.soldDate || "").localeCompare(x.soldDate || ""));
    const n = rows.length;
    $("total-stock").replaceChildren(h("h3", {}, "Total stock: " + n + " (Exchange " + ex.filter((b) => !b.sold).length + ", Own " + own.filter((b) => !b.sold).length + ")"),
      table([["Source", (b) => b.col === "own" ? "Own" : "Showroom exchange"], ["Bike", (b) => b.brand + " " + b.modelName], ["Year", (b) => b.makeYear], ["Reg no", (b) => b.regNo], ["Value", (b) => money(b.col === "own" ? b.valuation || 0 : b.total ?? b.valuation ?? 0)]],
        rows, (b) => [
          ["View blue book", () => preview(b)],
          ...(canWrite("own") ? [["Mark sold", () => sell(b)]] : [])
        ], "secStock", "No bikes in stock."));
    const cost = (b) => (b.col === "own" ? b.valuation || 0 : b.total ?? b.valuation ?? 0) + (b.expense || 0);
    const profit = (b) => b.salePrice ? b.salePrice - cost(b) : null;
    $("total-stock").append(h("h3", {}, "Sold: " + gone.length + " \u00b7 Profit " + money(gone.reduce((n, b) => n + (profit(b) || 0), 0))),
      table([["Sold date", (b) => b.soldDate], ["Source", (b) => b.col === "own" ? "Own" : "Showroom exchange"], ["Bike", (b) => b.brand + " " + b.modelName], ["Reg no", (b) => b.regNo],
        ["Cost", (b) => money(cost(b))], ["Sale", (b) => b.salePrice ? money(b.salePrice) : ""], ["Profit", (b) => profit(b) === null ? "" : money(profit(b))]],
        gone, (b) => [["View blue book", () => preview(b)], ...(canWrite("own") ? [["Edit sale", () => sell(b)], ["Move back to stock", async () => (await ask({ title: "Move back to stock?", text: b.regNo, ok: "Move back" })) && save(b, { sold: false })]] : [])], "secStock", "Nothing sold yet."));
  } catch (err) { $("total-stock").textContent = "Could not load total stock: " + (err.code || err.message); }
}

async function save(b, data) {
  try { await updateDoc(doc(db, b.col, b.id), { ...data, updatedAt: serverTimestamp() }); logActivity(data.sold ? "sold" : "moved back to stock", b.col, b.regNo); saleForm.hidden = true; await loadTotal(); }
  catch (err) { toast("Could not update: " + (err.code || err.message), "error"); }
}
let selling = null;
const preview = (b) => b.blueBookPdfId ? viewScan(b.blueBookPdfId)
  : b.blueBookUrl || b.blueBookImageUrl ? showPhoto(b.blueBookUrl || b.blueBookImageUrl)
  : toast("No blue book saved for this bike yet.", "error");
const price = h("input", { type: "number", min: 1, step: "any", required: true }), extra = h("input", { type: "number", min: 0, step: "any" }), day = h("input", { type: "date", required: true });
const saleTitle = h("h3", {});
const saleForm = h("form", { class: "panel modal", hidden: true }, saleTitle, h("label", {}, "Sale price (Rs.)", price), h("label", {}, "Repair / other cost (Rs.)", extra), h("label", {}, "Sold date", day),
  h("p", {}, h("button", { class: "btn", type: "submit" }, "Save"), h("button", { type: "button", onclick: () => (saleForm.hidden = true) }, "Cancel")));
function sell(b) {
  selling = b; saleTitle.textContent = "Sell " + b.regNo;
  price.value = b.salePrice || ""; extra.value = b.expense || ""; day.value = b.soldDate || new Date().toLocaleDateString("en-CA");
  saleForm.hidden = false;
}
saleForm.addEventListener("submit", (e) => {
  e.preventDefault();
  save(selling, { sold: true, salePrice: Number(price.value), expense: Number(extra.value) || 0, soldDate: day.value });
});
$("secStock").append(saleForm);
