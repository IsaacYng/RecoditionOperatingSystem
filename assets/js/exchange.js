import { createCrud } from "./crud.js";
import { money } from "./ui.js";

const crud = createCrud({
  col: "exchange", root: "exchange-root", noun: "exchange",
  fields: [
    { name: "brand", label: "Brand", maxlength: 40, required: true },
    { name: "modelName", label: "Model name", maxlength: 60, required: true },
    { name: "makeYear", label: "Model make year", type: "number", min: 1970, max: 2100, step: 1, required: true },
    { name: "regNo", label: "Registration no.", maxlength: 30, required: true },
    { name: "valuation", label: "Valuation (Rs.)", type: "number", min: 0, step: "any", required: true },
    { name: "blueBook", label: "Blue book", type: "select", options: [["received", "Received"], ["pending", "Pending / not received"]] }
,
    { name: "payment", label: "Payment from recondition", type: "select", options: [["pending", "Not received"], ["partial", "Partly received"], ["received", "Received"]] },
    { name: "paidAmount", label: "Amount received (Rs.)", type: "number", min: 0, step: "any" },
    { name: "paidDate", label: "Payment date", type: "date" }
  ],
  photo: { label: "Blue book photo (optional)", url: "blueBookImageUrl", id: "blueBookImageId" },
  searchKeys: ["brand", "modelName", "regNo", "makeYear"],
  validate: (d) => {
    if (!d.brand || !d.modelName || !d.regNo) return "Brand, model name and registration no. are required.";
    if (!Number.isInteger(d.makeYear) || d.makeYear < 1970 || d.makeYear > new Date().getFullYear() + 1) return "Enter a valid model make year.";
    if (!Number.isFinite(d.valuation) || d.valuation < 0) return "Enter a valid valuation.";
    d.regNo = d.regNo.toUpperCase();
    return null;
  },
  row: (e) => [
    e.brand + " " + e.modelName + " (" + e.makeYear + ")",
    "Reg no: " + e.regNo + " \u00b7 Valuation: " + money(e.valuation),
    "Blue book: " + (e.blueBook === "received" ? "Received" : "Pending"),
    "Payment: " + ({ partial: "Partly received", received: "Received" }[e.payment] || "Not received") + " \u00b7 " + money(e.paidAmount) + (e.paidDate ? " on " + e.paidDate : "")
  ]
});
export const loadExchange = () => crud.load();
export const resetExchange = () => crud.reset();
