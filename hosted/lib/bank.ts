import { z } from "zod/v4";
import { date, money } from "./validation";
import { cents, decimal } from "./goal-plan";
import { csv, template } from "./statement";
const label = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[^\r\n\x00]+$/);
export const entry = z.strictObject({
  id: label,
  account: label,
  day: date,
  memo: label,
  amount: money.refine((x) => cents(x) !== 0n),
  pending: z.boolean(),
  category: z
    .string()
    .max(100)
    .regex(/^[^:\r\n]*$/),
  prior: label.optional(),
});
export type Entry = z.infer<typeof entry>;
export type Row = Entry & {
  uid: string;
  alias?: string;
  custom?: string;
  excluded?: boolean;
  paired?: string;
};
export const period = z.strictObject({
  account: label,
  from: date,
  to: date,
  opening: money,
  closing: money,
});
export type Period = z.infer<typeof period>;
export type Book = {
  checks?: Period[];
  rows: Row[];
  audit: { at: string; label: string }[];
};
export const blank = (): Book => ({ rows: [], audit: [] });
const key = (account: string, id: string) => JSON.stringify([account, id]);
export type Feed = { items: Entry[]; removed: string[] };
export function log(book: Book, label: string): Book {
  return {
    ...book,
    audit: [{ at: new Date().toISOString(), label }, ...book.audit].slice(
      0,
      60,
    ),
  };
}
export function pairable(x: Row, y: Row) {
  return (
    !x.pending &&
    !y.pending &&
    x.account !== y.account &&
    cents(x.amount) === -cents(y.amount) &&
    Math.abs(Date.parse(x.day) - Date.parse(y.day)) <= 3 * 86400000
  );
}
export function reconcile(book: Book, batch: Feed) {
  const byKey = new Map(book.rows.map((x) => [key(x.account, x.id), x]));
  const incoming = new Map<string, Entry>(),
    removed = new Set(batch.removed);
  const stats = {
    new: 0,
    posted: 0,
    changed: 0,
    removed: 0,
    unchanged: 0,
    unpaired: 0,
  };
  const notes: string[] = [];
  for (const item of batch.items) {
    const v = entry.parse(item);
    v.amount = decimal(cents(v.amount));
    const k = key(v.account, v.id);
    const seen = incoming.get(k);
    if (seen && JSON.stringify(seen) !== JSON.stringify(v))
      throw Error(
        "Two different rows share the same ID in one account. Review the source.",
      );
    if (seen) stats.unchanged++;
    incoming.set(k, v);
  }
  const aliases = new Set(
    book.rows.filter((r) => r.alias).map((r) => key(r.account, r.alias!)),
  );
  const consumed = new Set<string>();
  for (const [k, v] of incoming)
    if (v.prior) {
      const prior = key(v.account, v.prior);
      if (
        v.pending ||
        prior === k ||
        book.rows.some(
          (r) =>
            r.account === v.account && r.alias === v.prior && r.id !== v.id,
        ) ||
        incoming.get(prior)?.pending === false ||
        byKey.get(prior)?.pending === false
      )
        throw Error("Invalid or already settled pending reference.");
      aliases.add(prior);
    }
  for (const [k, v] of incoming) {
    const before = byKey.get(k);
    const prev = v.prior ? key(v.account, v.prior) : undefined;
    if (
      (before && !before.pending && v.pending) ||
      (v.pending && aliases.has(k))
    ) {
      stats.unchanged++;
      continue;
    }
    if (prev && consumed.has(prev))
      throw Error("Two transactions claim one pending row.");
    if (prev) consumed.add(prev);
    const pending = prev ? byKey.get(prev) : undefined;
    const original = before ?? (pending?.pending ? pending : undefined);
    if (pending?.pending && prev && prev !== k) {
      byKey.delete(prev);
      aliases.add(prev);
    }
    const uid = original?.uid ?? crypto.randomUUID();
    const item: Row = {
      ...v,
      uid,
      alias: v.prior ?? original?.alias,
      custom: original?.custom,
      excluded: original?.excluded,
      paired: original?.paired,
    };
    if (!original) stats.new++;
    else if (original.pending && !v.pending) stats.posted++;
    else if (
      ["day", "amount", "memo", "category", "pending", "id", "alias"].some(
        (field) => original[field as keyof Row] !== item[field as keyof Row],
      )
    )
      stats.changed++;
    else stats.unchanged++;
    if (
      !original ||
      original.amount !== item.amount ||
      original.pending !== item.pending ||
      original.day !== item.day
    ) {
      notes.push(
        (original?.pending && !item.pending
          ? "Settled"
          : original
            ? "Updated"
            : "Added") +
          " · " +
          v.memo +
          " · " +
          (original ? original.amount + " → " : "") +
          v.amount,
      );
    }
    byKey.set(k, item);
  }
  for (const [k, v] of byKey)
    if (removed.has(v.id) && !incoming.has(k)) {
      byKey.delete(k);
      stats.removed++;
      notes.push("Removed · " + v.memo + " · " + v.amount);
    }
  const rows = Array.from(byKey.values(), (r) => ({ ...r }));
  if (rows.length > 5000)
    throw Error("This workspace supports up to 5,000 records.");
  const ids = new Map(rows.map((x) => [x.uid, x]));
  for (const r of rows)
    if (r.paired) {
      const other = ids.get(r.paired);
      if (!other || other.paired !== r.uid || !pairable(r, other)) {
        delete r.paired;
        stats.unpaired++;
      }
    }
  rows.sort((a, b) => b.day.localeCompare(a.day) || a.uid.localeCompare(b.uid));
  const next = { ...book, rows };
  const summary =
    stats.new +
    " added · " +
    stats.posted +
    " settled · " +
    stats.changed +
    " corrected · " +
    stats.removed +
    " removed · " +
    stats.unpaired +
    " unlinked";
  const changed =
    stats.new + stats.posted + stats.changed + stats.removed + stats.unpaired >
    0;
  return {
    book: changed ? log(next, summary) : next,
    stats,
    summary,
    changed,
    notes,
  };
}
export function adjust(
  b: Book,
  id: string,
  op: "pair" | "unpair" | "category" | "exclude" | "include",
  value: string,
) {
  const rows = b.rows.map((r) => ({ ...r })),
    a = rows.find((r) => r.uid === id);
  if (!a) throw Error("Row missing. Reload before editing.");
  if (op === "exclude" || op === "include") {
    a.excluded = op === "exclude" || undefined;
    return log(
      { ...b, rows },
      (a.excluded ? "Excluded from forecast · " : "Restored to forecast · ") +
        a.memo,
    );
  }
  if (op === "category") {
    if (
      value.length > 60 ||
      /[:\r\n]/.test(value) ||
      value.trim().toLowerCase() === "transfer"
    )
      throw Error("Use the transfer controls for linked transactions.");
    a.custom = value.trim() || undefined;
    return log(
      { ...b, rows },
      a.memo + " · category " + (a.custom ?? "restored"),
    );
  }
  const y = rows.find((r) => r.uid === (op === "pair" ? value : a.paired));
  if (!y) throw Error("Choose an opposite posted entry in another account.");
  if (op === "pair") {
    if (a.paired || y.paired || !pairable(a, y))
      throw Error("This pair is ineligible or already matched.");
    a.paired = y.uid;
    y.paired = a.uid;
  } else {
    delete a.paired;
    delete y.paired;
  }
  return log(
    { ...b, rows },
    (op === "pair" ? "Paired" : "Unlinked") + " · " + a.memo + " ↔ " + y.memo,
  );
}
export const categoryFor = (r: Row) =>
  r.paired
    ? "Transfer"
    : r.custom ||
      (r.category.trim().toLowerCase() === "transfer" ? "" : r.category);
export function asSheet(b: Book) {
  const cell = (s: string) => '"' + s.replaceAll('"', '""') + '"';
  return [
    template,
    ...b.rows.map((r) =>
      [
        r.uid,
        r.day,
        r.account,
        r.memo,
        r.amount,
        categoryFor(r),
        r.pending ? "pending" : "posted",
      ]
        .map(cell)
        .join(","),
    ),
  ].join("\n");
}
export function balance(
  rows: Row[],
  account: string,
  opening: string,
  closing: string,
  from: string,
  to: string,
) {
  if (
    !date.safeParse(from).success ||
    !date.safeParse(to).success ||
    from > to ||
    !money.safeParse(opening).success ||
    !money.safeParse(closing).success
  )
    throw Error("Check dates and balances.");
  const selected = rows.filter(
    (x) => x.account === account && x.day >= from && x.day <= to,
  );
  const posted = selected.filter((x) => !x.pending);
  const expected = posted.reduce(
    (sum, x) => sum + cents(x.amount),
    cents(opening),
  );
  return {
    credits: decimal(
      posted.reduce(
        (v, r) => (cents(r.amount) > 0n ? v + cents(r.amount) : v),
        0n,
      ),
    ),
    debits: decimal(
      posted.reduce(
        (v, r) => (cents(r.amount) < 0n ? v - cents(r.amount) : v),
        0n,
      ),
    ),
    pendingTotal: decimal(
      selected.reduce((v, r) => (r.pending ? v + cents(r.amount) : v), 0n),
    ),
    count: posted.length,
    pending: selected.length - posted.length,
    expected: decimal(expected),
    difference: decimal(cents(closing) - expected),
  };
}
export function suggestions(b: Book) {
  const byValue = new Map<string, Row[]>(),
    matches: [Row, Row][] = [];
  for (const r of b.rows)
    if (!r.pending && !r.paired && !r.custom) {
      const signed = cents(r.amount);
      for (const v of byValue.get(String(-signed)) ?? []) {
        if (pairable(v, r)) matches.push([v, r]);
        if (matches.length >= 60) return matches;
      }
      const k = String(signed);
      if (!byValue.has(k)) byValue.set(k, []);
      byValue.get(k)!.push(r);
    }
  return matches;
}
function getTag(text: string, k: string) {
  return (
    new RegExp("<" + k + ">\\s*([^<\\r\\n]*)", "i").exec(text)?.[1].trim() ?? ""
  );
}
export function parseBankFile(text: string, alias: string) {
  if (text.length > 1500000) throw Error("Use a file under 1.5 MB.");
  const clear = (s: string) =>
    s
      .trim()
      .replace(/&amp;/gi, "&")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">");
  if (/^(?:OFXHEADER|<\?xml|<\?OFX|<OFX>)/i.test(text.trim())) {
    if (!alias.trim()) throw Error("Give this account a nickname first.");
    if (
      (text.match(/<BANKTRANLIST>/gi)?.length ?? 0) !== 1 ||
      getTag(text, "CURDEF") !== "CAD"
    )
      throw Error("Use one CAD account per OFX/QFX file.");
    const entries = text
      .split(/<STMTTRN>/i)
      .slice(1)
      .map((section) => {
        const item = section.split(/<\/STMTTRN>|<\/BANKTRANLIST>/i)[0];
        const day = getTag(item, "DTPOSTED").slice(0, 8);
        if (getTag(item, "CORRECTACTION"))
          throw Error("This OFX correction needs a reviewed CSV.");
        return entry.parse({
          account: alias,
          id: getTag(item, "FITID"),
          day: day.slice(0, 4) + "-" + day.slice(4, 6) + "-" + day.slice(6),
          memo: clear(getTag(item, "NAME") || getTag(item, "MEMO")),
          amount: getTag(item, "TRNAMT").replace(/^\+/, ""),
          category: "",
          pending: false,
        });
      });
    if (!entries.length || entries.length > 5000)
      throw Error("Use 1–5,000 posted CAD entries.");
    return entries;
  }
  const lines = text
    .trim()
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .filter((l) => l.trim());
  const head = csv(lines.shift() ?? "").map((s) =>
    s.toLowerCase().replace(/[^a-z0-9]/g, ""),
  );
  const idx = (...keys: string[]) => head.findIndex((k) => keys.includes(k));
  const id = idx(
    "id",
    "transactionid",
    "fitid",
    "reference",
    "referencenumber",
    "transactionnumber",
  );
  if (id < 0)
    throw Error(
      "Provide stable transaction IDs for safe imports, or use the bank’s OFX/QFX export.",
    );
  if (!lines.length || lines.length > 5000)
    throw Error("Use 1–5,000 transactions.");
  return lines.map((line, i) => {
    const cols = csv(line),
      field = (...a: string[]) => cols[idx(...a)] ?? "";
    const status = field("status").toLowerCase() || "posted";
    const cad = field("currency", "currencycode").toUpperCase();
    if (
      (cad && cad !== "CAD") ||
      !["posted", "pending"].includes(status) ||
      cols.length !== head.length
    )
      throw Error(
        "Check columns, CAD and posted/pending status at row " + (i + 2),
      );
    const amt = (s: string) =>
      s
        .replace(/[$, ]/g, "")
        .replace(/^\((.*)\)$/, "-$1")
        .replace(/^\+/, "");
    let amount = amt(field("amount", "cad", "cadamount"));
    if (!amount) {
      const d = amt(field("debit", "withdrawal", "withdrawals")),
        c = amt(field("credit", "deposit", "deposits"));
      if (Number(d || 0) && Number(c || 0))
        throw Error("Conflicting debit and credit at row " + (i + 2));
      amount = Number(d || 0) ? "-" + d.replace(/^-/, "") : c;
    }
    const val = entry.safeParse({
      id: cols[id],
      account: alias.trim() || field("account", "accountname"),
      day: field(
        "date",
        "transactiondate",
        "posteddate",
        "postingdate",
      ).replaceAll("/", "-"),
      memo: field("description", "merchant", "name", "description1"),
      amount,
      category: field("category"),
      pending: status === "pending",
      prior: field("pendingid", "pendingtransactionid") || undefined,
    });
    if (!val.success)
      throw Error(
        "Check ID, account nickname, YYYY-MM-DD date, amount and description on line " +
          (i + 2),
      );
    return val.data;
  });
}

export function checkPeriod(b: Book, p: Period) {
  period.parse(p);
  const calc = balance(b.rows, p.account, p.opening, p.closing, p.from, p.to);
  if (!calc.count || cents(calc.difference) !== 0n)
    throw Error("Balance must match before saving a statement.");
  const checks = [
    p,
    ...(b.checks ?? []).filter(
      (x) => x.account !== p.account || x.from !== p.from || x.to !== p.to,
    ),
  ];
  if (checks.length > 120) throw Error("Up to 120 statements supported.");
  return log(
    { ...b, checks },
    p.account + " · Balanced through " + p.to + " · " + calc.expected + " CAD",
  );
}

// Only use explicit statement fields. Missing balances must remain unknown.
export function statementFields(text: string, entries: Entry[]): Period | null {
  const account = entries[0]?.account;
  if (!account || entries.some((r) => r.account !== account)) return null;
  const posted = entries
    .filter((r) => !r.pending)
    .map((r) => r.day)
    .sort();
  const result = {
    account,
    from: posted.at(0) ?? "",
    to: posted.at(-1) ?? "",
    opening: "",
    closing: "",
  };
  if (!/^(?:OFXHEADER|<\?xml|<\?OFX|<OFX>)/i.test(text.trim())) return result;
  const iso = (s: string) =>
    s.slice(0, 4) + "-" + s.slice(4, 6) + "-" + s.slice(6, 8);
  const from = iso(getTag(text, "DTSTART")),
    to = iso(getTag(text, "DTEND"));
  const ledger =
    text.split(/<LEDGERBAL>/i)[1]?.split(/<\/LEDGERBAL>|<AVAILBAL>/i)[0] ?? "";
  const amount = getTag(ledger, "BALAMT").replace(/^\+/, ""),
    asOf = iso(getTag(ledger, "DTASOF"));
  if (date.safeParse(from).success) result.from = from;
  if (date.safeParse(to).success) result.to = to;
  if (
    money.safeParse(amount).success &&
    date.safeParse(asOf).success &&
    asOf === result.to
  )
    result.closing = amount;
  return result;
}
