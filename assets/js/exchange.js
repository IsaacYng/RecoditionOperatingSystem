import { partyKey, partyName } from "./party.js";
import { melaOptions, melaName } from "./mela.js";
import { timeline } from "./extras.js";
import { loadModels } from "./models.js";
import { createCrud } from "./crud.js";
import { money } from "./ui.js";

const crud = createCrud({
  col: "exchange", root: "exchange-root", noun: "exchange",
  fields: [
    { section: "Where", name: "melaId", label: "Mela", type: "select", options: melaOptions, blank: true },
    { section: "New purchase", name: "newModel", label: "New bike model (choose or type)", list: "dos-models", maxlength: 60, required: true },
    { name: "chassisNo", label: "New bike chassis no.", list: "dos-chassis", maxlength: 30 },
    { section: "Customer", name: "customerName", label: "Customer name", maxlength: 80, required: true },
    { name: "mobile", label: "Mobile no.", type: "tel", maxlength: 15, required: true },
    { name: "altMobile", label: "Supporting no.", type: "tel", maxlength: 15 },
    { name: "address", label: "Address", maxlength: 120 },
    { section: "Old exchange bike", name: "brand", label: "Brand", maxlength: 40 },
    { name: "modelName", label: "Model", maxlength: 60, required: true },
    { name: "makeYear", label: "Make year", type: "number", min: 1970, max: 2100, step: 1, required: true },
    { name: "regNo", label: "Registration no.", maxlength: 30, required: true },
    { name: "party", label: "Valuator / who takes the bike (blank = recondition, or Damak)", maxlength: 40 },
    { section: "Valuation", name: "valuation", label: "Valuation (Rs.)", type: "number", min: 0, step: "any", required: true },
    { name: "additional", label: "Additional: showroom offer (Rs.)", type: "number", min: 0, step: "any" },
    { name: "total", label: "Total (valuation - additional)", type: "number", compute: (v) => Number(v.valuation) - Number(v.additional) },
    { section: "Tax taken from customer", name: "taxAmount", label: "Tax amount (Rs.)", type: "number", min: 0, step: "any" },
    { name: "taxDate", label: "Tax taken on", type: "date" },
    { name: "taxNote", label: "Tax remarks", maxlength: 120 },
    { section: "Blue book & ownership", name: "blueBookHolder", label: "Who holds the blue book", type: "select", options: ["Customer", "Yatayat", "Showroom", "Recondition", "Other"].map((o) => [o, o]) },
    { name: "blueBookOther", label: "Remarks: who has the blue book?", type: "textarea", maxlength: 150, showIf: (v) => v.blueBookHolder === "Other" },
    { name: "ownership", label: "Ownership transferred", type: "select", options: [["no", "No"], ["yes", "Yes"]] }
  ],
  photo: { label: "Blue book photo (optional)", url: "blueBookImageUrl", id: "blueBookImageId" },
  unique: [["chassisNo", "Chassis no.", ["exchange"]], ["regNo", "Registration no.", ["exchange", "own"]]],
  searchKeys: ["address", "customerName", "mobile", "altMobile", "newModel", "chassisNo", "brand", "modelName", "regNo", "makeYear"],
  validate: (d) => {
    if (!d.customerName || !d.mobile || !d.newModel || !d.modelName || !d.regNo) return "Customer name, mobile, new model, old model and registration no. are required.";
    if (!Number.isInteger(d.makeYear) || d.makeYear < 1970 || d.makeYear > new Date().getFullYear() + 1) return "Enter a valid model make year.";
    if (!Number.isFinite(d.valuation) || d.valuation < 0) return "Enter a valid valuation.";
    if (d.additional < 0 || d.additional > d.valuation) return "Additional must be between 0 and the valuation.";
    d.party = partyKey(d.party);
    d.total = d.valuation - d.additional;
    if (d.taxAmount < 0) return "Tax cannot be negative.";
    if (d.taxAmount && !d.taxDate) d.taxDate = new Date().toLocaleDateString("en-CA");
    d.regNo = d.regNo.toUpperCase();
    d.chassisNo = d.chassisNo.toUpperCase();
    return null;
  },
  actions: [["Bike timeline", (e) => timeline(e, "exchange")]],
  filter: (e) => (e.melaId || "") === place,
  onNew: (inputs) => { inputs.melaId.value = place; },
  cols: [["Mela", (e) => melaName(e.melaId)], ["Party", (e) => partyName(e.party)], ["Customer", (e) => e.customerName], ["Mobile", (e) => [e.mobile, e.altMobile].filter(Boolean).join(", ")], ["New model", (e) => e.newModel], ["Chassis no", (e) => e.chassisNo], ["Address", (e) => e.address],
    ["Old bike", (e) => e.brand + " " + e.modelName], ["Year", (e) => e.makeYear], ["Reg no", (e) => e.regNo], ["Valuation", (e) => money(e.valuation || 0)], ["Additional", (e) => money(e.additional || 0)],
    ["Total", (e) => money(e.total ?? e.valuation ?? 0)], ["Tax", (e) => e.taxAmount ? money(e.taxAmount) : ""], ["Blue book", (e) => e.blueBookOther ? "Other: " + e.blueBookOther : e.blueBookHolder], ["Transfer", (e) => e.ownership === "yes" ? "Yes" : "No"]]
});
// "" = showroom, otherwise the id of the mela being looked at
let place = "", wanted = null;
const navButton = document.querySelector('#drawer [data-sec="secExchange"]');
navButton.addEventListener("click", () => { place = wanted ?? ""; wanted = null; }, true);
// the Mela page asks for its bikes (an event, so the two files do not import each other)
document.addEventListener("rms-mela-bikes", (e) => { wanted = e.detail; navButton.click(); });
const load = () => loadModels() && crud.load();
export const loadExchange = () => {
  const title = place ? "Mela Exchange: " + melaName(place) : "Showroom Exchange";
  navButton.dataset.place = place;
  navButton.classList.toggle("active", !place);
  document.getElementById("ex-title").textContent = title;
  document.getElementById("page-title").textContent = title;
  return load();
};
export const resetExchange = () => crud.reset();
