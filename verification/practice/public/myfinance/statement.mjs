import { apply, kinds, validMonth } from "./ledger.mjs";
import { dateAt, dayOK, monthly, project } from "./cashflow.mjs";
import { pace } from "./plans.mjs";

import { attachScope, assertFresh, billChoices, canReserve, decision, inAccount, outsideWindow, previousMatch, remember, reviewRows } from "./settlement.mjs";
import { parseBank, cap, rbc, cash } from "./bank-file.mjs";

function convert(cents, { rate, rateDate }) {
  if (typeof rate !== "string" || !/^(?:0|[1-9])(?:\.\d{1,6})?$/.test(rate) || !Number(rate) || !dayOK(rateDate))
    throw Error("Enter a dated CAD rate per US$1, then choose the file again.");
  const [whole, part = ""] = rate.split(".");
  return Number((BigInt(cents) * BigInt(whole + part.padEnd(6, "0")) + 500000n) / 1000000n);
}

// Compare adjacent native balances before any month or spending filters.
// The first balance cannot establish an opening amount. Reject ambiguous order.
function difference(rows) {
  if (rows.length < 2 || rows.some(r => r.balance == null)) return null;
  if (rows[0].day > rows.at(-1).day) rows.reverse();
  if (rows[0].day === rows.at(-1).day || rows.some((r, i) => i && rows[i-1].day > r.day)) return null;
  return rows.slice(1).reduce((sum, r, i) => sum + Math.abs(r.balance - rows[i].balance - r.amount), 0);
}

function availableBills(months, month, row) {
  const nearby = [-5,5].map(n => dateAt(row.day,n).slice(0,7));
  const bills = [...new Set([month,...nearby])].flatMap(m => months[m]?.bills || []);
  const past = previousMatch(row);
  if (past?.bill) bills.push(past.bill);
  return billChoices(row,bills);
}

// One full calendar month on each side, including short February and year
// boundaries. A date sort is for browsing, never a ranking of likely matches.
export function otherBills(months, month, row) {
  if (row.recorded || row.unit !== "CAD" || !validMonth(month) || !dayOK(row.day) ||
      !row.day.startsWith(month)) return [];
  const start = month + "-01";
  const bills = [-1,0,31].flatMap(offset =>
    months[dateAt(start,offset).slice(0,7)]?.bills ?? []);
  return outsideWindow(row,bills).sort((a,b) =>
    a.day.localeCompare(b.day) || a.amount-b.amount || a.id.localeCompare(b.id));
}

// A raw ID or a serialized copy cannot opt into the wider search. Bind the
// exact reservation revision the user inspected, and check it again at post.
const manual = new WeakMap();
export function manualDecision(row, bill, reason) {
  const selection = decision(row,bill.id,row.kind,reason);
  manual.set(selection,{bill,reason});
  return selection;
}

// A directory is deliberately separate from candidate generation. Only the
// reviewer can choose a reservation that fails the amount, date or kind test.
const directory = months => Object.values(months).flatMap(p => p.bills ?? []);
const canBrowse = (month,row) => !row.recorded && !row.corrected && row.unit === "CAD" &&
  validMonth(month) && dayOK(row.day) && row.day.startsWith(month);
export function findBills(months, month, row) {
  if (!canBrowse(month,row)) return [];
  return directory(months).filter(b=>inAccount(row,b)).sort((a,b)=>
    a.day.localeCompare(b.day) || a.amount-b.amount || a.id.localeCompare(b.id));
}

const inspectedBills = new WeakMap();
export function reviewedDecision(row, bill, mode) {
  if (mode !== "full" && !(mode === "partial" && row.amount > 0 && row.amount < bill.amount))
    throw Error("Choose full settlement or a smaller part payment.");
  const selection = decision(row,bill.id,bill.kind,"Confirmed payee");
  selection.settlement = mode;
  inspectedBills.set(selection,{bill,mode,amount:row.amount,day:row.day});
  return selection;
}

function resolveBill(months, month, row, choices) {
  const review = inspectedBills.get(row);
  if (review || row.settlement) {
    const bill = review?.bill;
    if (!bill || row.reason !== "Confirmed payee" || review.mode !== row.settlement ||
        row.day !== review.day || row.amount !== review.amount || row.billId !== bill.id ||
        !canBrowse(month,row) || !inAccount(row,bill) ||
        !months[bill.day.slice(0,7)]?.bills?.includes(bill))
      throw Error("The reviewed payment or bill changed. Choose the bill again.");
    return bill;
  }
  const selected = manual.get(row);
  if (!selected) return choices.find(b=>b.id===row.billId);
  const {bill,reason} = selected;
  if (!["Checked bank record","Confirmed bill date","Confirmed payee","Updated amount or date"].includes(reason) ||
      row.reason !== reason)
    throw Error("Choose a reason for matching a different due date.");
  if (bill.id !== row.billId || !otherBills(months,month,row).includes(bill))
    throw Error("The reserved bill changed. Review your statement again.");
  return bill;
}

// Rent recurs in the calendar without a bill ID. It already reduces the
// monthly balance. Allow two days either way for posting delays, without
// using another month's reserve or treating the amount as proof of identity.
function plannedRent(row, { flow }) {
  if (flow?.rent !== row.amount) return;
  const month = row.day.slice(0, 7);
  for (const offset of [0, 1, -1, 2, -2]) {
    const day = dateAt(row.day, offset);
    if (day.startsWith(month) && monthly(day, flow.rentDay)) return day;
  }
}

export function compareStatement(text, month, expenses, options = {}) {
  if (!validMonth(month) || text.length > cap) throw Error("Choose a month and a CSV under 500 KB.");
  const { entries, format } = parseBank(text);
  options.inspect?.(entries);
  const rows = [], excluded = {}, exclusions = [], balances = { CAD: [], USD: [] };
  let skipped = 0, fx;
  for (const row of entries) {
    const { day, unit, amount, line: n, kind, movement, pending } = row;
    if (!pending) balances[unit].push(row);
    const cost = -amount;
    const reason = !day.startsWith(month) ? "other month" : pending ? "pending"
      : movement && movement !== "review" ? movement : cost <= 0 ? "credit or zero" : null;
    if (reason) {
      excluded[reason] = (excluded[reason] || 0) + 1;
      exclusions.push({ line: n, reason });
      skipped++;
      continue;
    }
    const value = unit === "CAD" ? cost : convert(cost, options);
    if (unit === "USD") fx = { rate: options.rate, rateDate: options.rateDate };
    if (rows.length === 300 || value > 1e9 || !value) throw Error("Use up to 300 expenses of C$0.01 to C$10,000,000 each.");
    rows.push({ line: n, day, amount: value, unit, native: cost,
      kind, matched: false,
      uncertain: movement === "review" });
  }
  reviewRows(rows, entries, expenses, month);
  return { rows, skipped, excluded, exclusions, fx, format,
    differences: { CAD: difference(balances.CAD), USD: difference(balances.USD) } };
}

// The caller swaps the in-memory state only after every selected entry passes.
export function postExpenses(state, month, rows) {
  return rows.reduce((s, { day, kind, amount }) =>
    apply(s, { type: "expense", id: crypto.randomUUID(), month, day, kind, amount }), state);
}

function totals(months, month) {
  const plan = months[month];
  const { available, spent, due } = pace(plan, month, month + "-01");
  const result = { available, spent, reserved: due };
  if (plan.flow) {
    const { low, balance } = project(month, plan.flow, months, 90);
    result.close = balance;
    result.low = { date: low.date, event: low.label, cents: low.balance };
  }
  return result;
}

// Build the preview and the actual posting through the same immutable ledger
// operations. Revalidate the choices against the current month on every run.
function prepare(state, month, rows) {
  if (!rows.length) throw Error("Choose at least one expense.");
  const partials = [], linked = [], used = new Set(), replaced = [], scheduled = [], resolved = [];
  const inspected = Object.values(state.months).flatMap(m=>m.expenses);
  let next = state;
  for (const row of rows) {
    if (!row.day.startsWith(month)) throw Error("Reopen this statement for the payment month.");
    assertFresh(row,inspected);
    if (row.recorded) throw Error("This bank transaction has already been recorded.");
    const options = availableBills(state.months,month,row);
    const bill = resolveBill(state.months,month,row,options);
    const previous = previousMatch(row);
    if (row.corrected && !previous) throw Error("Reopen this statement to confirm the correction.");
    if (previous?.partial)
      throw Error("This correction affects a part payment. Skip it and review the original expense and remaining bill together.");
    if (previous) {
      const source = previous.entry.day.slice(0,7);
      if (!next.months[source]?.expenses.includes(previous.entry))
        throw Error("The original charge changed. Reopen your file.");
      replaced.push({...previous, index:state.months[source].expenses.indexOf(previous.entry), slot:rows.indexOf(row)});
      next = undoBatch(next, {month:source, entries:[previous.entry],
        linked: previous.bill ? [{bill:previous.bill,index:60}] : []});
    }
    if (row.billId) {
      if (!bill) throw Error("The reserved bill changed. Review your statement again.");
      if (used.has(bill.id)) throw Error("Two rows point to one bill. Match it once and review the other row.");
      used.add(bill.id);
      const owner = bill.day.slice(0,7);
      const index = state.months[owner].bills?.indexOf(bill) ?? -1;
      if (row.settlement === "partial") {
        // Leave the reservation ID, original due date and account evidence
        // on the balance. The debit is a separate, independently editable row.
        next = apply(next,{type:"amend",target:"bill",month:owner,id:bill.id,
          day:bill.day,kind:bill.kind,amount:bill.amount-row.amount});
        next = postExpenses(next,month,[{...row,kind:bill.kind}]);
        partials.push({bill,remaining:next.months[owner].bills[index],entry:next.months[month].expenses.at(-1)});
      } else {
        if (index >= 0) linked.push({ bill, index });
        next = apply(next, { type: "pay", month:owner, id: bill.id, paidOn: row.day });
        if (bill.amount !== row.amount) next = apply(next, { type:"amend", target:"expense",
          month, id:bill.id, amount:row.amount, day:row.day, kind:bill.kind });
      }
    } else {
      if (row.choice !== "purchase" && (options.length || row.uncertain || row.matched ||
          plannedRent(row, state.months[month]) || otherBills(state.months,month,row).length))
        throw Error("Choose a bill, a separate purchase or skip this row.");
      next = postExpenses(next, month, [row]);
    }
    const entry = next.months[month].expenses.at(-1);
    if (row.settlement === "partial") remember(row,entry,undefined,true);
    else remember(row,entry,bill);
    resolved.push(bill);
    inspected.push(entry);
    if (row.reserveNext) {
      const { nextDay:day, amount, kind } = row.recurring;
      const destination = day.slice(0,7);
      if (!canReserve(next.months,row.recurring))
        throw Error("Check the next month's plan. A similar bill may already be there.");
      next = apply(next,{type:"bill",id:crypto.randomUUID(),month:destination,day,amount,kind});
      const bill = next.months[destination].bills.at(-1);
      attachScope(row,bill);
      scheduled.push({bill,entryId:entry.id,hadBills:!!state.months[destination].bills});
    }
  }
  const before = totals(state.months,month), after = totals(next.months,month);
  const impact = {before,after};
  // Distinguish a change in payment month from a change in total commitments.
  // Never sum rolling forecast balances, which can cover overlapping dates.
  for (const [key,plan] of Object.entries(state.months)) {
    if (key === month || plan === next.months[key]) continue;
    const room = p => pace(p,key,key+"-01").available;
    const from = room(plan), to = room(next.months[key]);
    (impact.otherMonths ??= []).push({month:key,before:from,after:to});
    impact.netCents = (impact.netCents ?? before.available-after.available) + from-to;
  }
  return { next, linked, partials, replaced, scheduled, impact, resolved };
}

export function postBatch(state, month, { rows, report }) {
  const { next, linked, partials, replaced, scheduled, impact, resolved } = prepare(state, month, rows);
  const entries = next.months[month].expenses.slice(-rows.length);
  const receipt = {
    month, ...report, batch: crypto.randomUUID(), createdAt: new Date().toISOString(),
    currency: "CAD", impact, addedCents: rows.reduce((sum, r) => sum + r.amount, 0),
    releasedCents: linked.reduce((sum, r) => sum + r.bill.amount, 0) + partials.reduce((sum,r)=>sum+r.entry.amount,0),
    rows: rows.map((row, i) => {
      const bill = resolved[i];
      return { ...row, entryId: entries[i].id, kind: entries[i].kind,
        ...(manual.has(row) ? {manualDate:true} : {}),
        ...(row.settlement==="partial" ? {action:"part payment",remainingCents:bill.amount-row.amount}
          : {action:bill ? "settled bill" : "purchase"}), due:bill?.day, reservedCents:bill?.amount };
    }),
  };
  return [next, { month, entries, linked, partials, replaced, scheduled, receipt }];
}

// Remove only unchanged members of the last batch. A later manual edit,
// replacement or unrelated expense with the same amount belongs to the user.
export function undoBatch(state, { month, entries, linked = [], partials = [], replaced = [], scheduled = [] }) {
  const plan = state.months[month];
  if (!plan) return state;
  // Even an amendment back to identical values is a later user revision.
  const ids = new Set(entries.filter(e => plan.expenses.includes(e)).map(e => e.id));
  if (!ids.size) return state;
  const result = { ...plan, expenses: plan.expenses.filter(e => !ids.has(e.id)) };
  const months = {...state.months, [month]:result};
  for (const {bill,remaining,entry} of partials) {
    if (!ids.has(entry.id)) continue;
    const m = bill.day.slice(0,7), owner = months[m];
    if (!owner?.bills?.includes(remaining))
      throw Error("The remaining bill changed. Nothing was undone.");
    months[m] = {...owner,bills:owner.bills.map(b=>b===remaining ? bill : b)};
  }
  for (const {bill,entryId,hadBills} of scheduled) {
    if (!ids.has(entryId)) continue;
    const m = bill.day.slice(0,7), plan = months[m];
    if (plan?.bills?.includes(bill)) {
      months[m] = {...plan,bills:plan.bills.filter(b=>b!==bill)};
      if (hadBills === false && !months[m].bills.length) delete months[m].bills;
    }
  }
  for (const change of [...replaced].sort((a,b)=>a.index-b.index)) {
    if (!ids.has(entries[change.slot].id)) continue;
    if (change.bill && entries[change.slot].id !== change.bill.id) {
      const m = change.bill.day.slice(0,7), old = months[m];
      if (!old?.bills?.includes(change.bill)) throw Error("The reopened bill changed. Nothing was undone.");
      months[m] = {...old,bills:old.bills.filter(b=>b!==change.bill)};
    }
    const source = change.entry.day.slice(0,7), owner = months[source];
    if (!owner || owner.expenses.length + (owner.bills?.length || 0) >= 360 ||
        owner.expenses.some(e=>e.id===change.entry.id) || owner.bills?.some(b=>b.id===change.entry.id))
      throw Error("The original payment month changed or is full. Nothing was undone.");
    const expenses = owner.expenses.slice();
    expenses.splice(change.index,0,change.entry);
    months[source] = {...owner,expenses};
  }
  const reopen = linked.filter(x => ids.has(x.bill.id)).sort((a,b)=>a.index-b.index);
  for (const {bill,index} of reopen) {
    const m = bill.day.slice(0,7), owner = months[m];
    if (!owner || owner.bills?.length >= 60 || owner.expenses.length + (owner.bills?.length || 0) >= 360 ||
        owner.bills?.some(b=>b.id===bill.id) ||
        owner.expenses.some(e=>e.id===bill.id)) throw Error("Make room for the original bills before undoing. Nothing changed.");
    const bills = [...(owner.bills || [])];
    bills.splice(index,0,bill);
    months[m] = {...owner,bills};
  }
  return {...state,months};
}

export function reviewStatement(root, month, plan, money, publish, previous, months = { [month]: plan }, checkFile) {
  const file = root.querySelector("#statementFile"), output = root.querySelector("[role=status]");
  const preview = root.querySelector("section"), choose = root.querySelector("#chooseCSV");
  const list = root.querySelector(".statement-rows"), add = root.querySelector("#postCSV");
  const reconciliation = document.createElement("div");
  list.before(reconciliation);
  const impactText = document.createElement("p");
  impactText.id = "csvImpact";
  impactText.setAttribute("aria-live", "polite");
  const filter = document.createElement("select"), excludedRows = document.createElement("p");
  filter.setAttribute("aria-label", "Filter statement rows");
  filter.id = "csvFilter";
  excludedRows.className = "excluded-row";
  list.before(filter);
  list.after(impactText);
  const cad = n => (n < 0 ? "−" : "") + "C" + money(Math.abs(n));
  const explain = ({ before, after, otherMonths, netCents }) => {
    const room = before.available === after.available ? "Available stays at " + cad(after.available) :
      "Available " + cad(before.available) + " → " + cad(after.available);
    const released = before.reserved - after.reserved;
    const expenses = after.spent - before.spent;
    const change = n => n > 0 ? "outflows up " + cad(n) : n < 0 ? "outflows down " + cad(-n) : "outflows unchanged";
    return (otherMonths ? month + " · " : "") + room + ". " +
      (released > 0 ? cad(released) + " from reserved to spent. " : released < 0 ? cad(-released) + " back on reserve. " : "") +
      (otherMonths ? otherMonths.map(r=>r.month+" · Available "+
        (r.before===r.after ? "stays at "+cad(r.after) : cad(r.before)+" → "+cad(r.after))+". ").join("") +
        "Across months, " + change(netCents) + ". " : expenses !== released ? "Planned " + change(expenses-released) + ". " : "") +
      (before.low ? "90-day low " + cad(before.low.cents) + " on " + before.low.date +
        " → " + cad(after.low.cents) + " on " + after.low.date + " (" + after.low.event + "). Close " + cad(after.close) + "." : "");
  };
  let generation = 0;
  function clear() {
    generation++;
    list.onchange = filter.onchange = null;
    filter.replaceChildren();
    excludedRows.textContent = "";
    impactText.textContent = "";
    reconciliation.replaceChildren();
    list.replaceChildren();
    preview.hidden = true;
    rate.disabled = rateDate.disabled = false;
    add.onclick = null;
    output.textContent = "";
  }
  const rate = root.querySelector("#csvRate"), rateDate = root.querySelector("#csvRateDate");
  rate.oninput = rateDate.oninput = () => { generation++; };
  if (previous) {
    const receipt = root.querySelector("#csvReceipt");
    receipt.hidden = false;
    const proof = previous.receipt;
    receipt.querySelector("p").textContent = `Last import · ${previous.entries.length} posted · ${cad(proof.addedCents)}. ` +
      proof.rows.filter(r=>r.remainingCents).map(r=>cad(r.remainingCents)+" still reserved for "+r.due+". ").join("") +
      explain(proof.impact) + " Undo reopens matched bills and keeps later edits. A new import replaces this receipt.";
    root.querySelector("#undoCSV").onclick = () => {
      try { publish(null); } catch (e) { output.textContent = e.message; }
    };
    root.querySelector("#exportReceipt").onclick = () => {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([JSON.stringify(previous.receipt, null, 2)], { type: "application/json" }));
      a.download = "MyFinance-receipt-" + month + ".json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
  }

  // Mount only the lookup button per debit. The month index, options and
  // single-row preview are built on demand, even in a 300-row statement.
  function billFinder(row,item,text,smaller) {
    const toggle = document.createElement("button"), panel = document.createElement("div");
    toggle.type = "button";
    toggle.className = "find-bill";
    panel.hidden = true;
    panel.className = "bill-finder";
    panel.id = "finder-" + row.line;
    toggle.setAttribute("aria-controls",panel.id);
    const setTitle = () => {
      toggle.textContent = !panel.hidden ? "Cancel bill lookup" :
        smaller ? "Pay part or find another bill" : "Find a reserved bill";
      toggle.setAttribute("aria-label",toggle.textContent+" for row "+row.line);
      toggle.setAttribute("aria-expanded",String(!panel.hidden));
    };
    setTitle();
    item.append(toggle,panel);
    let chosen;
    toggle.onclick = () => {
      chosen = undefined;
      panel.hidden = !panel.hidden;
      setTitle();
      item.classList.toggle("finding",!panel.hidden);
      panel.replaceChildren();
      if (!panel.hidden) {
        // Keep the row in view as its decision changes from picked to pending.
        if (filter.value !== "all") filter.value = "all";
        const bills = findBills(months,month,row);
        const title = document.createElement("strong"), hint = document.createElement("span");
        title.textContent = text;
        hint.textContent = "All unpaid bills by date. Check the payee against your statement.";
        const select = label => {
          const s = document.createElement("select");
          s.setAttribute("aria-label",label+" for row "+row.line);
          return s;
        };
        const period = select("Due month"), due = select("Reserved bill"), how = select("Payment type");
        const periods = [...new Set(bills.map(b=>b.day.slice(0,7)))];
        period.add(new Option("All months ("+bills.length+")",""));
        for (const m of periods) period.add(new Option(m,m));
        period.hidden = periods.length < 2;
        const evidence = document.createElement("span"), outcome = document.createElement("span");
        outcome.setAttribute("aria-live","polite");
        const confirm = document.createElement("label"), agree = document.createElement("input");
        agree.type = "checkbox";
        confirm.append(agree,"I checked the payee and balance");
        panel.append(title,hint,period,due,evidence,how,outcome,confirm);
        const reset = () => {
          chosen = undefined;
          agree.checked = false;
          confirm.hidden = true;
          outcome.textContent = "";
        };
        period.onchange = () => {
          due.replaceChildren(new Option("Choose a bill",""));
          bills.forEach((b,i) => {
            if (!b.day.startsWith(period.value)) return;
            due.add(new Option(b.day+" · "+cad(b.amount)+" · "+kinds[b.kind]+" #"+(i+1),i));
          });
          due.onchange();
        };
        due.onchange = () => {
          reset();
          const b = bills[due.value];
          how.hidden = !b;
          evidence.textContent = "";
          if (!b) return;
          const gap = Math.round((Date.parse(row.day)-Date.parse(b.day))/86400000);
          evidence.textContent = kinds[b.kind]+" · "+cad(b.amount)+" due "+b.day+" · "+
            (gap ? Math.abs(gap)+(Math.abs(gap)===1 ? " day" : " days")+(gap<0 ? " early" : " late") : "on time");
          how.replaceChildren(new Option("How much did this settle?",""));
          if (row.amount < b.amount) how.add(new Option("Keep "+cad(b.amount-row.amount)+" due","partial"));
          how.add(new Option("Fully paid · clear "+cad(b.amount),"full"));
        };
        how.onchange = () => {
          reset();
          if (!how.value) return;
          try {
            const option = reviewedDecision(row,bills[due.value],how.value);
            outcome.textContent = explain(prepare({months},month,[option]).impact);
            confirm.hidden = false;
            agree.onchange = () => { chosen = agree.checked ? option : undefined; };
          } catch(e) { outcome.textContent = e.message; }
        };
        period.onchange();
      }
      list.onchange();
      if (!panel.hidden && !item.hidden) panel.querySelector("select:not([hidden])").focus();
    };
    return () => panel.hidden ? null : chosen || "";
  }

  function show(text) {
    let ledger;
    const { rows, ...report } = compareStatement(text, month, Object.values(months).flatMap(m=>m.expenses), {
      rate: rate.value, rateDate: rateDate.value, inspect: entries => { ledger = entries; }
    });
    clear();
    rate.disabled = rateDate.disabled = true;
    checkFile?.(reconciliation, ledger);
    const { skipped, excluded, format, fx } = report;
    const matched = rows.filter(r => r.matched).length;
    const why = Object.entries(excluded).map(([reason, count]) => count + " " + reason).join(", ");
    output.textContent = `${format} · ${rows.length} ${rows.length === 1 ? "debit" : "debits"} · ` +
      (matched ? `${matched} possible ${matched === 1 ? "match" : "matches"} with past expenses · ` : "") +
      `${skipped} excluded${why ? " (" + why + ")" : ""}. ` +
      (fx ? `US$1 = C$${fx.rate} on ${fx.rateDate} (manual). ` : "") +
      (fx ? "Converted amounts are estimates rounded to the nearest cent. " : "") +
      (matched ? "Review bank references and possible same-day duplicates. Tick only for another purchase." : "");
    const directoryBills = directory(months);
    const controls = rows.map(row => {
      const item = document.createElement("div"), label = document.createElement("label");
      item.className = "csv-item";
      const native = row.unit === "USD" ? `US${money(row.native)} → ` : "";
      const text = `Row ${row.line} · ${row.day} · ${native}${cad(row.amount)}`;
      const choices = availableBills(months,month,row);
      const alternatives = row.recorded ? [] : otherBills(months,month,row);
      const rent = plannedRent(row, plan);
      const category = document.createElement("select");
      category.setAttribute("aria-label", "Category for row " + row.line);
      kinds.forEach((kind, i) => category.add(new Option(kind, i)));
      category.value = String(row.kind);
      item.append(label, category);
      list.append(item);
      let read, reason, classify;
      if (row.recorded) {
        label.textContent = text + " · Already posted · bank reference matched" +
          (row.edited ? " · Kept your later edit" : "") +
          (row.previousReason ? " · " + row.previousReason : "");
        read = () => "skip";
      } else if (choices.length || alternatives.length || row.uncertain || row.corrected || row.recurring || rent) {
        label.className = "review-choice";
        const caption = document.createElement("span"), select = document.createElement("select");
        const prior = previousMatch(row);
        caption.textContent = text + (row.uncertain ? " · Possible transfer" : "") +
          (prior ? " · Bank correction · replaces " + cad(prior.entry.amount) + " on " + prior.entry.day +
            (row.edited ? " including your edit" : "") : row.matched ? " · Possible recorded expense" : "") +
          (row.recurring ? " · 3 monthly payments · expected " + cad(row.recurring.amount) + " on " + row.recurring.day : "") +
          (choices.length ? choices.every(b=>b.amount === row.amount) ? " · Same amount as a reserved bill" : " · Possible variable bill" : "") +
          (rent ? ` · Rent is already scheduled for ${rent}. Skip the same payment to keep that date.` : "");
        if (alternatives.length) caption.textContent += " · Other due dates available. Check the payee.";
        select.name = "decision" + row.line;
        select.required = true;
        select.add(new Option("Choose how to record", ""));
        const shortDate = day => new Date(day+"T12:00").toLocaleDateString("en-CA",{
          month:"short",day:"numeric",...(day.slice(0,4)===month.slice(0,4) ? {} : {year:"numeric"})
        });
        const labelFor = b => shortDate(b.day) + " · " + cad(b.amount).replace(/\.00$/,"") + " · " + kinds[b.kind];
        for (const bill of choices) {
          const number = choices.length > 1 ? " #" + (choices.indexOf(bill)+1) : "";
          const name = alternatives.length ? labelFor(bill) + number :
            "Match " + kinds[bill.kind] + number + " · " + bill.day + " · " + cad(bill.amount);
          select.add(new Option(name, bill.id));
        }
        select.add(new Option(prior?.bill ? "Replace expense and reopen bill" : prior ? "Replace expense" :
          choices.length || alternatives.length || row.matched || rent ? "Separate purchase" : "Record purchase", "purchase"));
        select.add(new Option(rent ? "Already planned · skip" : "Skip this row", "skip"));
        // An amount and date can match two different merchants. Explain
        // what a link will release before the reviewer chooses a bill.
        if (choices.length === 1 && !prior) {
          const bill = choices[0];
          const delta = row.amount - bill.amount;
          const offset = (Date.parse(row.day) - Date.parse(bill.day)) / 86400000;
          const when = !offset ? "On the due date" :
            Math.abs(offset) + (Math.abs(offset) === 1 ? " day" : " days") + (offset < 0 ? " early" : " late");
          const value = delta ? cad(Math.abs(delta)) + (delta < 0 ? " less" : " more") : "Exact amount";
          const hint = document.createElement("span");
          hint.className = "bill-evidence";
          hint.id = "billEvidence-" + row.line;
          const terms = document.createElement("strong");
          terms.textContent = value + " · " + when;
          hint.append(terms, "Check the payee and full settlement. A match clears the entire " +
            cad(bill.amount) + " reservation, even for a smaller debit.");
          select.setAttribute("aria-describedby", hint.id);
          item.append(hint);
        }
        label.append(caption, select);
        const options = new Map(alternatives.map(b => [b.id,b]));
        classify = (id, kind, why) => options.has(id)
          ? manualDecision(row, options.get(id), why)
          : decision(row, id, kind, why);
        let refresh;
        if (alternatives.length) {
          item.classList.add("other-dates");
          const toggle = document.createElement("button"), dates = document.createElement("div");
          const group = document.createElement("optgroup");
          group.label = "Outside five days · verify manually";
          const title = "Check other due dates (" + alternatives.length + ")";
          toggle.type = "button";
          toggle.className = "bill-dates";
          toggle.setAttribute("aria-expanded","false");
          toggle.textContent = title;
          dates.id = "billDates-" + row.line;
          dates.className = "bill-offsets";
          dates.hidden = true;
          toggle.setAttribute("aria-controls", dates.id);
          toggle.setAttribute("aria-label", title + " for row " + row.line);
          toggle.onclick = () => {
            const show = dates.hidden;
            if (show && !group.childElementCount) {
              for (const b of alternatives) {
                const diff = Math.round((Date.parse(row.day)-Date.parse(b.day))/86400000);
                const gap = Math.abs(diff) + " days " + (diff < 0 ? "early" : "late");
                const name = labelFor(b);
                group.append(new Option(name,b.id));
                const line = document.createElement("div"), due = document.createElement("strong");
                due.textContent = b.day;
                line.append(due,document.createTextNode(cad(b.amount) + " · " + gap));
                dates.append(line);
              }
            }
            if (show) select.insertBefore(group, select.querySelector('option[value="purchase"]'));
            else {
              if (options.has(select.value)) {
                select.value = "";
                reason.value = "";
              }
              group.remove();
            }
            dates.hidden = !show;
            toggle.setAttribute("aria-expanded",String(show));
            toggle.textContent = show ? "Hide other due dates" : title;
            toggle.setAttribute("aria-label",toggle.textContent + " for row " + row.line);
            refresh();
            update();
          };
          // Keep the decision after the disclosure in the tab order.
          label.before(caption,toggle,dates);
          caption.id = "debit-" + row.line;
          select.setAttribute("aria-labelledby",caption.id);
        }
        if (choices.length > 1 || alternatives.length || row.corrected) {
          reason = document.createElement("select");
          reason.setAttribute("aria-label","Reason for row " + row.line);
          reason.add(new Option("Choose a reason",""));
          for (const option of ["Checked bank record","Confirmed bill date","Confirmed payee","Separate charge","Updated amount or date"])
            reason.add(new Option(option,option));
          select.onchange = () => {
            reason.value = "";
            for (const option of reason.options)
              if (option.value === "Separate charge") option.disabled = select.value !== "purchase";
          };
          item.append(reason);
        }
        if (choices.length || alternatives.length) {
          const detail = document.createElement("details"), summary = document.createElement("summary");
          summary.textContent = "Compare cash impact";
          detail.append(summary);
          detail.style.gridColumn = "1 / -1";
          refresh = () => {
            detail.querySelectorAll("p").forEach(p => p.remove());
            if (!detail.open) return;
            const bills = item.querySelector(".bill-dates[aria-expanded=true]") ? [...choices,...alternatives] : choices;
            for (const [i,choice] of [...bills.map(b=>b.id),"purchase"].entries()) {
              const p = document.createElement("p");
              const label = bills[i] ? "Bill " + (i+1) + " · " + bills[i].day : "Separate";
              try {
                const {impact} = prepare({months},month,[classify(choice,row.kind,"Confirmed bill date")]);
                p.textContent = label + " · " + explain(impact);
              } catch(e) { p.textContent = e.message; }
              detail.append(p);
            }
          };
          detail.ontoggle = refresh;
          item.append(detail);
        }
        read = () => {
          if (reason) reason.hidden = !select.value || select.value === "skip" ||
            (select.value === "purchase" && !row.corrected && choices.length < 2);
          return reason && !reason.hidden && !reason.value ? "" : select.value;
        };
      } else {
        const box = document.createElement("input");
        box.type = "checkbox";
        box.checked = !row.matched;
        label.append(box, text + (row.matched ? " · Possible match" : ""));
        read = () => box.checked ? "purchase" : "skip";
      }
      let reserve;
      if (row.recurring && !row.matched) {
        const {nextDay,amount} = row.recurring;
        if (canReserve(months,row.recurring)) {
          const label = document.createElement("label");
          label.style.gridColumn = "1 / -1";
          reserve = document.createElement("input");
          reserve.type = "checkbox";
          label.append(reserve,"Reserve " + cad(amount) + " for " + nextDay + " when posting");
          item.append(label);
        }
      }
      const lookup = canBrowse(month,row) && directoryBills.some(b=>inAccount(row,b))
        ? billFinder(row,item,text,[...choices,...alternatives].some(b=>row.amount<b.amount)) : () => null;
      return {read:()=>lookup() ?? read(), item, category, rent, reason, reserve, classify};
    });
    const views = { all: "All debits", review: "Needs decision", picked: "Selected", skip: "Skipped", excluded: "Excluded by file rules" };
    for (const key of Object.keys(views)) filter.add(new Option(views[key], key));
    filter.hidden = !rows.length;
    list.append(excludedRows);
    const group = choice => !choice ? "review" : choice === "skip" ? "skip" : "picked";
    function display(decisions) {
      const view = filter.value;
      const counts = { all: rows.length, review: 0, picked: 0, skip: 0, excluded: skipped };
      const active = document.activeElement;
      let lostFocus = false;
      controls.forEach(({ item, category }, i) => {
        const choice = decisions[i], key = group(choice);
        counts[key]++;
        category.hidden = choice !== "purchase";
        item.hidden = view !== "all" && view !== key;
        if (item.hidden && item.contains(active)) lostFocus = true;
      });
      for (const option of filter.options) option.textContent = views[option.value] + " (" + counts[option.value] + ")";
      excludedRows.textContent = "";
      if (!rows.length || view === "excluded") {
        const reasons = report.exclusions.map(e => `Row ${e.line} · ${e.reason}`).join("\n");
        excludedRows.textContent = (!rows.length ? "No spending to add. Your budget is unchanged.\n" : "") +
          (reasons || "No excluded rows.");
      } else if (!counts[view]) {
        excludedRows.textContent = view === "review" ? "All decisions made. Check Selected before posting." : "No rows in this view.";
      }
      if (lostFocus) (list.querySelector(".csv-item:not([hidden]) :is(input,select)") || filter).focus();
      return counts;
    }
    filter.onchange = () => {
      display(controls.map(c => c.read()));
      list.scrollTop = 0;
    };
    let payload;
    const update = () => {
      payload = null;
      add.disabled = true;
      const decisions = controls.map(c => c.read());
      const { review: remaining } = display(decisions);
      if (remaining) {
        add.textContent = "Review " + remaining + (remaining === 1 ? " row" : " rows");
        impactText.textContent = "Review flagged debits before posting. Your plan is unchanged.";
        return;
      }
      const picked = [], ignored = [];
      for (const [i, row] of rows.entries()) {
        const choice = decisions[i];
        if (choice === "skip") {
          ignored.push({ line: row.line, reason: controls[i].rent ? "scheduled rent" : row.matched ? "possible recorded expense" :
            row.uncertain ? "possible transfer" : "not selected" });
        } else {
          const {classify,category,reason} = controls[i];
          const selected = typeof choice === "object" ? choice : classify ? classify(choice,Number(category.value),reason?.value)
            : decision(row,choice,Number(category.value));
          if (typeof choice === "string" && controls[i].reserve?.checked) selected.reserveNext = true;
          picked.push(selected);
        }
      }
      add.textContent = "Nothing to post";
      impactText.textContent = "";
      if (!picked.length) return;
      try {
        const { linked, partials, impact } = prepare({ months }, month, picked);
        impactText.textContent = "All selected rows across filters · " + explain(impact);
        add.textContent = (linked.length || partials.length ? "Post " : "Add ") + picked.length + " · " +
          money(picked.reduce((sum, r) => sum + r.amount, 0));
        payload = { rows: picked, report: { ...report, eligible: rows.length, matched, ignored } };
        add.disabled = false;
      } catch (e) { impactText.textContent = e.message; }
    };
    list.onchange = update;
    update();
    add.onclick = () => {
      try { if (payload) publish(payload); }
      catch (e) { output.textContent = e.message; }
    };
    preview.hidden = false;
  }
  choose.onclick = () => file.click();
  root.querySelector("#cancelCSV").onclick = () => { clear(); choose.focus(); };
  root.querySelector("#sampleCSV").onclick = () => {
    clear();
    show(`Date,Amount,Category\n${month}-01,-34.75,Groceries\n${month}-02,-6.50,Dining\n${month}-03,150,Income`);
  };
  const [year, m] = month.split("-");
  root.querySelector("#rbcCSV").onclick = () => {
    clear();
    show(`${rbc}
Chequing,DEMO,${m}/1/${year},,Cafe,,-12.50,
Chequing,DEMO,${m}/1/${year},,Cafe,,-12.50,
Chequing,DEMO,${m}/2/${year},,Online Banking transfer,,-75.00,`);
  };
  root.querySelector("#cashCSV").onclick = () => {
    clear();
    show(`${cash}
${month}-01,PURCHASE,Cafe,-12.50,87.50,CAD
${month}-01,PURCHASE,Cafe,-12.50,75.00,CAD
${month}-02,INTERNAL_TRANSFER,Move,-45.00,30.00,CAD
${month}-03,PURCHASE,Transit,-5.00,25.00,CAD`);
  };
  file.onchange = async () => {
    const source = file.files[0];
    file.value = "";
    if (!source) return;
    const current = ++generation;
    try {
      if (source.size > cap) throw Error("Choose a CSV under 500 KB.");
      const text = await source.text();
      if (current === generation && root.isConnected) show(text);
    } catch (e) {
      if (current === generation) output.textContent = e.message + (preview.hidden ? "" : " Previous preview kept.");
    }
  };
}
