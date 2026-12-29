// No account state, network access or floating-point currency arithmetic.
export const header = "kind,id,account,currency,date,amount,match";
export const example = {
  posted: "1120",
  proposed: "1000",
  scope: "complete",
  csv:
    header +
    "\nclaim,A,Club,CAD,2027-04-04,80,\nclaim,B,Club,CAD,2027-04-05,80,\ndebit,D1,Club,CAD,2027-04-07,80,",
};
export const workshop = {
  posted: "1230",
  proposed: "1010",
  scope: "complete",
  csv: [
    header,
    "claim,C,Events,CAD,2027-03-08,60,",
    "claim,D,Events,CAD,2027-03-09,90.50,",
    "claim,E,Events,CAD,2027-03-10,180,",
    "debit,P1,Events,CAD,2027-03-11,60,",
    "debit,P2,Events,CAD,2027-03-12,180,",
  ].join("\n"),
};
export const maxBytes = 32768;
const compare = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const sum = (rows) => rows.reduce((total, row) => total + row.cents, 0);
function check(condition, message) {
  if (!condition) throw new Error(message);
}
function amount(value, label, balance = false) {
  check(
    typeof value === "string" && /^-?\d{1,9}(?:\.\d{1,2})?$/.test(value),
    label +
      " needs a CAD amount with up to nine digits and two decimal places. Leave out commas and currency symbols.",
  );
  const [whole, fraction = ""] = value.replace("-", "").split(".");
  const cents = (Number(whole) * 100 + Number(fraction.padEnd(2, "0"))) * (value.startsWith("-") ? -1 : 1);
  check(balance || cents > 0, label + " must be positive.");
  return cents;
}
const alias = (value) => /^[A-Za-z0-9][A-Za-z0-9_-]{0,19}$/.test(value);
const reference = (value) => !value || ["ANY", "NONE"].includes(value) || alias(value);
const dateOK = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(value + "T00:00:00Z");
  return !isNaN(d) && d.toISOString().slice(0, 10) === value;
};

// Strict, unquoted exchange format. Reject extra fields and mixed books instead
// of silently dropping obligations. IDs are scoped to the single book and kind.
export function parseRows(csv) {
  check(typeof csv === "string" && csv.length <= maxBytes, "Use a CSV under 32 KB.");
  const lines = csv.replace(/^\uFEFF/, "").split(/\r?\n/);
  check(lines.shift()?.trim().toLowerCase() === header, "Use the seven columns shown below, in that order.");
  const unique = new Map();
  let repeated = 0,
    account;
  lines.forEach((line, i) => {
    if (!line.trim()) return;
    const prefix = "Row " + (i + 2) + ". ";
    const fields = line.split(",").map((s) => s.trim());
    check(fields.length === 7, prefix + "Use seven fields. End the row with a comma for a blank match.");
    const [kind, id, book, currency, date, value, match] = fields;
    check(
      ["claim", "debit"].includes(kind),
      prefix + "Choose claim or debit. Split and grouped payments need manual review.",
    );
    check(
      alias(id) && !["ANY", "NONE"].includes(id.toUpperCase()) && alias(book),
      prefix +
        "Use short codes for ID and account. Start with a letter or digit, up to 20 letters, digits, hyphens or underscores. ANY and NONE are reserved IDs.",
    );
    check(
      currency === "CAD" && (!account || account === book),
      prefix + "Review just one CAD account. Do not mix currencies or accounts.",
    );
    account = book;
    check(dateOK(date), prefix + "Use a valid date like 2027-04-01.");
    check(
      reference(match) && (!match || kind === "debit"),
      prefix + "Only a debit can name a claim, ANY or NONE.",
    );
    const row = { kind, id, account, currency, date, cents: amount(value, prefix + "Amount"), match };
    const key = kind + ":" + id;
    if (unique.has(key)) {
      check(
        JSON.stringify(unique.get(key)) === JSON.stringify(row),
        prefix + "That ID already has different details. Resolve the conflict first.",
      );
      repeated++;
    } else unique.set(key, row);
    check(unique.size <= 80, "Use at most 80 distinct rows per review.");
  });
  const byKind = (kind) =>
    Array.from(unique.values())
      .filter((r) => r.kind === kind)
      .sort(compare);
  const claims = byKind("claim"),
    debits = byKind("debit");
  check(claims.length > 0, "Add at least one claim, including any that might already have been paid.");
  return { claims, debits, account, repeated };
}

export function serializeRows(rows) {
  return [
    header,
    ...rows.map((r) =>
      [
        r.kind,
        r.id,
        r.account,
        r.currency,
        r.date,
        Math.floor(r.cents / 100) + "." + String(r.cents % 100).padStart(2, "0"),
        r.match,
      ].join(","),
    ),
  ].join("\n");
}

// Every connected component has just one positive edge weight, the common
// amount in cents. First cover all required debits, then augment the matching
// for optional ones. Each augmenting path adds exactly one common amount and
// never unmatches a required debit. Singleton edges pin exact references.
function assign(claims, debits, edges, override, maximum) {
  const owner = new Map();
  function augment(debit, seen) {
    for (const claim of edges.get(debit.id)) {
      if (seen.has(claim)) continue;
      seen.add(claim);
      const old = owner.get(claim);
      if (!old || augment(old, seen)) {
        owner.set(claim, debit);
        return true;
      }
    }
    return false;
  }
  const mode = (d) => (d.id === override?.id ? override.mode : d.match);
  for (const d of debits) {
    if (mode(d) && mode(d) !== "NONE" && !augment(d, new Set())) return null;
  }
  if (maximum) {
    for (const d of debits) if (!mode(d)) augment(d, new Set());
  }
  const paid = new Map([...owner].map(([c, d]) => [d.id, c.id]));
  const unpaid = claims.filter((c) => !owner.has(c));
  return { paid, unpaid, reserve: sum(unpaid) };
}

export function reviewClose(input) {
  const posted = amount(input.posted, "Posted balance", true);
  const proposed = amount(input.proposed, "New commitment");
  const book = parseRows(input.csv);
  check(["complete", "incomplete", "grouped"].includes(input.scope), "Choose the scope of this review.");
  if (input.scope !== "complete")
    return {
      ...book,
      posted,
      proposed,
      status: "unknown",
      reason:
        input.scope === "incomplete"
          ? "Confirm the posted balance, all obligations and any spending restrictions before comparing amounts."
          : "A split or bundled payment can settle a different amount. Reconcile those records manually before using this check.",
    };
  const { claims, debits } = book;
  const edges = new Map();
  for (const d of debits) {
    const options = claims.filter(
      (c) => c.account === d.account && c.currency === d.currency && c.cents === d.cents && c.date <= d.date,
    );
    const locked = d.match && d.match !== "ANY" && d.match !== "NONE";
    if (locked)
      check(
        options.some((c) => c.id === d.match),
        "Debit " + d.id + " conflicts with its reference. Check claim ID, amount and date.",
      );
    edges.set(d.id, locked ? options.filter((c) => c.id === d.match) : options);
  }
  function range(override) {
    const lower = assign(claims, debits, edges, override, false);
    if (!lower) return null;
    const upper = assign(claims, debits, edges, override, true);
    const low = posted - lower.reserve,
      high = posted - upper.reserve;
    const status = proposed <= low ? "fits" : proposed > high ? "short" : "depends";
    return { lower, upper, low, high, status };
  }
  const result = range();
  check(
    result,
    "Conflicting payments. Two debits cannot settle the same claim. Recheck the references or mark the evidence incomplete.",
  );
  let question = null;
  // One question per open payment. Compare both conditional intervals first,
  // then prefer an answer that would actually settle the commitment decision.
  for (const d of debits) {
    if (d.match || !edges.get(d.id).length) continue;
    const yes = range({ id: d.id, mode: "ANY" });
    if (!yes) continue;
    const no = range({ id: d.id, mode: "NONE" });
    const rank =
      result.status === "depends" ? Number(yes.status !== "depends") + Number(no.status !== "depends") : 0;
    const reduction = 2 * (result.high - result.low) - (yes.high - yes.low) - (no.high - no.low);
    if (!question || rank > question.rank || (rank === question.rank && reduction > question.reduction))
      question = { debit: d, yes, no, rank, reduction };
  }
  const pending = debits.find((d) => d.match === "ANY");
  if (!question && pending) question = { debit: pending };
  // Local eligibility alone can suggest a claim already needed by another
  // confirmed payment. Pin each proposed identity and prove feasibility.
  if (question) {
    question.options = edges.get(question.debit.id).filter((c) => {
      const pinned = new Map(edges);
      pinned.set(question.debit.id, [c]);
      return !!assign(claims, debits, pinned, { id: question.debit.id, mode: "ANY" }, false);
    });
  }
  return { ...book, ...result, posted, proposed, question, edges };
}

export function encodeClose(input) {
  const { posted, proposed, scope } = input;
  const { claims, debits } = reviewClose(input);
  const csv = serializeRows([...claims, ...debits]);
  const text = JSON.stringify({ schema: "myfinance.club.v1", posted, proposed, scope, csv }, null, 2);
  check(
    new TextEncoder().encode(text).length <= maxBytes,
    "Shorten the CSV before saving. The handoff must fit in 32 KB.",
  );
  return text;
}

export function decodeClose(text) {
  check(
    typeof text === "string" && new TextEncoder().encode(text).length <= maxBytes,
    "Use a handoff up to 32 KB.",
  );
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    throw Error("Open a MyFinance club JSON handoff.");
  }
  check(
    value?.schema === "myfinance.club.v1" &&
      Object.keys(value).sort().join(",") === "csv,posted,proposed,schema,scope",
    "This is not a MyFinance club handoff. Open a saved review without extra fields.",
  );
  const { posted, proposed, scope, csv } = value;
  reviewClose(value);
  return { posted, proposed, scope, csv };
}

export function exposure({ ordered, executed, cancelled }) {
  for (const value of [ordered, executed, ...(cancelled === "" ? [] : [cancelled])])
    check(typeof value === "string" && /^\d{1,7}$/.test(value), "Use whole shares from 0 to 9,999,999.");
  const size = Number(ordered),
    booked = Number(executed),
    final = cancelled !== "";
  check(size > 0 && booked <= size, "Use a positive order size and no more executions than ordered shares.");
  const high = size - Number(cancelled);
  check(high >= booked, "The cancelled and executed shares exceed the order. Check the final update.");
  return { size, booked, final, low: final ? high : booked, high, missing: final ? high - booked : 0 };
}
