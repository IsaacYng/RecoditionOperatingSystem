import { partyKey, partyName } from "./party.js";
// Running account between showroom and recondition.
// Money arrives in lump sums, so it is not tied to a bike: it settles the oldest baki first.
// Nothing about the split is saved, so deleting or correcting a payment fixes every figure by itself.
const dayOf = (x) => x.createdAt?.toDate?.().toLocaleDateString("en-CA") || "9999";
export const totalOf = (e) => e.total ?? e.valuation ?? 0;
const add = (list, fn) => list.reduce((n, x) => n + (fn(x) || 0), 0);

// a cheque is money only after it clears
export const counts = (l) => l.cheque !== "pending" && l.cheque !== "bounced";

function accountOne(exchanges, ledger) {
  const known = new Set(exchanges.map((x) => x.id));
  const credits = ledger.filter((l) => l.type === "credit" && counts(l));
  const linked = (id) => add(credits.filter((l) => l.exchangeId === id), (l) => l.amount);
  const queue = [
    ...exchanges.map((x) => ({ x, date: dayOf(x), at: x.createdAt?.seconds || 0, total: totalOf(x), direct: Math.max(x.paidAmount || 0, linked(x.id)) })),
    ...ledger.filter((l) => l.type === "debit").map((l) => ({ x: null, date: l.date, at: l.createdAt?.seconds || 0, total: l.amount, direct: 0 }))
  ].sort((a, b) => a.date.localeCompare(b.date) || a.at - b.at);
  // money not already counted on one bike
  let pool = add(credits.filter((l) => !known.has(l.exchangeId)), (l) => l.amount) + add(queue, (r) => Math.max(r.direct - r.total, 0));
  queue.forEach((r) => (r.paid = Math.min(r.direct, r.total)));
  // money marked for a mela settles that mela's bikes first
  const marked = {};
  credits.filter((l) => !known.has(l.exchangeId) && l.melaId).forEach((l) => (marked[l.melaId] = (marked[l.melaId] || 0) + (l.amount || 0)));
  queue.forEach((r) => {
    const id = r.x?.melaId, take = Math.min(marked[id] || 0, r.total - r.paid);
    if (take > 0) { marked[id] -= take; pool -= take; r.paid += take; }
  });
  // everything else (lump sums, and what a mela did not need) settles the oldest baki
  queue.forEach((r) => {
    const take = Math.min(pool, r.total - r.paid);
    pool -= take;
    r.paid += take;
    r.due = r.total - r.paid;
  });
  const debit = add(queue, (r) => r.total);
  const received = add(credits.filter((l) => !known.has(l.exchangeId)), (l) => l.amount) + add(queue, (r) => r.direct);
  return { rows: queue.filter((r) => r.x), debit, received, baki: Math.max(debit - received, 0), advance: Math.max(received - debit, 0) };
}

// Each party has its own account: money from one never settles another's bikes.
export function account(exchanges, ledger) {
  const names = [...new Set([...exchanges, ...ledger].map((x) => partyKey(x.party)))];
  const parties = names.map((key) => ({ key, name: partyName(key), ...accountOne(exchanges.filter((x) => partyKey(x.party) === key), ledger.filter((l) => partyKey(l.party) === key)) }));
  const sum = (k) => add(parties, (p) => p[k]);
  return { parties, rows: parties.flatMap((p) => p.rows), debit: sum("debit"), received: sum("received"), baki: sum("baki"), advance: sum("advance") };
}
