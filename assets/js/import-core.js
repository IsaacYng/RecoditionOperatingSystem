// Reading and checking pasted or uploaded rows. No browser or database code here, so it can be tested.
const F = (key, label, opt = {}) => ({ key, label, ...opt });
export const TYPES = {
  exchange: { label: "Exchange", col: "exchange", fields: [
    F("date", "Date", { type: "date" }), F("mela", "Mela"), F("customerName", "Customer name", { req: 1, alias: ["customer", "name"] }), F("mobile", "Mobile", { req: 1, alias: ["mobile no", "phone"] }),
    F("altMobile", "Supporting no"), F("address", "Address"), F("newModel", "New model"), F("chassisNo", "Chassis no", { upper: 1, alias: ["chassis"] }),
    F("brand", "Old brand", { req: 1, alias: ["brand"] }), F("modelName", "Old model", { req: 1, alias: ["model"] }), F("makeYear", "Make year", { type: "number", alias: ["year"] }),
    F("regNo", "Reg no", { req: 1, upper: 1, alias: ["registration no", "registration", "number plate"] }), F("valuation", "Valuation", { req: 1, type: "number" }), F("additional", "Additional", { type: "number" }),
    F("blueBookHolder", "Blue book", { one: ["Customer", "Yatayat", "Showroom", "Recondition", "Other"] }), F("ownership", "Transferred", { type: "yesno", alias: ["ownership"] }), F("taxAmount", "Tax", { type: "number" })] },
  own: { label: "Own stock", col: "own", fields: [
    F("date", "Date", { type: "date" }), F("sellerName", "Seller name", { req: 1, alias: ["seller", "name"] }), F("mobile", "Mobile", { alias: ["phone"] }),
    F("brand", "Brand", { req: 1 }), F("modelName", "Model", { req: 1 }), F("makeYear", "Make year", { type: "number", alias: ["year"] }), F("regNo", "Reg no", { req: 1, upper: 1, alias: ["registration no"] }),
    F("valuation", "Buy price", { req: 1, type: "number" }), F("expense", "Repair cost", { type: "number", alias: ["expense"] }), F("salePrice", "Sale price", { type: "number" }),
    F("sold", "Sold", { type: "yesno" }), F("soldDate", "Sold date", { type: "date" })] },
  ledger: { label: "Payments / Ledger", col: "ledger", fields: [
    F("date", "Date", { req: 1, type: "date" }), F("amount", "Amount", { req: 1, type: "number" }), F("type", "Type", { one: ["credit", "debit"] }),
    F("mela", "Mela"), F("method", "Paid by", { one: ["Cash", "Bank", "Cheque", "Online"] }), F("note", "Note", { alias: ["remarks"] })] }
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
  const [head = [], ...body] = table;
  const index = fields.map((f) => head.findIndex((h) => [f.key, f.label, ...(f.alias || [])].some((n) => squash(n) === squash(h))));
  const missing = fields.filter((f, i) => f.req && index[i] < 0).map((f) => f.label);
  if (missing.length) return { missing, rows: [] };

  const open = [...(existing.exchange || []), ...(existing.own || [])].filter((b) => !b.sold);
  const regs = new Set(open.map((b) => key(b.regNo)));
  const chassis = new Set((existing.exchange || []).map((b) => key(b.chassisNo)).filter(Boolean));
  const entries = new Set((existing.ledger || []).map(sameEntry));

  const rows = body.map((cells, n) => {
    const data = {}, errors = [];
    fields.forEach((f, i) => {
      const raw = index[i] < 0 ? "" : cells[index[i]] ?? "";
      const text = digits(raw).trim();
      let value = raw instanceof Date ? "" : String(raw).trim();
      if (f.type === "number") {
        const clean = text.replace(/rs\.?|npr|,|\s|\/-/gi, "");
        value = clean ? Number(clean) : 0;
        if (!Number.isFinite(value) || value < 0) errors.push(f.label + " is not a number");
      } else if (f.type === "date") {
        value = raw === "" ? "" : readDate(raw);
        if (value === "BS") errors.push(f.label + ": use the English (AD) date, not BS");
        else if (value === null) errors.push(f.label + " is not a date (use 2026-12-27)");
      } else if (f.type === "yesno") value = /^(yes|y|true|1|ho|cha|xa)$/i.test(text);
      else if (f.one) {
        value = text ? f.one.find((o) => squash(o) === squash(text)) : "";
        if (value === undefined) errors.push(f.label + " must be one of " + f.one.join(", "));
      } else if (f.upper) value = value.toUpperCase();
      if (f.req && (index[i] < 0 || text === "" && !(raw instanceof Date))) errors.push(f.label + " is empty");
      data[f.key] = value;
    });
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
      duplicate = regs.has(key(data.regNo)) || (!!data.chassisNo && chassis.has(key(data.chassisNo)));
      if (!errors.length) { regs.add(key(data.regNo)); if (data.chassisNo) chassis.add(key(data.chassisNo)); }
    }
    if (typeName === "exchange" && data.additional > data.valuation) errors.push("Additional is more than valuation");
    return { line: n + 2, data, errors, duplicate };
  });
  return { missing: [], rows };
}
