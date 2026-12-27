import { timeline } from "./extras.js";
import { createCrud } from "./crud.js";
import { money } from "./ui.js";

// Recondition's own purchases. The showroom cannot read this collection.
const crud = createCrud({
  col: "own", root: "own-root", noun: "own bike",
  fields: [
    { section: "Seller", name: "sellerName", label: "Seller name", maxlength: 80, required: true },
    { name: "mobile", label: "Mobile no.", type: "tel", maxlength: 15 },
    { name: "altMobile", label: "Supporting no.", type: "tel", maxlength: 15 },
    { section: "Bike", name: "brand", label: "Brand", maxlength: 40, required: true },
    { name: "modelName", label: "Model", maxlength: 60, required: true },
    { name: "makeYear", label: "Make year", type: "number", min: 1970, max: 2100 },
    { name: "regNo", label: "Registration no.", maxlength: 30, required: true },
    { section: "Money", name: "valuation", label: "Buy price (Rs.)", type: "number", min: 0, step: "any", required: true },
    { name: "expense", label: "Repair / other cost (Rs.)", type: "number", min: 0, step: "any" },
    { name: "salePrice", label: "Sale price (Rs.)", type: "number", min: 0, step: "any" },
    { section: "Tax taken from customer", name: "taxAmount", label: "Tax amount (Rs.)", type: "number", min: 0, step: "any" },
    { name: "taxFrom", label: "Taken from (name)", maxlength: 80 },
    { name: "taxDate", label: "Tax taken on", type: "date" },
    { name: "taxNote", label: "Tax remarks", maxlength: 120 },
    { section: "Blue book & ownership", name: "blueBookHolder", label: "Who holds the blue book", type: "select", options: ["Seller", "Yatayat", "Recondition", "Other"].map((o) => [o, o]) },
    { name: "blueBookOther", label: "Remarks: who has the blue book?", type: "textarea", maxlength: 150, showIf: (v) => v.blueBookHolder === "Other" },
    { name: "ownership", label: "Ownership transferred", type: "select", options: [["no", "No"], ["yes", "Yes"]] },
  ],
  photo: { label: "Blue book photo", url: "blueBookUrl", id: "blueBookId" },
  unique: [["regNo", "Registration no.", ["own", "exchange"]]],
  validate: (d) => {
    if (d.taxAmount < 0) return "Tax cannot be negative.";
    if (d.taxAmount && !d.taxDate) d.taxDate = new Date().toLocaleDateString("en-CA");
    if (d.taxAmount && !d.taxFrom) d.taxFrom = d.sellerName;
  },
  searchKeys: ["sellerName", "mobile", "brand", "modelName", "regNo"],
  actions: [["Bike timeline", (e) => timeline(e, "own")]],
  cols: [["Seller", (e) => e.sellerName], ["Mobile", (e) => e.mobile], ["Bike", (e) => e.brand + " " + e.modelName], ["Year", (e) => e.makeYear], ["Reg no", (e) => e.regNo],
    ["Buy", (e) => money(e.valuation || 0)], ["Cost", (e) => money(e.expense || 0)], ["Sale", (e) => e.salePrice ? money(e.salePrice) : ""],
    ["Tax", (e) => e.taxAmount ? money(e.taxAmount) : ""], ["Blue book", (e) => e.blueBookOther ? "Other: " + e.blueBookOther : e.blueBookHolder], ["Transfer", (e) => e.ownership === "yes" ? "Yes" : "No"]]
});
export const loadOwn = () => crud.load();
export const resetOwn = () => crud.reset();
