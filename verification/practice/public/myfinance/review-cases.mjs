// Public, fictional records only. Expected checkpoints are written independently
// of the replay engine. Each exported case includes everything needed to replay it.
const debit = (source, cents = 2500, more = {}) => ({
  source, date: "2027-05-07", merchant: "Campus Market", cents, ...more,
});
const original = debit("P1", 2500, { category: "Groceries", note: "Study group" });
const bank = (id, name, reason, rows, expected, alternatives = []) => ({
  id, name, reason, kind: "bank", opening: { CAD: 10000 }, account: "Practice",
  events: [original, ...rows], expected: { CAD: expected }, alternatives,
});
export const purchases = [
  bank("retry", "Same event twice", "The bank repeated P1 after a restart. The original debit, note and category stand.",
    [debit("P1", 2500, { restart: true })], 7500),
  bank("distinct", "Two real purchases", "P1 and P2 are distinct originals under a stable ID policy. Matching by price and date would drop a real purchase.",
    [debit("P2")], 5000),
  bank("rotated", "IDs changed", "The feed renumbered its records. Only a receipt or mapping can establish whether X9 is new.",
    [debit("X9", 2500, { uncertain: true })], null, [
      { decision: "same", CAD: 7500 }, { decision: "separate", CAD: 5000 },
    ]),
  bank("conflict", "ID reused", "The source repeated P1 with a different amount and no correction reference. Request the original receipts.",
    [debit("P1", 1900)], null),
  bank("changed", "Correction and retry", "A linked replacement revises P1 by C$3. Repeating that replacement changes nothing.",
    [debit("P2", 2200, { replaces: "P1" }), debit("P2", 2200, { replaces: "P1", restart: true })], 7800),
  bank("pages", "Interrupted import", "The second page arrived again after a restart. P2 appears on both pages, while P3 is new.",
    [debit("P2", 500), debit("P2", 500, { restart: true }), debit("P3", 900)], 6100),
];
const fill = (id, shares = 25, more = {}) => ({ type:"fill", id, shares, price:1000, ...more });
const cancel = shares => ({ type:"cancel", id:"C1", shares });
const a = fill("A"), b = fill("B"), again = fill("A", 25, { restart:true });
const order = (id, name, reason, events, shares = 50, USD = 50000, cancelled = 50) => ({
  kind:"fills", id, name, reason, opening:{ USD:100000, shares:0 },
  order:{ id:"Paper-1", quantity:100, limit:1000, fee:0 }, quote:{ bid:999, ask:1000 },
  events, expected:{ shares, USD, cancelled },
});
export const fills = [
  order("reconnect", "Reconnect", "A arrived twice. Counting both reports adds 25 phantom shares and spends an extra US$250.", [a, again, b, cancel(50)]),
  order("third", "Third real fill", "Execution D matches the price and size of A and B. Rejecting it by amount would lose 25 real shares.", [a, again, b, fill("D"), cancel(25)], 75, 25000, 25),
  order("missing", "Missing message", "The close implies a missing 25-share execution. Request the execution log before booking it.", [a, cancel(50)]),
  order("race", "Cancel arrives first", "A cancellation confirms only the unfilled quantity. B executed before cancellation but arrived afterward.", [a, cancel(50), b]),
  order("correction", "Corrected fill", "A revision reduces B from 25 to 20 shares. Replaying the revision must not credit the difference twice.",
    [a,b,fill("B2",20,{ replaces:"B" }),fill("B2",20,{ replaces:"B",restart:true }),cancel(55)],45,55000,55),
  order("identity", "Missing execution ID", "The unidentified report could repeat A or represent a new fill. Matching the close alone cannot resolve it.", [a,fill(null),b,cancel(50)]),
  order("fill-conflict", "Conflicting reports", "Two reports claim A with different quantities. A reference to the corrected execution is required.", [a,fill("A",20),b,cancel(50)]),
  order("improvement", "Better execution price", "B filled at US$9.98 inside the limit. The US$0.50 saving is execution price improvement, not a ledger error.",
    [a,fill("B",25,{price:998}),cancel(50)],50,50050),
];

const changes = [
  { type:"deposit", CAD:50000 },
  { type:"split", ratio:2 },
  { type:"out", shares:20, transfer:"T1" },
  { type:"in", shares:20, transfer:"T1" },
  { type:"mark", price:4900, rate:135 },
];
export const meetings = [
  {
    kind:"portfolio", id:"meeting", name:"May · full records",
    opening:{ source:10, destination:0, price:10000, rate:130, CAD:0, USD:0 },
    events:changes, expected:{ source:0, destination:20, CAD:50000, USD:0, value:182300 },
    reason:"The C$500 contribution accounts for most of the change. The split and transfer leave the combined value unchanged.",
  },
  {
    kind:"portfolio", id:"gap", name:"May · receipt missing",
    opening:{ source:10, destination:0, price:10000, rate:130, CAD:0, USD:0 },
    events:changes.filter(e=>e.type!=="in"), expected:{ source:0, destination:20, CAD:50000, USD:0, value:182300 },
    reason:"Only the sending account reports T1. Request the receiving entry before explaining the change in value.",
  },
  {
    kind:"portfolio", id:"june", name:"June · late dividend",
    opening:{ source:0, destination:20, price:4900, rate:135, CAD:50000, USD:0 },
    events:[
      { type:"dividend", USD:800 }, { type:"mark", price:5000, rate:132 },
    ],
    expected:{ source:0, destination:20, CAD:50000, USD:800, value:183056 },
    reason:"A US$8 dividend posted at the former broker. Include it once as income and translate that cash at the new closing rate.",
  },
];
export const groups = { bank:purchases, fills, portfolio:meetings };

export function fixture(item) {
  // Oracle lives with the fixtures, independently from the reducers.
  const expectedReview = item.id === "missing" ? "mismatch" :
    ["rotated","conflict","identity","fill-conflict","gap"].includes(item.id) ? "review" : "checked";
  return structuredClone({ schema:"myfinance.review.v1", fictional:true, expectedReview,
    units:"CAD, USD, price and limit in cents. Rate in CAD cents per US dollar. Shares are whole units.",
    ...item });
}
