import { test } from "node:test";
import assert from "node:assert/strict";
import { parseTable, readDate, checkRows } from "../assets/js/import-core.js";

test("reads CSV with quotes and text copied from Excel", () => {
  assert.deepEqual(parseTable('a,b\r\n"1,5","say ""hi"""\n'), [["a", "b"], ["1,5", 'say "hi"']]);
  assert.deepEqual(parseTable("a\tb\n1\t2"), [["a", "b"], ["1", "2"]]);
});
test("dates: day first is accepted, BS and impossible dates are not", () => {
  assert.equal(readDate("27/12/2026"), "2026-12-27");
  assert.equal(readDate("2083-09-12"), "BS");
  assert.equal(readDate("31/02/2026"), null);
});
test("bad and repeated rows are marked", () => {
  const t = [["Customer name", "Mobile", "Old brand", "Old model", "Reg no", "Valuation"],
    ["Ram", "98", "Honda", "Shine", "ko 1", "Rs. 1,00,000"], ["Sita", "97", "Hero", "Glamour", "KO-1", "5000"], ["", "96", "Hero", "HF", "KO 2", "abc"]];
  const { rows } = checkRows("exchange", t);
  assert.equal(rows[0].data.valuation, 100000);
  assert.equal(rows[0].errors.length, 0);
  assert.equal(rows[1].duplicate, true);
  assert.equal(rows[2].errors.length, 2);
});
test("missing columns are reported", () => {
  assert.deepEqual(checkRows("ledger", [["Note"], ["x"]]).missing, ["Date", "Amount"]);
});
test("the mela sheet is read as it is", () => {
  const t = [["Aathrai mela"], ["S.N", "Name", "date AD", "Contact no", "Contact no", "Old bike model", "make Year", "Redg No", "Valuator", "Valuation", "Less additional valuation"],
    ["1", "Bhoj", "2026.05.28", "97", "98", "Pul 150 TD", "2019", "Me 12 pa 141", "Damak", "140,000", "14,000"],
    ["2", "Sales only", "2026.05.28", "97", "", "", "", "", "", "", ""],
    ["3", "X", "2026.06.08", "", "", "Pul", "", "ko 9", "Bikers", "5", "", "Fake Entry"]];
  const r = checkRows("exchange", t);
  assert.equal(r.rows.length, 1);
  assert.equal(r.skipped, 2);
  assert.deepEqual([r.rows[0].data.party, r.rows[0].data.additional, r.rows[0].data.altMobile, r.rows[0].errors.length], ["Damak", 14000, "98", 0]);
});
