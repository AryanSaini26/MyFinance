import { apply, kinds, validMonth } from "./ledger.mjs";

// Read a single record at a time. Reject ambiguous fields, including multiline
// descriptions. Only a date, integer cents and a known category survive parsing.
const cap = 512000;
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
    throw Error(`Check the CAD amount on line ${line}.`);
  const [d, c = ""] = raw.replaceAll(",", "").replace("-", "").split(".");
  return (Number(d) * 100 + Number(c.padEnd(2, "0"))) * (raw.startsWith("-") ? -1 : 1);
}
export function compareStatement(text, month, expenses) {
  if (!validMonth(month) || text.length > cap) throw Error("Choose a month and a CSV under 500 KB.");
  const lines = text.replace(/^\uFEFF/, "").trimEnd().split(/\r?\n/);
  if (lines.length > 5001) throw Error("Use up to 5,000 statement rows.");
  const headers = fields(lines.shift(), 1).map(h => h.toLowerCase());
  function find(...options) {
    const hits = headers.flatMap((h, i) => options.includes(h) ? [i] : []);
    if (hits.length > 1) throw Error(`Use one ${options[0]} column.`);
    return hits[0];
  }
  const date = find("date", "transaction date", "posting date");
  const amount = find("amount", "cad$", "amount (cad)"), debit = find("debit"), credit = find("credit");
  const currency = find("currency"), category = find("category"), status = find("status");
  if (date == null || (amount == null ? debit == null : debit != null || credit != null))
    throw Error("Use Date and Amount, or Date with Debit and optional Credit.");
  const counts = new Map();
  for (const e of expenses) {
    const key = e.day + "/" + e.amount;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const rows = [];
  let skipped = 0;
  for (const [i, line] of lines.entries()) {
    const n = i + 2;
    if (!line.trim()) continue;
    const cells = fields(line, n);
    const day = cells[date];
    if (cells.length !== headers.length || !/^20\d\d-\d\d-\d\d$/.test(day) ||
        !Number.isFinite(Date.parse(day)) || new Date(day).toISOString().slice(0, 10) !== day)
      throw Error(`Check line ${n}. Use YYYY-MM-DD dates and one entry per line.`);
    if (currency != null && cells[currency].toUpperCase() !== "CAD")
      throw Error(`Use CAD only. Check line ${n}.`);
    if (!day.startsWith(month) || cells[status]?.toLowerCase() === "pending") {
      skipped++;
      continue;
    }
    const cost = amount != null ? -cents(cells[amount], n) : cents(cells[debit] || "0", n);
    if (debit != null) {
      const paid = cents(cells[credit] || "0", n);
      if (cost < 0 || paid < 0 || (cost && paid) || (!cost && !paid && !cells[debit] && !cells[credit]))
        throw Error(`Use a positive debit or credit on line ${n}.`);
    }
    if (cost <= 0) { skipped++; continue; }
    if (rows.length === 300 || cost > 1e9) throw Error("Use up to 300 expenses of at most $10,000,000 each.");
    const key = day + "/" + cost, left = counts.get(key) || 0;
    if (left) counts.set(key, left - 1);
    const kind = kinds.findIndex(k => k.toLowerCase() === cells[category]?.toLowerCase());
    rows.push({ day, amount: cost, kind: kind < 0 ? kinds.indexOf("Other") : kind, matched: left > 0 });
  }
  return { rows, skipped };
}

// The caller swaps the in-memory state only after every selected entry passes.
export function postExpenses(state, month, rows) {
  return rows.reduce((s, { day, kind, amount }) =>
    apply(s, { type: "expense", id: crypto.randomUUID(), month, day, kind, amount }), state);
}

export function reviewStatement(root, month, plan, money, publish) {
  const file = root.querySelector("input"), output = root.querySelector("[role=status]");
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
  function show(text) {
    const { rows, skipped } = compareStatement(text, month, plan.expenses);
    const matched = rows.filter(r => r.matched).length;
    output.textContent = rows.length
      ? `${rows.length} ${rows.length === 1 ? "debit" : "debits"} · ${matched} possible ${matched === 1 ? "match" : "matches"} · ${skipped} excluded. We match by date and amount. Select the rows to add.`
      : `No debits for ${month}. Excluded ${skipped} rows.`;
    if (!rows.length) return;
    const boxes = rows.map(row => {
      const label = document.createElement("label"), box = document.createElement("input");
      box.type = "checkbox";
      box.checked = !row.matched;
      label.append(box, `${row.day} · ${kinds[row.kind]} · ${money(row.amount)}${row.matched ? " · Possible match" : ""}`);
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
      try { publish(selected()); }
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
