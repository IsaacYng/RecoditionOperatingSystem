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
    { section: "Blue book & ownership", name: "blueBookHolder", label: "Who holds the blue book", type: "select", options: ["Seller", "Yatayat", "Recondition", "Other"].map((o) => [o, o]) },
    { name: "ownership", label: "Ownership transferred", type: "select", options: [["no", "No"], ["yes", "Yes"]] },
    { name: "followUpDate", label: "Follow-up date", type: "date", showIf: (v) => v.ownership === "no" },
    { name: "followUpRemarks", label: "Follow-up remarks", type: "textarea", showIf: (v) => v.ownership === "no" }
  ],
  photo: { label: "Blue book photo", url: "blueBookUrl", id: "blueBookId" },
  searchKeys: ["sellerName", "mobile", "brand", "modelName", "regNo"],
  cols: [["Seller", (e) => e.sellerName], ["Mobile", (e) => e.mobile], ["Bike", (e) => e.brand + " " + e.modelName], ["Year", (e) => e.makeYear], ["Reg no", (e) => e.regNo],
    ["Buy", (e) => money(e.valuation || 0)], ["Cost", (e) => money(e.expense || 0)], ["Sale", (e) => e.salePrice ? money(e.salePrice) : ""],
    ["Blue book", (e) => e.blueBookHolder], ["Transfer", (e) => e.ownership === "yes" ? "Yes" : "No"], ["Follow-up", (e) => e.followUpDate]]
});
export const loadOwn = () => crud.load();
export const resetOwn = () => crud.reset();
