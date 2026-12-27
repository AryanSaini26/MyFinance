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
    if (row.amount > 0) credits = add(credits, row.amount);
    else debits = add(debits, -row.amount);
    const bucket = daily.get(row.day) ?? { date: row.day, count: 0, net: 0 };
    bucket.net = add(bucket.net, row.amount);
    bucket.count++;
    daily.set(row.day, bucket);
  }
  const net = add(credits, -debits);
  const computed = opening == null ? null : add(opening, net);
  const difference = computed == null || closing == null ? null : add(computed, -closing);
  const days = [...daily.values()].sort((a,b) => a.date.localeCompare(b.date));
  let running = opening;
  for (const day of days) {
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
