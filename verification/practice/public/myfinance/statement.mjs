import { apply, kinds, validMonth } from "./ledger.mjs";
import { dateAt, dayOK, monthly, project } from "./cashflow.mjs";
import { pace } from "./plans.mjs";

// Read a single record at a time. Reject ambiguous fields, including multiline
// descriptions. Never copy descriptions or bank identifiers to the preview.
const cap = 512000;
const rbc = "Account Type,Account Number,Transaction Date,Cheque Number,Description 1,Description 2,CAD$,USD$";
const cash = "date,transaction,description,amount,balance,currency";
function fields(line, number) {
  const cells = [];
  const column = /(?:"((?:[^"]|"")*)"|([^",]*)),/y;
  const input = line + ",";
  while (column.lastIndex < input.length) {
    const match = column.exec(input);
    if (!match || cells.length >= 64) throw Error(`Check the CSV format on line ${number}.`);
    cells.push((match[1] ?? match[2]).trim());
  }
  return cells;
}
function cents(raw, line) {
  if (!/^-?(?:\d{1,8}|\d{1,3}(?:,\d{3}){1,2})(?:\.\d{1,2})?$/.test(raw))
    throw Error(`Check the amount on line ${line}.`);
  const [d, c = ""] = raw.replaceAll(",", "").replace("-", "").split(".");
  return (Number(d) * 100 + Number(c.padEnd(2, "0"))) * (raw.startsWith("-") ? -1 : 1);
}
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

// Keep recognized movements out of spending. Less specific wording, such
// as an e-transfer to a merchant, needs a decision from the account holder.
function classify(tags) {
  const values = tags.filter(Boolean).map(t => t.toLowerCase().replace(/[\s_-]+/g, " ").trim());
  if (values.some(t => /^(?:transfer|(?:internal|online banking) transfer(?: in| out)?|transfer (?:in|out|between|to|from)|credit card payment)$/.test(t)))
    return "transfer or card payment";
  if (values.some(t => /\b(?:transfer|etransfer|card payment|payment to card)\b/.test(t))) return "review";
  return null;
}

// A debit can settle a same-amount reservation in the same month. Date and
// category help identify it. Neither is proof, even if there is one candidate.
function candidates(row, bills = []) {
  return bills.filter(b => b.amount === row.amount);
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
  const lines = text.replace(/^\uFEFF/, "").trimEnd().split(/\r?\n/);
  if (lines.length > 5001) throw Error("Use up to 5,000 statement rows.");
  const headers = fields(lines.shift(), 1).map(h => h.toLowerCase());
  const isRBC = headers.join(",") === rbc.toLowerCase();
  const isCash = headers.join(",") === cash;
  function find(...options) {
    const hits = headers.flatMap((h, i) => options.includes(h) ? [i] : []);
    if (hits.length > 1) throw Error(`Use one ${options[0]} column.`);
    return hits[0];
  }
  const date = find("date", "transaction date", "posting date");
  const amount = find("amount", "cad$", "amount (cad)"), debit = find("debit"), credit = find("credit");
  const currency = find("currency"), category = find("category"), status = find("status");
  const transaction = find("transaction"), description = find("description", "description 1");
  if (!isRBC && (find("usd$") != null || headers.includes("description 2") && headers.includes("cad$")))
    throw Error("Use all eight RBC columns in their original order.");
  if (date == null || (amount == null ? debit == null : debit != null || credit != null))
    throw Error("Use Date and Amount, or Date with Debit and optional Credit.");
  const counts = new Map();
  for (const e of expenses) {
    const key = e.day + "/" + e.amount;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const rows = [], excluded = {}, exclusions = [], balances = { CAD: [], USD: [] };
  let skipped = 0, fx;
  for (const [i, line] of lines.entries()) {
    const n = i + 2;
    if (!line.trim()) continue;
    const cells = fields(line, n);
    let day = cells[date];
    if (isRBC) day = day?.replace(/^(\d\d?)\/(\d\d?)\/(20\d\d)$/, (_, m, d, y) =>
      y + "-" + m.padStart(2, "0") + "-" + d.padStart(2, "0"));
    if (cells.length !== headers.length || !dayOK(day))
      throw Error(`Check line ${n}. Use ${isRBC ? "M/D/YYYY" : "YYYY-MM-DD"} dates and one entry per line.`);
    if (isRBC && !!cells[6] === !!cells[7]) throw Error(`Use either CAD$ or USD$ on line ${n}.`);
    const unit = isRBC ? (cells[7] ? "USD" : "CAD") : cells[currency]?.toUpperCase() ?? "CAD";
    if (!["CAD","USD"].includes(unit)) throw Error(`Use CAD or USD on line ${n}.`);
    if (!isRBC && unit === "USD" && ["cad$", "amount (cad)"].includes(headers[amount]))
      throw Error(`Conflicting currency on line ${n}.`);
    const cost = amount != null ? -cents(isRBC ? cells[6] || cells[7] : cells[amount], n) : cents(cells[debit] || "0", n);
    if (debit != null) {
      const paid = cents(cells[credit] || "0", n);
      if (cost < 0 || paid < 0 || (cost && paid) || (!cost && !paid && !cells[debit] && !cells[credit]))
        throw Error(`Use a positive debit or credit on line ${n}.`);
    }
    if (isCash) balances[unit].push({ day, amount: -cost, balance: cells[4] ? cents(cells[4], n) : null });
    const tags = [cells[category], cells[transaction], cells[description], isRBC && cells[5]];
    const movement = classify(tags);
    const reason = !day.startsWith(month) ? "other month" : cells[status]?.toLowerCase() === "pending" ? "pending"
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
    const key = day + "/" + value, left = counts.get(key) || 0;
    if (left) counts.set(key, left - 1);
    const kind = kinds.findIndex(k => k.toLowerCase() === cells[category]?.toLowerCase());
    rows.push({ line: n, day, amount: value, unit, native: cost,
      kind: kind < 0 ? kinds.indexOf("Other") : kind, matched: left > 0,
      uncertain: movement === "review" });
  }
  return { rows, skipped, excluded, exclusions, fx, format: isRBC ? "RBC" : isCash ? "Wealthsimple Cash" : "CSV",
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
    const { low } = project(month, plan.flow, months, 90);
    result.low = { date: low.date, event: low.label, cents: low.balance };
  }
  return result;
}

// Build the preview and the actual posting through the same immutable ledger
// operations. Revalidate the choices against the current month on every run.
function prepare(state, month, rows) {
  if (!rows.length) throw Error("Choose at least one expense.");
  const bills = state.months[month].bills || [];
  const linked = [], used = new Set();
  let next = state;
  for (const row of rows) {
    const options = candidates(row, bills);
    if (row.billId) {
      const bill = options.find(b => b.id === row.billId);
      if (!bill) throw Error("The reserved bill changed. Review your statement again.");
      if (used.has(bill.id)) throw Error("Two rows point to one bill. Match it once and review the other row.");
      used.add(bill.id);
      linked.push({ bill, index: bills.indexOf(bill) });
      next = apply(next, { type: "pay", month, id: bill.id, paidOn: row.day });
    } else {
      if ((options.length || row.uncertain || row.matched || plannedRent(row, state.months[month])) && row.choice !== "purchase")
        throw Error("Choose a bill, a separate purchase or skip this row.");
      next = postExpenses(next, month, [row]);
    }
  }
  return { next, linked, impact: { before: totals(state.months, month), after: totals(next.months, month) } };
}

export function postBatch(state, month, { rows, report }) {
  const { next, linked, impact } = prepare(state, month, rows);
  const entries = next.months[month].expenses.slice(-rows.length);
  const receipt = {
    month, ...report, batch: crypto.randomUUID(), createdAt: new Date().toISOString(),
    currency: "CAD", impact, addedCents: rows.reduce((sum, r) => sum + r.amount, 0),
    releasedCents: linked.reduce((sum, r) => sum + r.bill.amount, 0),
    rows: rows.map((row, i) => {
      const bill = linked.find(r => r.bill.id === row.billId)?.bill;
      return { ...row, entryId: entries[i].id, kind: entries[i].kind,
        action: bill ? "settled bill" : "purchase", due: bill?.day };
    }),
  };
  return [next, { month, entries, linked, receipt }];
}

// Remove only unchanged members of the last batch. A later manual edit,
// replacement or unrelated expense with the same amount belongs to the user.
export function undoBatch(state, { month, entries, linked = [] }) {
  const plan = state.months[month];
  if (!plan) return state;
  const ids = new Set(entries.filter(e => plan.expenses.some(r =>
    r.id === e.id && r.day === e.day && r.kind === e.kind && r.amount === e.amount
  )).map(e => e.id));
  if (!ids.size) return state;
  const result = { ...plan, expenses: plan.expenses.filter(e => !ids.has(e.id)) };
  const reopen = linked.filter(x => ids.has(x.bill.id)).sort((a, b) => a.index - b.index);
  if (reopen.length) {
    result.bills = [...(plan.bills || [])];
    if (result.bills.length + reopen.length > 60)
      throw Error("Make room for the original bills before undoing. Nothing changed.");
    for (const { bill, index } of reopen) result.bills.splice(index, 0, bill);
  }
  return { ...state, months: { ...state.months, [month]: result } };
}

export function reviewStatement(root, month, plan, money, publish, previous, months = { [month]: plan }) {
  const file = root.querySelector("#statementFile"), output = root.querySelector("[role=status]");
  const preview = root.querySelector("section"), choose = root.querySelector("#chooseCSV");
  const list = root.querySelector(".statement-rows"), add = root.querySelector("#postCSV");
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
  const explain = ({ before, after }) => {
    const room = before.available === after.available ? "Available stays at " + cad(after.available) :
      "Available " + cad(before.available) + " → " + cad(after.available);
    const released = before.reserved - after.reserved;
    const expenses = after.spent - before.spent;
    return room + ". " + (released ? cad(released) + " from reserved to spent. " : "") +
      (expenses > released ? "New spending " + cad(expenses - released) + ". " : "") +
      (before.low ? "90-day low " + cad(before.low.cents) + " on " + before.low.date +
        " → " + cad(after.low.cents) + " on " + after.low.date + " (" + after.low.event + ")." : "");
  };
  let generation = 0;
  function clear() {
    generation++;
    list.onchange = filter.onchange = null;
    filter.replaceChildren();
    excludedRows.textContent = "";
    impactText.textContent = "";
    list.replaceChildren();
    preview.hidden = true;
    add.onclick = null;
    output.textContent = "";
  }
  const rate = root.querySelector("#csvRate"), rateDate = root.querySelector("#csvRateDate");
  rate.oninput = rateDate.oninput = clear;
  if (previous) {
    const receipt = root.querySelector("#csvReceipt");
    receipt.hidden = false;
    const proof = previous.receipt;
    receipt.querySelector("p").textContent = `Last import · ${previous.entries.length} posted · ${cad(proof.addedCents)}. ` +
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

  function show(text) {
    const { rows, ...report } = compareStatement(text, month, plan.expenses, { rate: rate.value, rateDate: rateDate.value });
    const { skipped, excluded, format, fx, differences } = report;
    const matched = rows.filter(r => r.matched).length;
    const why = Object.entries(excluded).map(([reason, count]) => count + " " + reason).join(", ");
    const gaps = Object.entries(differences).filter(([, n]) => n != null).map(([unit, n]) => unit + " " + money(n));
    output.textContent = `${format} · ${rows.length} ${rows.length === 1 ? "debit" : "debits"} · ` +
      (matched ? `${matched} possible ${matched === 1 ? "match" : "matches"} with past expenses · ` : "") +
      `${skipped} excluded${why ? " (" + why + ")" : ""}. ` +
      (fx ? `US$1 = C$${fx.rate} on ${fx.rateDate} (manual). ` : "") +
      (gaps.length ? "Adjacent balance differences · " + gaps.join(", ") + ". Opening balance unverified. " : "No verifiable balance sequence. ") +
      (fx ? "Converted amounts are estimates rounded to the nearest cent. " : "") +
      (matched ? "Same date and CAD amount as a recorded expense. Tick only for another purchase." : "");
    const controls = rows.map(row => {
      const item = document.createElement("div"), label = document.createElement("label");
      item.className = "csv-item";
      const native = row.unit === "USD" ? `US${money(row.native)} → ` : "";
      const text = `Row ${row.line} · ${row.day} · ${native}${cad(row.amount)}`;
      const choices = candidates(row, plan.bills);
      const rent = plannedRent(row, plan);
      const category = document.createElement("select");
      category.setAttribute("aria-label", "Category for row " + row.line);
      kinds.forEach((kind, i) => category.add(new Option(kind, i)));
      category.value = String(row.kind);
      item.append(label, category);
      list.append(item);
      let read;
      if (choices.length || row.uncertain || rent) {
        label.className = "review-choice";
        const caption = document.createElement("span"), select = document.createElement("select");
        caption.textContent = text + (row.uncertain ? " · Possible transfer" : "") +
          (row.matched ? " · Possible recorded expense" : "") +
          (choices.length ? " · Same amount as a reserved bill" : "") +
          (rent ? ` · Rent is already scheduled for ${rent}. Skip the same payment to keep that date.` : "");
        select.name = "decision" + row.line;
        select.required = true;
        select.add(new Option("Choose how to record", ""));
        for (const bill of choices) {
          const number = choices.length > 1 ? " #" + (plan.bills.indexOf(bill) + 1) : "";
          select.add(new Option("Match " + kinds[bill.kind] + number + " · " + bill.day, bill.id));
        }
        select.add(new Option(choices.length || row.matched || rent ? "Separate purchase" : "Record purchase", "purchase"));
        select.add(new Option(rent ? "Already planned · skip" : "Skip this row", "skip"));
        label.append(caption, select);
        read = () => select.value;
      } else {
        const box = document.createElement("input");
        box.type = "checkbox";
        box.checked = !row.matched;
        label.append(box, text + (row.matched ? " · Possible match" : ""));
        read = () => box.checked ? "purchase" : "skip";
      }
      return { read, item, category, rent };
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
        } else if (choice === "purchase") picked.push({ ...row, kind: Number(controls[i].category.value), choice });
        else picked.push({ ...row, billId: choice });
      }
      add.textContent = "Nothing to post";
      impactText.textContent = "";
      if (!picked.length) return;
      try {
        const { linked, impact } = prepare({ months }, month, picked);
        impactText.textContent = "All selected rows across filters · " + explain(impact);
        add.textContent = (linked.length ? "Post " : "Add ") + picked.length + " · " +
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
    clear();
    const current = generation;
    try {
      if (source.size > cap) throw Error("Choose a CSV under 500 KB.");
      const text = await source.text();
      if (current === generation && root.isConnected) show(text);
    } catch (e) {
      if (current === generation) output.textContent = e.message;
    }
  };
}
