import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import pg from "pg";
import { parseBank } from "../verification/practice/public/myfinance/bank-file.mjs";
import { reconcile } from "../verification/practice/public/myfinance/reconciliation.mjs";

const endpoint = "http://127.0.0.1:18080/reconcile";
const day = (offset) =>
  new Date(Date.UTC(2024, 0, 1 + offset)).toISOString().slice(0, 10);
const windows = [
  [0, 365],
  [59, 59],
  [31, 31],
  [366, 366], // Leap year, leap day, pending only, empty.
  [0, 0],
  [365, 365],
  [58, 60],
  [31, 59],
];
for (let i = 0; i < 56; i++) {
  const start = (i * 37 + 11) % 366;
  windows.push([start, Math.min(365, start + ((i * 43) % 93))]);
}

function fixture(currency) {
  const split = currency === "USD";
  const csv = [
    split
      ? "Date,Debit,Credit,Currency,Status,Category"
      : "Date,Amount,Currency,Status,Category",
  ];
  const rows = Array.from({ length: 5000 }, (_, i) => {
    const offset = Math.floor((i * 366) / 5000);
    const date = day(split ? 365 - offset : offset);
    const cents = ((i * 7919 + (split ? 37 : 71)) % 240001) + 1;
    const amount = i % 5 < 2 ? cents : -cents;
    const decimal =
      Math.floor(cents / 100) + "." + String(cents % 100).padStart(2, "0");
    const value = split
      ? amount > 0
        ? "," + decimal
        : decimal + ","
      : (amount > 0 ? "" : "-") + decimal;
    const pending = i % 17 === 0 || date === "2024-02-01";
    const category = i % 23 === 0 ? "transfer" : "other";
    csv.push(
      [date, value, currency, pending ? "Pending" : "Posted", category].join(
        ",",
      ),
    );
    return { date, amount, pending, category };
  });
  const { entries } = parseBank(csv.join("\r\n"));
  assert.equal(entries.length, rows.length);
  return { rows, entries };
}

async function compare(db, user, currency) {
  const { rows, entries } = fixture(currency);
  const {
    rows: [{ id: account }],
  } = await db.query(
    "INSERT INTO accounts(user_id,name,type,currency) VALUES($1,'Synthetic','depository',$2) RETURNING id",
    [user, currency],
  );
  // Seed PostgreSQL from the source integers, independently of the CSV parser.
  await db.query(
    `INSERT INTO transactions(user_id,account_id,source,description,date,amount,currency,pending,predicted_category_id)
     SELECT $1,$2,'csv','Synthetic',day,cents::numeric/100,$3,pending,category
     FROM unnest($4::date[],$5::bigint[],$6::boolean[],$7::text[]) AS t(day,cents,pending,category)`,
    [
      user,
      account,
      currency,
      rows.map((r) => r.date),
      rows.map((r) => r.amount),
      rows.map((r) => r.pending),
      rows.map((r) => r.category),
    ],
  );
  // A removed bank entry must not affect the statement or any daily total.
  await db.query(
    `INSERT INTO transactions(user_id,account_id,source,description,date,amount,currency,removed_at)
     VALUES ($1,$2,'csv','Removed','2024-02-29',-123.45,$3,now())`,
    [user, account, currency],
  );

  let days = 0;
  for (const [i, [first, last]] of windows.entries()) {
    const from = day(first),
      to = day(last),
      label = currency + " " + from + " to " + to;
    const opening = (i % 2 ? -1 : 1) * (i * 10001 + 357);
    const difference = [0, 1, -1, 0][i % 4];
    const net = rows.reduce(
      (sum, r) =>
        sum + (!r.pending && r.date >= from && r.date <= to ? r.amount : 0),
      0,
    );
    const closing = opening + net - difference;
    const expected = reconcile(
      entries.filter((r) => r.day >= from && r.day <= to),
      currency,
      opening,
      closing,
    );
    assert.equal(expected.difference, difference, label);
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + process.env.SYNC_SERVICE_SECRET,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        user_id: user,
        compare_postings: true,
        account_id: account,
        currency,
        from,
        to,
        opening,
        closing,
      }),
      signal: AbortSignal.timeout(10000),
    });
    assert.equal(res.status, 200, label);
    const actual = await res.json();
    assert.equal(actual.from, from, label);
    assert.equal(actual.to, to, label);
    for (const key of [
      "currency",
      "opening",
      "closing",
      "count",
      "credits",
      "debits",
      "net",
      "computed",
      "difference",
      "daily",
    ])
      assert.deepEqual(actual[key], expected[key], label + " " + key);
    const byDate = new Map();
    for (const row of expected.trace) {
      const amounts = byDate.get(row.day) ?? [];
      amounts.push(row.amount);
      byDate.set(row.day, amounts);
    }
    const versions = Object.fromEntries(
      [...byDate].map(([date, amounts]) => [
        date,
        createHash("sha256")
          .update(
            [
              "postings.v2",
              account,
              currency,
              date,
              amounts.sort((a, b) => a - b).join(","),
            ].join("|"),
          )
          .digest("hex"),
      ]),
    );
    assert.deepEqual(
      actual.postingVersions ?? {},
      versions,
      label + " posting versions",
    );
    // Closing equality is narrower than verifying a file's running balances.
    assert.equal(actual.matched, difference === 0, label);
    days += actual.daily.length;
  }
  return days;
}

async function check() {
  const url = URL.parse(process.env.TEST_DATABASE_URL ?? "");
  if (
    !url ||
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    !["localhost", "127.0.0.1"].includes(url.hostname) ||
    !/^\/[a-z0-9_]+_test$/i.test(url.pathname) ||
    (url.search && url.search !== "?sslmode=disable")
  )
    throw Error(
      "Set TEST_DATABASE_URL to a disposable local PostgreSQL database named *_test.",
    );
  assert.ok(process.env.SYNC_SERVICE_SECRET, "Missing test worker secret");
  const db = new pg.Client({ connectionString: url.href });
  const email = "reconcile-" + randomUUID() + "@example.test";
  let user, days;
  try {
    await db.connect();
    const {
      rows: [{ name }],
    } = await db.query("SELECT current_database() AS name");
    assert.equal(name, url.pathname.slice(1));
    const result = await db.query(
      "INSERT INTO users(email,password_hash) VALUES($1,'disabled') RETURNING id",
      [email],
    );
    user = result.rows[0].id;
    days = (await compare(db, user, "CAD")) + (await compare(db, user, "USD"));
  } finally {
    try {
      if (user) {
        const result = await db.query(
          "DELETE FROM users WHERE id=$1 AND email=$2",
          [user, email],
        );
        assert.equal(result.rowCount, 1, "Synthetic account cleanup failed");
      }
    } finally {
      await db.end();
    }
  }
  console.log(
    `Browser and Go/PostgreSQL reconciliation matched for 10,000 synthetic CAD/USD CSV rows, ${windows.length * 2} periods and ${days} daily balances.`,
  );
}

await check();
