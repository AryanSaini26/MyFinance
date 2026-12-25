import { apply, kinds, validMonth } from "./ledger.mjs";
import { dayOK } from "./cashflow.mjs";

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
  const rows = [], excluded = {}, balances = { CAD: [], USD: [] };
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
    const transfer = tags.some(t => t && /^(?:transfer$|(?:internal|online banking)[ _-]transfer\b|transfer[ _-](?:in|out|between|to|from)\b|credit card payment\b)/i.test(t));
    const reason = !day.startsWith(month) ? "other month" : cells[status]?.toLowerCase() === "pending" ? "pending"
      : transfer ? "transfer or card payment" : cost <= 0 ? "credit or zero" : null;
    if (reason) {
      excluded[reason] = (excluded[reason] || 0) + 1;
      skipped++;
      continue;
    }
    const value = unit === "CAD" ? cost : convert(cost, options);
    if (unit === "USD") fx = { rate: options.rate, rateDate: options.rateDate };
    if (rows.length === 300 || value > 1e9 || !value) throw Error("Use up to 300 expenses of C$0.01 to C$10,000,000 each.");
    const key = day + "/" + value, left = counts.get(key) || 0;
    if (left) counts.set(key, left - 1);
    const kind = kinds.findIndex(k => k.toLowerCase() === cells[category]?.toLowerCase());
    rows.push({ day, amount: value, unit, native: cost, kind: kind < 0 ? kinds.indexOf("Other") : kind, matched: left > 0 });
  }
  return { rows, skipped, excluded, fx, format: isRBC ? "RBC" : isCash ? "Wealthsimple Cash" : "CSV",
    differences: { CAD: difference(balances.CAD), USD: difference(balances.USD) } };
}

// The caller swaps the in-memory state only after every selected entry passes.
export function postExpenses(state, month, rows) {
  return rows.reduce((s, { day, kind, amount }) =>
    apply(s, { type: "expense", id: crypto.randomUUID(), month, day, kind, amount }), state);
}

export function postBatch(state, month, { rows, report }) {
  if (!rows.length) throw Error("Choose at least one expense.");
  const next = postExpenses(state, month, rows);
  const entries = next.months[month].expenses.slice(-rows.length);
  const receipt = { month, ...report, createdAt: new Date().toISOString(), currency: "CAD", addedCents: rows.reduce((sum, r) => sum + r.amount, 0), rows };
  return [next, { month, entries, receipt }];
}

// Remove only unchanged members of the last batch. A later manual edit,
// replacement or unrelated expense with the same amount belongs to the user.
export function undoBatch(state, { month, entries }) {
  const current = state.months[month].expenses;
  return entries.reduce((next, e) => {
    const found = current.find(r => r.id === e.id);
    return found && found.day === e.day && found.kind === e.kind && found.amount === e.amount
      ? apply(next, { type: "remove", month, id: e.id }) : next;
  }, state);
}

export function reviewStatement(root, month, plan, money, publish, previous) {
  const file = root.querySelector("#statementFile"), output = root.querySelector("[role=status]");
  const preview = root.querySelector("section"), choose = root.querySelector("#chooseCSV");
  const list = root.querySelector(".statement-rows"), add = root.querySelector("#postCSV");
  let generation = 0;
  function clear() {
    generation++;
    list.onchange = null;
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
    receipt.querySelector("p").textContent = `Last import · ${previous.entries.length} added · ${money(previous.receipt.addedCents)}. Undo keeps edited entries. New imports replace this receipt.`;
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
    output.textContent = `${format} · ${rows.length} ${rows.length === 1 ? "debit" : "debits"} · ${matched} possible ${matched === 1 ? "match" : "matches"} · ${skipped} excluded${why ? " (" + why + ")" : ""}. ` +
      (fx ? `US$1 = C$${fx.rate} on ${fx.rateDate} (manual). ` : "") +
      (gaps.length ? "Absolute balance differences across adjacent rows · " + gaps.join(", ") + ". " : "No verifiable balance sequence. ") +
      "A match uses date and CAD amount once. Review before adding.";
    if (!rows.length) return;
    const boxes = rows.map(row => {
      const label = document.createElement("label"), box = document.createElement("input");
      box.type = "checkbox";
      box.checked = !row.matched;
      const native = row.unit === "USD" ? `US${money(row.native)} → ` : "";
      label.append(box, `${row.day} · ${kinds[row.kind]} · ${native}C${money(row.amount)}${row.matched ? " · Possible match" : ""}`);
      list.append(label);
      return box;
    });
    const selected = () => rows.filter((_, i) => boxes[i].checked);
    const update = () => {
      const picked = selected();
      add.disabled = !picked.length;
      add.textContent = `Add ${picked.length} · ${money(picked.reduce((sum, r) => sum + r.amount, 0))}`;
    };
    list.onchange = update;
    update();
    add.onclick = () => {
      try { publish({ rows: selected(), report: { ...report, eligible: rows.length, matched } }); }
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
