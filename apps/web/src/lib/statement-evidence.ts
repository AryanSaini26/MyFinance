// Values in this module are sensitive comparison metadata. No rows,
// merchant names, account numbers or source filenames leave the tab.
export type Movement = {
  date: string;
  count: number;
  credits: number;
  debits: number;
  net: number;
  balance: number;
};
export type Ledger = {
  from: string;
  to: string;
  currency: string;
  opening: number;
  closing: number;
  count: number;
  credits: number;
  debits: number;
  net: number;
  computed: number;
  difference: number;
  postingVersions: Record<string, string>;
  daily: Movement[];
};
type Posting = {
  day: string;
  amount: number;
  expected: number | null;
  line: number;
  balance: number | null;
};
type Checkpoint = Posting & { expected: number; balance: number };
type Scope = {
  from: string;
  to: string;
  currency: string;
  kind: "day" | "close";
  stamp: string;
};
export type ReviewCase = {
  date: string;
  statement: Movement | null;
  ledger: Movement | null;
  amounts: number[];
  gaps: Checkpoint[];
  reason: "activity" | "split" | "checkpoint" | "close";
  evidence: string;
  snapshot: Scope;
};
async function digest(text: string) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return Array.from(new Uint8Array(bytes), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
}
export async function reviewCases(
  account: string,
  identity: string | null,
  statement: { daily: Movement[]; trace: Posting[]; difference: number | null },
  ledger: Ledger,
): Promise<ReviewCase[]> {
  const { from, to, currency, postingVersions: versions } = ledger;
  const statementDays = new Map(statement.daily.map((d) => [d.date, d]));
  const ledgerDays = new Map(ledger.daily.map((d) => [d.date, d]));
  const rows = new Map<string, Posting[]>();
  for (const row of statement.trace) {
    const group = rows.get(row.day) ?? [];
    group.push(row);
    rows.set(row.day, group);
  }
  const dates = [
    ...new Set([...statementDays.keys(), ...ledgerDays.keys()]),
  ].sort();
  const scope = [
    "review.v2",
    account.toLowerCase(),
    identity,
    currency,
    from,
    to,
  ];
  const changes = await Promise.all(
    dates.map(async (date) => {
      const file = statementDays.get(date) ?? null,
        saved = ledgerDays.get(date) ?? null;
      const postings = rows.get(date) ?? [];
      const amounts = postings.map((p) => p.amount).sort((a, b) => a - b);
      const gaps = postings.filter(
        (p): p is Checkpoint =>
          p.balance !== null && p.expected !== null && p.balance !== p.expected,
      );
      // Same canonical encoding as statement_posting_version in migration 011.
      // Keep duplicates, sign and exact integer cents. Never include row order.
      const fileVersion = file
        ? await digest(
            [
              "postings.v2",
              account.toLowerCase(),
              currency,
              date,
              amounts.join(","),
            ].join("|"),
          )
        : null;
      const version = versions[date] ?? null;
      if (Boolean(version) !== Boolean(saved))
        throw Error("Missing account evidence. Compare again.");
      let reason: ReviewCase["reason"] | null = null;
      if (
        !saved ||
        !file ||
        saved.count !== file.count ||
        saved.credits !== file.credits ||
        saved.debits !== file.debits
      )
        reason = "activity";
      else if (fileVersion !== version) reason = "split";
      else if (gaps.length) reason = "checkpoint";
      const day = { date, fileVersion, version };
      if (!reason) return { day };
      // A corrected balance can invalidate a checkpoint. Good checkpoints do
      // not affect the identity of a separate posting discrepancy.
      const evidence = await digest(
        JSON.stringify([
          ...scope,
          "day",
          date,
          fileVersion,
          version,
          gaps.map((g) => [g.amount, g.expected, g.balance]).sort(),
        ]),
      );
      const stamp = await digest(
        JSON.stringify(version ? [[date, version]] : []),
      );
      const item: ReviewCase = {
        date,
        statement: file,
        ledger: saved,
        amounts,
        gaps,
        reason,
        evidence,
        snapshot: { from, to, currency, kind: "day", stamp },
      };
      return { day, item };
    }),
  );
  const cases = changes.flatMap((x) => (x.item ? [x.item] : []));
  if (statement.difference !== 0 || ledger.difference !== 0) {
    const stamp = await digest(
      JSON.stringify(ledger.daily.map((d) => [d.date, versions[d.date]])),
    );
    const evidence = await digest(
      JSON.stringify([
        ...scope,
        "close",
        ledger.opening,
        ledger.closing,
        changes.map((c) => c.day),
      ]),
    );
    cases.push({
      date: to,
      statement: null,
      ledger: null,
      amounts: [],
      gaps: [],
      reason: "close",
      evidence,
      snapshot: { from, to, currency, kind: "close", stamp },
    });
  }
  return cases;
}
