import { partyKey } from "./party.js";
// Reading and checking pasted or uploaded rows. No browser or database code here, so it can be tested.
const F = (key, label, opt = {}) => ({ key, label, ...opt });
export const TYPES = {
  exchange: { label: "Exchange", col: "exchange", fields: [
    F("date", "Date", { type: "date", alias: ["date ad"] }), F("mela", "Mela"), F("customerName", "Customer name", { req: 1, alias: ["customer", "name"] }),
    F("mobile", "Mobile", { alias: ["mobile no", "phone", "contact no", "contact"] }), F("altMobile", "Supporting no", { alias: ["contact no"] }), F("address", "Address", { alias: ["adress"] }),
    F("newModel", "New model", { alias: ["bike model", "bs bike model"] }), F("chassisNo", "Chassis no", { upper: 1, alias: ["chassis"] }),
    F("brand", "Old brand", { alias: ["brand"] }), F("modelName", "Old model", { req: 1, alias: ["old bike model", "model"] }), F("makeYear", "Make year", { type: "number", alias: ["year"] }),
    F("regNo", "Reg no", { req: 1, upper: 1, alias: ["redg no", "registration no", "registration", "number plate"] }), F("party", "Valuator", { alias: ["party"] }),
    F("valuation", "Valuation", { req: 1, type: "number" }), F("additional", "Additional", { type: "number", alias: ["less additional valuation"] }),
    F("blueBookHolder", "Blue book", { one: ["Customer", "Yatayat", "Showroom", "Recondition", "Other"], alias: ["bike holder name"] }), F("ownership", "Transferred", { type: "yesno", alias: ["ownership"] }), F("taxAmount", "Tax", { type: "number", alias: ["tax namsari", "tax/ namsari"] })] },
  own: { label: "Own stock", col: "own", fields: [
    F("date", "Date", { type: "date" }), F("sellerName", "Seller name", { req: 1, alias: ["seller", "name"] }), F("mobile", "Mobile", { alias: ["phone"] }),
    F("brand", "Brand", { req: 1 }), F("modelName", "Model", { req: 1 }), F("makeYear", "Make year", { type: "number", alias: ["year"] }), F("regNo", "Reg no", { req: 1, upper: 1, alias: ["registration no"] }),
    F("valuation", "Buy price", { req: 1, type: "number" }), F("expense", "Repair cost", { type: "number", alias: ["expense"] }), F("salePrice", "Sale price", { type: "number" }),
    F("sold", "Sold", { type: "yesno" }), F("soldDate", "Sold date", { type: "date" })] },
  ledger: { label: "Payments / Ledger", col: "ledger", fields: [
    F("date", "Date", { req: 1, type: "date" }), F("amount", "Amount", { req: 1, type: "number" }), F("type", "Type", { one: ["credit", "debit"] }),
    F("mela", "Mela"), F("method", "Paid by", { one: ["Cash", "Bank", "Cheque", "QR Transfer", "IPS Deposit", "Online", "Others"] }), F("note", "Note", { alias: ["remarks"] })] }
};

/** Splits CSV or text copied from Excel (tabs) into rows of cells. */
export function parseTable(text) {
  text = String(text).replace(/^\ufeff/, "");
  const sep = text.split("\n")[0].includes("\t") ? "\t" : ",";
  const rows = [];
  let row = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === sep) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => String(x).trim()));
}

const squash = (s) => String(s ?? "").toLowerCase().replace(/[^a-z]/g, "");
const digits = (s) => String(s).replace(/[\u0966-\u096f]/g, (d) => d.charCodeAt(0) - 0x966); // Nepali numerals
const pad = (n) => String(n).padStart(2, "0");

export function readDate(v) {
  if (v instanceof Date) return v.getUTCFullYear() + "-" + pad(v.getUTCMonth() + 1) + "-" + pad(v.getUTCDate());
  const s = digits(v).trim();
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/), y, mo, d;
  if (m) [, y, mo, d] = m;
  else if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/))) [, d, mo, y] = m; // day first, as written in Nepal
  else return null;
  if (+y > 2050) return "BS";
  const t = new Date(Date.UTC(+y, mo - 1, +d));
  return t.getUTCMonth() === mo - 1 && t.getUTCDate() === +d ? y + "-" + pad(mo) + "-" + pad(d) : null;
}

const key = (s) => String(s || "").replace(/[^a-z0-9]/gi, "").toUpperCase();
export const sameEntry = (l) => [l.date, l.type, l.amount, String(l.note || "").trim().toLowerCase()].join("|");

/** table: header row + data rows. existing: records already saved (used to skip doubles). */
export function checkRows(typeName, table, existing = {}) {
  const fields = TYPES[typeName].fields;
  // title rows above the headings are passed over
  const start = Math.max(table.findIndex((r) => r.some((c) => /^(customer ?)?name$|^(amount|date)$/i.test(String(c).trim()))), 0);
  const [head = [], ...rest] = table.slice(start);
  const used = new Set(); // two columns with one heading ("Contact no") fill two different fields
  const index = fields.map((f) => { const i = head.findIndex((h, n) => !used.has(n) && [f.key, f.label, ...(f.alias || [])].some((a) => squash(a) === squash(h))); if (i >= 0) used.add(i); return i; });
  const missing = fields.filter((f, i) => f.req && index[i] < 0).map((f) => f.label);
  if (missing.length) return { missing, rows: [] };

  const open = [...(existing.exchange || []), ...(existing.own || [])].filter((b) => !b.sold);
  const regs = new Set(open.map((b) => key(b.regNo)));
  const chassis = new Set((existing.own || []).map((b) => key(b.chassisNo)).filter(Boolean));
  const entries = new Set((existing.ledger || []).map(sameEntry));

  // in a mela sheet, rows without an old bike are plain sales; "Fake Entry" rows are not real
  const at = (k) => index[fields.findIndex((f) => f.key === k)];
  const body = rest.map((cells, n) => ({ cells, line: start + n + 2 })).filter(({ cells }) => typeName !== "exchange" || (!cells.some((c) => /fake entry/i.test(String(c)))
    && [at("modelName"), at("regNo"), at("valuation")].some((i) => String(cells[i] ?? "").trim())));
  const skipped = rest.length - body.length;

  const rows = body.map(({ cells, line }) => {
    const data = {}, errors = [];
    fields.forEach((f, i) => {
      const raw = index[i] < 0 ? "" : cells[index[i]] ?? "";
      const text = digits(raw).trim();
      let value = raw instanceof Date ? "" : String(raw).trim();
      if (f.type === "number") {
        const clean = text.replace(/rs\.?|npr|,|\s|\/-|[()]/gi, "").replace(/^-$/, "");
        value = clean ? Number(clean) : 0;
        if (!Number.isFinite(value) || value < 0) errors.push(f.label + " is not a number");
      } else if (f.type === "date") {
        value = raw === "" ? "" : readDate(raw);
        if (value === "BS") errors.push(f.label + ": use the English (AD) date, not BS");
        else if (value === null) errors.push(f.label + " is not a date (use 2026-12-27)");
      } else if (f.type === "yesno") value = /^(yes|y|true|1|ho|cha|xa)$/i.test(text);
      else if (f.one) {
        value = text ? f.one.find((o) => squash(o) === squash(text)) : "";
        // a name or another word for the blue book holder is kept as a remark, not refused
        if (value === undefined && f.key === "method") { value = "Others"; data.paidText = text.slice(0, 60); }
        else if (value === undefined && f.key === "blueBookHolder") { value = "Other"; data.blueBookOther = text.slice(0, 150); }
        else if (value === undefined) errors.push(f.label + " must be one of " + f.one.join(", "));
      } else if (f.upper) value = value.toUpperCase();
      if (f.req && (index[i] < 0 || text === "" && !(raw instanceof Date))) errors.push(f.label + " is empty");
      data[f.key] = value;
    });
    if (/^\s*showroom(\s+exchange)?\s*$/i.test(data.mela || "")) data.mela = "";
    if (data.mela) {
      const found = (existing.melas || []).find((m) => m.name.trim().toLowerCase() === data.mela.toLowerCase());
      if (found) data.melaId = found.id;
      else errors.push("Mela \"" + data.mela + "\" not found. Add it on the Mela page first");
    }
    let duplicate = false;
    if (typeName === "ledger") {
      data.type = data.type || "credit";
      const id = sameEntry(data);
      duplicate = entries.has(id);
      if (!errors.length) entries.add(id);
    } else if (!data.sold) {
      duplicate = regs.has(key(data.regNo)) || (typeName === "own" && !!data.chassisNo && chassis.has(key(data.chassisNo)));
      if (!errors.length) { regs.add(key(data.regNo)); if (typeName === "own" && data.chassisNo) chassis.add(key(data.chassisNo)); }
    }
    if (typeName === "exchange" && data.additional > data.valuation) errors.push("Additional is more than valuation");
    if (typeName === "exchange") data.party = partyKey(data.party);
    return { line, data, errors, duplicate };
  });
  return { missing: [], rows, skipped };
}
