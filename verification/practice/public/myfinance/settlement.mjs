import { evidenceFor } from "./bank-file.mjs";
import { dateAt, monthly } from "./cashflow.mjs";

// Ledger amendments use object spread. An opaque token survives those edits,
// but never crosses JSON, CSV or structuredClone. Its evidence is tab-only.
const keys = new WeakMap();
const token = Symbol();
const evidence = item => keys.get(item) ?? keys.get(item?.[token]);
function bind(item, info) {
  if (info.scope || info.observation) {
    item[token] = {};
    keys.set(item[token], info);
  } else keys.set(item, info);
}
const daysApart = (a,b) => Math.abs(Date.parse(a)-Date.parse(b))/86400000;
const near = (value, baseline) => 5*Math.abs(value-baseline) <= baseline;

// The manual directory and the recommendation list share the same account
// boundary. Unassigned, user-created bills belong to the whole guest plan.
export function inAccount(row, bill) {
  const scope = evidence(bill)?.scope;
  return !scope || scope === keys.get(row)?.scope;
}

function eligible(row, bills, outside) {
  if (row.unit && row.unit !== "CAD") return [];
  const info = keys.get(row);
  return bills.filter(b => {
    if (!inAccount(row,b)) return false;
    // An already linked correction can change substantially. Reconfirm the
    // original bill explicitly, even when outside the new-candidate window.
    if (info?.previous?.bill === b) return !outside;
    const gap = daysApart(row.day,b.day);
    return (outside ? gap > 5 : gap <= 5) && near(row.amount,b.amount) &&
      (b.kind === row.kind || row.kind === 5);
  });
}

// Wider dates are only for an explicit lookup. They never change suggestions.
export const billChoices = (row, bills = []) => eligible(row,bills,false);
export const outsideWindow = (row, bills) => eligible(row,bills,true);

export function decision(row, choice, kind = row.kind, reason) {
  const next = { ...row, ...(choice === "purchase" ? {choice,kind} : {billId:choice}) };
  if (reason) next.reason = reason;
  if (keys.has(row)) keys.set(next,keys.get(row));
  return next;
}
export function remember(row, entry, bill, partial) {
  const info = keys.get(row);
  if (info) bind(entry, {scope:info.scope,ref:info.ref,observation:info.observation,native:row.native,unit:row.unit,
    day:row.day,amount:row.amount,bill,partial,reason:row.reason});
}
export function attachScope(row,bill) { bind(bill,{scope:keys.get(row)?.scope}); }
export function assertFresh(row,expenses) {
  const key = keys.get(row);
  if (!key) return;
  for (const e of expenses) {
    const old = evidence(e);
    if (key.ref && old?.ref === key.ref && e !== key.previous?.entry)
      throw Error("Bank reference already recorded. Review the previous payment first.");
    if (old?.observation === key.observation)
      throw Error("This statement row has already been posted.");
  }
}
export function previousMatch(row) { return keys.get(row)?.previous; }

// A reservation paid early or late may have moved to another month. Its
// original due date still occupies the slot, even after a user amendment.
export function canReserve(months, {nextDay,kind}) {
  const plan = months[nextDay.slice(0,7)];
  const same = e => e?.day === nextDay && e.kind === kind;
  if (!plan || (plan.bills || []).some(same) || plan.expenses.some(same)) return false;
  return !Object.values(months).some(m => m.expenses.some(e =>
    same(e.reservation) || same(evidence(e)?.bill)));
}

// Group by a merchant only inside a single-account file. Require exactly one
// posted debit in each of the three preceding months, including February's
// shortened month. Never infer an annual or monthly rule from two payments.
export function recurring(entries, month) {
  const history = new Map(), suggestions = new Map();
  const months = [];
  let cursor = month + "-01";
  for (let i=0;i<3;i++) {
    cursor = dateAt(cursor,-1).slice(0,7) + "-01";
    months.unshift(cursor.slice(0,7));
  }
  for (const e of entries) {
    const name = evidenceFor(e)?.merchant;
    if (!name || e.pending || e.movement || e.unit !== "CAD" || e.amount >= 0) continue;
    if (!history.has(name)) history.set(name,new Map());
    const group = history.get(name), m = e.day.slice(0,7);
    group.set(m, group.has(m) ? null : e);
  }
  for (const group of history.values()) {
    const series = months.map(m=>group.get(m));
    if (series.some(e=>!e)) continue;
    const refs = series.map(e=>evidenceFor(e)?.ref).filter(Boolean);
    if (new Set(refs).size !== refs.length) continue;
    const due = Math.max(...series.map(e=>+e.day.slice(-2)));
    const amount = series.map(e=>-e.amount).sort((a,b)=>a-b)[1];
    if (series.some(e=>!monthly(e.day,due) || !near(-e.amount,amount))) continue;
    let day = month+"-01";
    while (!monthly(day,due)) day = dateAt(day,1);
    const current = group.get(month);
    if (!current || daysApart(current.day,day)>5 || !near(-current.amount,amount)) continue;
    let nextDay = dateAt(day,1);
    while (!monthly(nextDay,due)) nextDay = dateAt(nextDay,1);
    suggestions.set(current.line, {day,nextDay,amount,kind:current.kind,count:3});
  }
  return suggestions;
}

// Reserve identified matches first. Otherwise an anonymous row earlier in a
// reordered statement could consume the only receipt for a known transaction.
export function reviewRows(rows, entries, expenses, month) {
  const source = new Map(entries.map(e=>[e.line,evidenceFor(e)]));
  const suggestions = recurring(entries,month);
  const remaining = new Set(expenses), seen = new Set(), repeated = new Set();
  // A file may contain both old and revised posted debits in different
  // months. Never silently choose a version by its position in the file.
  for (const entry of entries) {
    const ref = source.get(entry.line).ref;
    if (!ref || entry.pending || entry.amount >= 0 || (entry.movement && entry.movement !== "review")) continue;
    if (seen.has(ref)) repeated.add(ref);
    seen.add(ref);
  }
  const identified = new Map();
  for (const e of expenses) {
    const ref = evidence(e)?.ref;
    if (ref) identified.set(ref,e);
  }
  for (const row of rows) {
    const {scope,ref} = source.get(row.line);
    // A specific file row can be submitted once, even without an ID. A new
    // file gets fresh observations and must pass normal duplicate review.
    const info = {scope,ref,observation:{}};
    keys.set(row,info);
    if (repeated.has(ref)) throw Error("Repeated transaction ID. Use a single posted version per payment.");
    const past = identified.get(ref);
    if (past) {
      remaining.delete(past);
      const old = evidence(past);
      row.matched = true;
      if (old.day !== past.day || old.amount !== past.amount) row.edited = true;
      if (row.day !== old.day || row.amount !== old.amount || old.native !== row.native) {
        info.previous = {entry:past, bill:old.bill, partial:old.partial};
        row.corrected = true;
      } else row.recorded = true;
      if (old.reason) row.previousReason = old.reason;
    }
    if (suggestions.has(row.line)) row.recurring = suggestions.get(row.line);
  }
  for (const row of rows) {
    if (row.matched) continue;
    const info = keys.get(row);
    for (const e of remaining) {
      const old = evidence(e);
      if (old?.ref && info.ref || old?.scope && info.scope && old.scope !== info.scope) continue;
      if (old && (old.unit !== row.unit || old.native !== row.native)) continue;
      if (e.day !== row.day || e.amount !== row.amount) continue;
      row.matched = true;
      remaining.delete(e);
      break;
    }
  }
}
