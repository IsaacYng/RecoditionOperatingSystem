// Run with: npm test   (checks the money calculation before every upload)
import { test } from "node:test";
import assert from "node:assert/strict";
import { account } from "../assets/js/account.js";

const bike = (id, total, day, extra = {}) => ({ id, total, createdAt: { seconds: day, toDate: () => new Date(Date.UTC(2026, 0, day, 6)) }, ...extra });
const paid = (amount, extra = {}) => ({ type: "credit", amount, date: "2026-02-01", ...extra });
const two = [bike("a", 100000, 1), bike("b", 200000, 2)];
const due = (r) => r.rows.map((x) => x.due);

test("oldest bike is settled first", () => {
  const r = account(two, [paid(150000)]);
  assert.deepEqual(due(r), [0, 150000]);
  assert.equal(r.baki, 150000);
});
test("extra money becomes advance", () => {
  const r = account(two, [paid(500000)]);
  assert.equal(r.baki, 0);
  assert.equal(r.advance, 200000);
});
test("a waiting or bounced cheque is not money", () => {
  assert.equal(account(two, [paid(100000, { cheque: "pending" })]).baki, 300000);
  assert.equal(account(two, [paid(100000, { cheque: "bounced" })]).baki, 300000);
  assert.equal(account(two, [paid(100000, { cheque: "cleared" })]).baki, 200000);
});
test("old payments saved on a bike are counted once", () => {
  const r = account([bike("a", 100000, 1, { paidAmount: 40000 })], [paid(40000, { exchangeId: "a" })]);
  assert.equal(r.received, 40000);
  assert.equal(r.baki, 60000);
});
test("other charges are added to the baki", () => {
  const r = account(two, [{ type: "debit", amount: 2000, date: "2026-03-01" }, paid(300000)]);
  assert.equal(r.baki, 2000);
});
test("a payment marked for a mela settles that mela first", () => {
  const list = [bike("a", 100000, 1), bike("b", 200000, 2, { melaId: "m1" })];
  assert.deepEqual(due(account(list, [paid(150000, { melaId: "m1" })])), [100000, 50000]);
  assert.deepEqual(due(account(list, [paid(250000, { melaId: "m1" })])), [50000, 0]);
  assert.deepEqual(due(account(list, [paid(150000, { melaId: "m1" }), paid(100000)])), [0, 50000]);
});
test("money from one party never settles another's bikes", () => {
  const r = account([bike("a", 100000, 1), bike("b", 200000, 2, { party: "Damak" })], [paid(150000, { party: "Damak" })]);
  assert.deepEqual(r.parties.map((p) => p.baki), [100000, 50000]);
});
