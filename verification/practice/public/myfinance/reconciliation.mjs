// Native, signed integer cents. The accounting scope is the file, before
// currency conversion, month selection, or a choice to exclude a budget item.
export function readBalance(text) {
  if (!text.trim()) return null;
  const m = /^(-?)(\d{1,10})(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!m) throw Error("Use up to 10 digits and two decimal places, without currency symbols.");
  const value = Number(m[2]) * 100 + Number((m[3] || "").padEnd(2, "0"));
  return value && m[1] ? -value : value;
}

function checkCents(value) {
  if (!Number.isSafeInteger(value)) throw Error("The statement total exceeds the supported range.");
  return value;
}

function add(a, b) {
  return checkCents(a + b);
}

export function reconcile(entries, unit, opening, closing) {
  if (opening != null) checkCents(opening);
  if (closing != null) checkCents(closing);
  const lines = entries.filter(r => r.unit === unit);
  const posted = lines.filter(r => !r.pending);
  const daily = new Map();
  let credits = 0, debits = 0, up = false, down = false;
  for (const [i, row] of posted.entries()) {
    checkCents(row.amount);
    if (row.balance != null) checkCents(row.balance);
    if (i && row.day > posted[i-1].day) up = true;
    if (i && row.day < posted[i-1].day) down = true;
    const bucket = daily.get(row.day) ?? { date: row.day, count: 0, credits: 0, debits: 0 };
    if (row.amount > 0) {
      credits = add(credits, row.amount);
      bucket.credits = add(bucket.credits, row.amount);
    } else {
      debits = add(debits, -row.amount);
      bucket.debits = add(bucket.debits, -row.amount);
    }
    bucket.count++;
    daily.set(row.day, bucket);
  }
  const net = add(credits, -debits);
  const computed = opening == null ? null : add(opening, net);
  const difference = computed == null || closing == null ? null : add(computed, -closing);
  const days = [...daily.values()].sort((a,b) => a.date.localeCompare(b.date));
  let running = opening;
  for (const day of days) {
    day.net = add(day.credits, -day.debits);
    if (running != null) running = add(running, day.net);
    day.balance = running;
  }

  // Only reverse the whole sequence. Sorting would invent an order for
  // transactions on the same day and hide real errors in a bank export.
  const ordered = posted.length < 2 || up !== down;
  if (ordered && down) posted.reverse();
  let anchor = opening, checked = 0, firstGap = null;
  const trace = posted.map(({line, day, amount, balance}) => {
    const expected = ordered && anchor != null ? add(anchor, amount) : null;
    if (balance != null && expected != null) {
      checked++;
      if (balance !== expected && !firstGap)
        firstGap = {line, day, expected, balance, delta: add(expected, -balance)};
    }
    // Each supplied running balance is an independent checkpoint. Re-anchor
    // after drift so one missing row doesn't flag every later transaction.
    anchor = balance ?? expected;
    return { line, day, amount, expected, balance };
  });
  const count = posted.length;
  const state = firstGap || difference ? "difference" :
    !count || difference == null ? "unverified" : checked === count ? "balanced" : "totals";
  return {
    currency: unit, opening, closing, count, credits, debits, net, computed, difference,
    pending: lines.length - count, ordered, checked, firstGap, state, daily: days, trace
  };
}

const measures = ["count", "credits", "debits", "net"];

function indexDays(days) {
  const index = new Map();
  for (const day of days) {
    const date = day.date;
    if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date ||
        index.has(date))
      throw Error("Expected one entry per calendar date.");
    // Older reports without gross amounts cannot establish daily agreement.
    if (measures.some(k => !Number.isSafeInteger(day[k])) ||
        day.count < 0 || day.credits < 0 || day.debits < 0)
      throw Error("Expected daily counts, credits, debits and net in exact integers.");
    index.set(date, day);
  }
  return index;
}

// Compare posted activity within one currency. A missing posting can shift
// every later balance, so only report dates whose actual movements differ.
export function compareDays(statementDaily, ledgerDaily) {
  const file = indexDays(statementDaily), book = indexDays(ledgerDaily);
  const dates = new Set([...file.keys(), ...book.keys()]);
  const differences = [];
  for (const date of [...dates].sort()) {
    const statement = file.get(date) ?? null, ledger = book.get(date) ?? null;
    if (!statement || !ledger || measures.some(k => statement[k] !== ledger[k]))
      differences.push({ date, statement, ledger });
  }
  return differences;
}
// Both CSVs are available locally, so compare multiplicity as well as totals.
// The first residual on each side is an example, never an inferred match.
export function comparePostings(statement, ledger) {
  function byDay(rows) {
    const days = new Map();
    for (const { day, amount } of rows) {
      const counts = days.get(day) ?? new Map();
      counts.set(amount, (counts.get(amount) ?? 0) + 1);
      days.set(day, counts);
    }
    return days;
  }
  function residual(left, right) {
    let count = 0;
    const amounts = [];
    for (const [amount, n] of left ?? []) {
      const extra = n - (right?.get(amount) ?? 0);
      if (extra > 0) {
        count += extra;
        amounts.push([amount, extra]);
      }
    }
    return { count, first: amounts[0]?.[0] ?? null, amounts };
  }
  // reconcile() already selected posted rows in one currency for each trace.
  if (statement.currency !== ledger.currency) throw Error("Select the same currency.");
  const a = byDay(statement.trace), b = byDay(ledger.trace);
  const file = indexDays(statement.daily), book = indexDays(ledger.daily);
  const result = [];
  for (const date of [...new Set([...a.keys(), ...b.keys()])].sort()) {
    const left = residual(a.get(date), b.get(date));
    const right = residual(b.get(date), a.get(date));
    if (left.count || right.count) result.push({
      date, statement: file.get(date) ?? null, ledger: book.get(date) ?? null,
      left: {count:left.count, first:left.first}, right: {count:right.count, first:right.first},
      dayKey: statement.currency + "/" + date,
      amounts: [left.amounts, right.amounts],
      // Include even matching postings. A change to both files can leave
      // exactly the same residual, while the evidence behind it is new.
      evidence: JSON.stringify(["postings.v1", statement.currency, date,
        ...[a, b].map(days => [...(days.get(date) ?? [])].sort(([x], [y]) => x - y))])
    });
  }
  return result;
}
