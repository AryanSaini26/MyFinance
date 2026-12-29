// Normalized, fully journalled lots. Pair the transfer itself, never guess
// from currency amounts. A reference is authoritative only if used once
// on each side and the two sides agree on asset, units and date order.
export const header =
  "entry,statement,date,event,lot,asset,units,currency,net,reference";
export const example = [
  header,
  "B1,May,2026-05-28,buy,L1,FUND,100,CAD,1375.00,",
  "O1,May,2026-05-29,out,L1,FUND,100,CAD,0,J1",
  "I1,Jun,2026-06-01,in,L2,FUND,100,USD,0,J1",
  "S1,Jun,2026-06-02,sell,L2,FUND,100,USD,1002.70,",
].join("\n");
export const collision =
  example.replaceAll(",J1", ",") +
  "\n" +
  "B2,May,2026-05-28,buy,L3,FUND,100,CAD,1394.00,\n" +
  "O2,May,2026-05-29,out,L3,FUND,100,CAD,0,\n" +
  "I2,Jun,2026-06-01,in,L4,FUND,100,USD,0,\n" +
  "S2,Jun,2026-06-02,sell,L4,FUND,100,USD,991.35,";
export const maxBytes = 512000;
const alias = /^[A-Za-z0-9][A-Za-z0-9._-]{0,27}$/;
const fail = (msg) => {
  throw Error(msg);
};
const ordered = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

export function parseTransfers(statements) {
  if (!Array.isArray(statements) || !statements.length || statements.length > 2)
    fail("Choose one or two CSV files.");
  const rows = new Map();
  let duplicates = 0;
  for (const [i, raw] of statements.entries()) {
    if (
      typeof raw !== "string" ||
      raw.length > maxBytes ||
      new TextEncoder().encode(raw).length > maxBytes
    )
      fail("Each statement must be at most 512 KB.");
    const [head, ...lines] = raw
      .replace(/^\uFEFF/, "")
      .trim()
      .split(/\r?\n/);
    if (head !== header || !lines.length)
      fail(
        "File " +
          (i + 1) +
          " needs the template header and at least one entry.",
      );
    for (const [line, text] of lines.entries()) {
      const where = "File " + (i + 1) + ", line " + (line + 2) + ". ";
      const [
        id,
        statement,
        date,
        event,
        lot,
        asset,
        units,
        currency,
        net,
        ref,
        ...others
      ] = text.split(",").map((v) => v.trim());
      if (
        others.length ||
        ref === undefined ||
        ![id, statement, lot, asset].every((s) => alias.test(s)) ||
        (ref && !alias.test(ref))
      )
        fail(
          where +
            "Use ten fields and short aliases with letters, digits, dots, dashes or underscores.",
        );
      if (
        !/^20\d\d-\d\d-\d\d$/.test(date) ||
        !Number.isFinite(Date.parse(date)) ||
        new Date(date).toISOString().slice(0, 10) !== date
      )
        fail(where + "Use a valid date in YYYY-MM-DD form from 2000 to 2099.");
      const trade = event === "buy" || event === "sell";
      if (
        !["buy", "out", "in", "sell"].includes(event) ||
        currency !== (event === "buy" || event === "out" ? "CAD" : "USD") ||
        (trade && ref)
      )
        fail(
          where +
            "Use CAD for buy and out, USD for in and sell. References go only on out and in.",
        );
      if (!/^[1-9]\d{0,7}$/.test(units) || !/^\d{1,9}(\.\d{1,2})?$/.test(net))
        fail(
          where +
            "Enter whole units and a nonnegative net amount with up to two decimal places.",
        );
      const [whole, part = ""] = net.split(".");
      const cents = Number(whole) * 100 + Number(part.padEnd(2, "0"));
      if (trade !== cents > 0)
        fail(
          where +
            "Use a positive net amount for each trade and zero on both movement rows.",
        );
      const entry = {
        id,
        statement,
        date,
        event,
        lot,
        asset,
        units: Number(units),
        currency,
        cents,
        ref,
      };
      if (rows.has(id)) {
        if (JSON.stringify(rows.get(id)) !== JSON.stringify(entry))
          fail(
            where +
              "An entry ID has conflicting values. Check both statements.",
          );
        duplicates++;
      } else rows.set(id, entry);
      if (rows.size > 4000)
        fail("Split the review into batches of up to 4,000 distinct entries.");
    }
  }
  return {
    entries: [...rows.values()].sort(
      (a, b) => ordered(a.date, b.date) || ordered(a.id, b.id),
    ),
    duplicates,
  };
}

// An asset/size index keeps unrelated transfers separate. Index-only matches
// always need confirmation, even if only one candidate remains.
export function reviewTransfers(statements, decisions = new Map()) {
  const { entries, duplicates } = parseTransfers(statements);
  const lots = new Map(),
    seen = new Map(),
    receipts = new Map(),
    byRef = new Map();
  for (const row of entries) {
    if (!lots.has(row.lot)) lots.set(row.lot, {});
    const group = lots.get(row.lot);
    if (group[row.event])
      fail(
        "Use distinct lot aliases for separate transactions. Each lot needs exactly two rows.",
      );
    group[row.event] = row;
    if (row.ref) {
      const key = row.event + ":" + row.ref;
      if (seen.has(key))
        fail(
          "A transfer reference occurs twice on the same side. Check the reference or leave it blank for manual review.",
        );
      seen.set(key, row);
    }
  }
  const outgoing = [],
    incoming = [];
  for (const group of lots.values()) {
    const { buy, out, in: arrival, sell } = group;
    const [first, last] = buy || out ? [buy, out] : [arrival, sell];
    if (
      Object.keys(group).length !== 2 ||
      !first ||
      !last ||
      first.asset !== last.asset ||
      first.units !== last.units ||
      first.date > last.date
    )
      fail(
        "Each CAD lot needs a buy followed by an equal withdrawal. Each USD lot needs a deposit followed by an equal sale. Use a separate lot alias per side.",
      );
    if (out) outgoing.push(group);
    else {
      incoming.push(group);
      if (arrival.ref) byRef.set(arrival.ref, group);
      const key = arrival.asset + ":" + arrival.units;
      if (!receipts.has(key)) receipts.set(key, []);
      receipts.get(key).push(group);
    }
  }
  const used = new Set(),
    pairs = [],
    waiting = [];
  function connect(src, dst, reason) {
    if (used.has(dst.in.id)) fail("A deposit can only be assigned once.");
    if (
      src.out.date > dst.in.date ||
      src.out.asset !== dst.in.asset ||
      src.out.units !== dst.in.units
    )
      fail(
        "The referenced movement has conflicting dates, assets or units. Check the statements.",
      );
    used.add(dst.in.id);
    pairs.push({ ...src, ...dst, reason });
  }
  for (const src of outgoing) {
    const target = byRef.get(src.out.ref);
    if (target) connect(src, target, "Reference " + src.out.ref);
    else waiting.push(src);
  }
  const possible = (src) =>
    (receipts.get(src.out.asset + ":" + src.out.units) || []).filter(
      (dst) =>
        !used.has(dst.in.id) &&
        src.out.date <= dst.in.date &&
        (!src.out.ref || !dst.in.ref || src.out.ref === dst.in.ref),
    );
  const pending = [];
  let applied = 0;
  for (const src of waiting) {
    if (!decisions.has(src.out.id)) {
      pending.push(src);
      continue;
    }
    const target = possible(src).find(
      (d) => d.in.id === decisions.get(src.out.id),
    );
    if (!target)
      fail(
        "This deposit is unavailable or conflicts with the movement. Review the match again.",
      );
    connect(src, target, "Confirmed by you");
    applied++;
  }
  if (applied !== decisions.size)
    fail("Review the matches again for this set of entries.");
  const remaining = incoming.filter((g) => !used.has(g.in.id));
  const ready = !pending.length && !remaining.length && pairs.length > 0;
  pairs.sort(
    (a, b) => ordered(a.out.date, b.out.date) || ordered(a.out.id, b.out.id),
  );
  return {
    entries,
    duplicates,
    pairs,
    pending,
    remaining,
    ready,
    possible,
    totals: ready
      ? pairs.reduce(
          (s, p) => ({ cad: s.cad + p.buy.cents, usd: s.usd + p.sell.cents }),
          { cad: 0, usd: 0 },
        )
      : null,
  };
}

// Format is USD per CAD, up to six decimals. Round only once, half up.
export function quoteDelta(review, rate) {
  if (!review.ready) fail("Resolve every movement before comparing.");
  if (!/^(?:0|[1-9]\d?)(?:\.\d{1,6})?$/.test(rate) || Number(rate) === 0)
    fail("Enter a positive USD rate under 100 with up to six decimal places.");
  const [d, f = ""] = rate.split(".");
  const micros = BigInt(d + f.padEnd(6, "0"));
  const alternate = (BigInt(review.totals.cad) * micros + 500000n) / 1000000n;
  if (alternate > BigInt(Number.MAX_SAFE_INTEGER))
    fail("Split the statement to compare this amount.");
  return {
    alternate: Number(alternate),
    delta: review.totals.usd - Number(alternate),
  };
}

// Synthetic cases preserve the equality and order of keys, never the original
// keys, dates, prices or sizes. Give the owner the full result to inspect.
export function syntheticFixture(review) {
  const labels = new Map();
  const mask = (prefix, value) => {
    if (!labels.has(prefix)) labels.set(prefix, new Map());
    const map = labels.get(prefix);
    if (!map.has(value)) map.set(value, map.size + 1);
    return prefix + map.get(value);
  };
  const dates = new Map();
  // Keep the first statement boundary visible even for two consecutive dates.
  const start = review.entries[0].date.slice(0, 7);
  const firstDays = new Set(
    review.entries.filter((r) => r.date.startsWith(start)).map((r) => r.date),
  ).size;
  return (
    [
      header,
      ...review.entries.map((r, index) => {
        if (!dates.has(r.date))
          dates.set(
            r.date,
            new Date(Date.UTC(2030, 5, 1 - firstDays + dates.size))
              .toISOString()
              .slice(0, 10),
          );
        return [
          mask("R", r.id),
          mask("M", r.statement),
          dates.get(r.date),
          r.event,
          mask("L", r.lot),
          mask("Asset", r.asset),
          Number(mask("", r.units)) * 10,
          r.currency,
          r.event === "buy"
            ? 140 + index
            : r.event === "sell"
              ? 100 + index
              : 0,
          r.ref ? mask("J", r.ref) : "",
        ].join(",");
      }),
    ].join("\n") + "\n"
  );
}
