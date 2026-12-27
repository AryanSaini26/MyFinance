import { evidenceFor } from "./bank-file.mjs";
import { dateAt, monthly } from "./cashflow.mjs";

// Evidence follows an unchanged entry in this tab only. An edited row, a
// restored budget and a JSON receipt deliberately have no identity attached.
const keys = new WeakMap();
const daysApart = (a,b) => Math.abs(Date.parse(a)-Date.parse(b))/86400000;
const near = (value, baseline) => 5*Math.abs(value-baseline) <= baseline;

export function billChoices(row, bills = []) {
  if (row.unit && row.unit !== "CAD") return [];
  const info = keys.get(row);
  return bills.filter(b => {
    const scope = keys.get(b)?.scope;
    if (scope && scope !== info?.scope) return false;
    const gap = daysApart(row.day,b.day);
    if (row.day.slice(0,7) !== b.day.slice(0,7) && gap > 5) return false;
    return b.amount === row.amount ||
      (gap <= 5 && near(row.amount,b.amount) && (b.kind === row.kind || row.kind === 5));
  });
}

export function decision(row, choice, kind = row.kind, reason) {
  const next = { ...row, ...(choice === "purchase" ? {choice,kind} : {billId:choice}) };
  if (reason) next.reason = reason;
  if (keys.has(row)) keys.set(next,keys.get(row));
  return next;
}
export function remember(row, entry, bill) {
  const info = keys.get(row);
  if (info) keys.set(entry, {scope:info.scope,ref:info.ref,native:row.native,unit:row.unit,bill,reason:row.reason});
}
export function attachScope(row,bill) { keys.set(bill,{scope:keys.get(row)?.scope}); }
export function assertFresh(row,expenses) {
  const key = keys.get(row);
  if (key?.ref && expenses.some(e => e !== key.previous?.entry && keys.get(e)?.ref === key.ref))
    throw Error("Bank reference already recorded. Review the previous payment first.");
}
export function previousMatch(row) { return keys.get(row)?.previous; }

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
  const remaining = new Set(expenses), seen = new Set();
  const identified = new Map();
  for (const e of expenses) {
    const ref = keys.get(e)?.ref;
    if (ref) identified.set(ref,e);
  }
  for (const row of rows) {
    const {scope,ref} = source.get(row.line);
    const info = {scope,ref};
    keys.set(row,info);
    if (ref && seen.has(ref)) throw Error("Repeated transaction ID. Use a single posted version per payment.");
    if (ref) seen.add(ref);
    const past = identified.get(ref);
    if (past) {
      remaining.delete(past);
      const old = keys.get(past);
      row.matched = true;
      if (row.day !== past.day || row.amount !== past.amount || old.native !== row.native) {
        info.previous = {entry:past, bill:old.bill};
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
      const old = keys.get(e);
      if (old?.ref && info.ref || old?.scope && info.scope && old.scope !== info.scope) continue;
      if (old && (old.unit !== row.unit || old.native !== row.native)) continue;
      if (e.day !== row.day || e.amount !== row.amount) continue;
      row.matched = true;
      remaining.delete(e);
      break;
    }
  }
}
