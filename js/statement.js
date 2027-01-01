// Ledger report in the finance-company layout, with its own PDF export.
import { h, btn } from "./ui.js";
import { buildPdf } from "./scan.js";

const num = (n) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const bal = (n) => num(Math.abs(n)) + (n > 0 ? " Dr" : n < 0 ? " Cr" : "");
// how a payment was made; older entries carry it only inside the note
export const paidBy = (e) => (e.type !== "credit" ? "" : e.method || /^Payment received \(([^):]+)/.exec(e.note || "")?.[1] || "");
const HEAD = ["Value Date", "Transaction Description", "Paid by", "Type", "Debit", "Credit", "Balance"];

const rowsOf = (s) => [
  [s.from || "-", "Opening Balance", "", "", "0.00", "0.00", bal(s.opening)],
  ...s.lines.map(({ e, bal: b }) => [e.date, e.note || (e.type === "debit" ? "To pay" : "Payment"), paidBy(e), e.type === "debit" ? "DR" : "CR",
    num(e.type === "debit" ? e.amount : 0), num(e.type === "credit" ? e.amount : 0), bal(b)])
];
const totals = (s) => ["Total", "", "", "", num(s.dr), num(s.cr), bal(s.closing)];

/** fills `out` with the report; s is the statement computed by the ledger page */
export function renderReport(out, s, meta) {
  const tr = (cells, tag = "td", cls = "") => h("tr", { class: cls }, cells.map((c, i) => h(tag, { class: i > 3 ? "num" : "" }, c)));
  const body = rowsOf(s).map((r) => tr(r));
  const search = h("input", { type: "search", placeholder: "Search", "aria-label": "Search the report" });
  search.addEventListener("input", () => {
    const q = search.value.trim().toLowerCase();
    body.forEach((r) => (r.hidden = !r.textContent.toLowerCase().includes(q)));
  });
  out.replaceChildren(
    h("div", { class: "lr-title" }, h("h3", {}, (s.from || "Start") + " - " + (s.to || "Today") + " Ledger Report"), h("small", {}, meta)),
    h("div", { class: "lr-sum" }, ...[["To pay", num(s.dr)], ["Received", num(s.cr)], [s.closing < 0 ? "Advance" : "Baki", num(Math.abs(s.closing))]]
      .map(([l, v]) => h("div", {}, h("small", {}, l), h("strong", {}, v)))),
    search,
    h("div", { class: "lr-scroll" }, h("table", { class: "lr" },
      h("thead", {}, tr(HEAD, "th")), h("tbody", {}, body), h("tfoot", {}, tr(totals(s))))));
}

export function exportPdf(s, meta) {
  const W = 1240, H = 1754, X = [50, 200, 540, 690, 750, 890, 1030, 1190];
  const pages = [];
  let c, x, y;
  const text = (t, col, bold) => {
    x.font = (bold ? "bold " : "") + "20px sans-serif";
    x.textAlign = col > 3 ? "right" : "left";
    x.fillText(t, col > 3 ? X[col + 1] - 8 : X[col] + 4, y);
  };
  const line = () => { x.fillRect(X[0], y + 12, X[7] - X[0], 1); y += 40; };
  const finish = () => {
    const data = c.toDataURL("image/jpeg", 0.85);
    pages.push({ bytes: Uint8Array.from(atob(data.split(",")[1]), (ch) => ch.charCodeAt(0)), w: W, h: H });
  };
  const start = () => {
    c = h("canvas", {}); c.width = W; c.height = H; x = c.getContext("2d");
    x.fillStyle = "#fff"; x.fillRect(0, 0, W, H); x.fillStyle = "#111";
    x.font = "bold 30px sans-serif"; x.fillText("Samriddhi And Brothers Auto Pvt. Ltd.", X[0], 70);
    x.font = "22px sans-serif"; x.fillText(meta, X[0], 105);
    x.fillText("Ledger Report: " + (s.from || "Start") + " to " + (s.to || "Today"), X[0], 137);
    y = 195; HEAD.forEach((t, i) => text(t, i, true)); line();
  };
  // break long descriptions into lines that fit their column
  const wrap = (t) => {
    x.font = "20px sans-serif";
    const out = [""];
    for (const word of t.split(" ")) {
      const next = (out.at(-1) + " " + word).trim();
      if (x.measureText(next).width > X[2] - X[1] - 12 && out.at(-1)) out.push(word); else out[out.length - 1] = next;
    }
    return out;
  };
  start();
  for (const r of rowsOf(s)) {
    let desc = wrap(r[1]);
    if (y + desc.length * 26 > H - 90) { finish(); start(); desc = wrap(r[1]); }
    r.forEach((t, i) => i !== 1 && text(t, i));
    desc.forEach((d, k) => { if (k) y += 26; text(d, 1); });
    line();
  }
  if (y > H - 90) { finish(); start(); }
  totals(s).forEach((t, i) => text(t, i, true));
  finish();
  const a = h("a", { href: URL.createObjectURL(buildPdf(pages)), download: "ledger-report.pdf" });
  document.body.append(a); a.click(); a.remove();
}
