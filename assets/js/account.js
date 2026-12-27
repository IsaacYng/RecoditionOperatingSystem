// Running account between showroom and recondition.
// Money arrives in lump sums, so it is not tied to a bike: it settles the oldest baki first.
// Nothing about the split is saved, so deleting or correcting a payment fixes every figure by itself.
const dayOf = (x) => x.createdAt?.toDate?.().toLocaleDateString("en-CA") || "9999";
export const totalOf = (e) => e.total ?? e.valuation ?? 0;
const add = (list, fn) => list.reduce((n, x) => n + (fn(x) || 0), 0);

// a cheque is money only after it clears
export const counts = (l) => l.cheque !== "pending" && l.cheque !== "bounced";

export function account(exchanges, ledger) {
  const known = new Set(exchanges.map((x) => x.id));
  const credits = ledger.filter((l) => l.type === "credit" && counts(l));
  const linked = (id) => add(credits.filter((l) => l.exchangeId === id), (l) => l.amount);
  const queue = [
    ...exchanges.map((x) => ({ x, date: dayOf(x), at: x.createdAt?.seconds || 0, total: totalOf(x), direct: Math.max(x.paidAmount || 0, linked(x.id)) })),
    ...ledger.filter((l) => l.type === "debit").map((l) => ({ x: null, date: l.date, at: l.createdAt?.seconds || 0, total: l.amount, direct: 0 }))
  ].sort((a, b) => a.date.localeCompare(b.date) || a.at - b.at);
  // money not already counted on one bike
  let pool = add(credits.filter((l) => !known.has(l.exchangeId)), (l) => l.amount) + add(queue, (r) => Math.max(r.direct - r.total, 0));
  queue.forEach((r) => {
    const own = Math.min(r.direct, r.total), take = Math.min(pool, r.total - own);
    pool -= take;
    r.paid = own + take;
    r.due = r.total - r.paid;
  });
  const debit = add(queue, (r) => r.total);
  const received = add(credits.filter((l) => !known.has(l.exchangeId)), (l) => l.amount) + add(queue, (r) => r.direct);
  return { rows: queue.filter((r) => r.x), debit, received, baki: Math.max(debit - received, 0), advance: Math.max(received - debit, 0) };
}
