"use client";
import { rates } from "./cloud";
import { solveWealth, wealthInput } from "@/lib/wealth-plan";
import { cents, decimal } from "@/lib/goal-plan";
import { useState, useMemo } from "react";
import { api } from "@/lib/client-api";
import type { WealthInput, WealthResult } from "@/lib/wealth-plan";
import type { GoalInput } from "@/lib/goal-plan";
import { timeline, payoffMonths, type Timeline } from "@/lib/timeline";
import { minimumSalary } from "@/lib/planning";
import {
  Grid,
  Field,
  Metrics,
  fmt,
  pct,
  Plot,
  attempt,
  download,
} from "./instruments";
const art = [
  "M4 20V11h4v9M10 20V5h4v15M16 20V9h4v11",
  "M3 18L10 11l4 3 7-10M15 4h6v6",
  "M3 6h18v15H3zM7 3v6M17 3v6M3 11h18M7 15h3M14 15h3",
  "M3 7h18v13H3zM8 7V3h8v4M3 11l9 3 9-3",
  "M2 12h4l3-8 5 16 3-8h5",
  "M10 3a9 9 0 1 0 11 11H10zM14 2v8h8a9 9 0 0 0-8-8",
  "M3 19h18M5 15l4-7 5 5 6-9M16 4h4v4",
  "M3 5h18M3 12h18M3 19h18M8 3v4M16 10v4M10 17v4",
  "M3 9l9-6 9 6H3M6 12v6M12 12v6M18 12v6M3 21h18",
  "M3 5v6h6M3 11a9 9 0 1 1 3 8M12 7v6l4 2",
  "M6 3v5M6 16v5M3 8h6v8H3zM17 3v3M17 14v7M14 6h6v8h-6z",
  "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  "M3 6h18v14H3zM3 10h18M16 16h2",
  "M3 4h18v5H3zM3 15h18v5H3zM7 6h1M7 17h1",
  "M4 19V9h3v10zM10 19V4h3v15zM16 19V12h3v7z",
  "M5 3v4m0 7v6M2 7h6v7H2zM16 2v7m0 8v5M13 9h6v8h-6z",
];
export function SymbolIcon({ i }: { i: number }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      width="17"
      height="17"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={art[i] ?? "M2 9L12 3L22 9ZM5 12V18M12 12V18M19 12V18M2 21H22"} />
    </svg>
  );
}
export function Dashboard({
  source,
  adjustIncome,
  p,
  r,
  go,
  goals,
  calendar,
}: {
  p: WealthInput;
  r: WealthResult;
  go: (n: number) => void;
  source: string;
  adjustIncome: (value: string) => void;
  goals: GoalInput[];
  calendar: Timeline;
}) {
  const cash = attempt(() => timeline(calendar)),
    income = Number(p.takeHome),
    surplus = income - Number(p.expenses),
    gap = Number(r.gap);
  const gross = p.currency === "CAD" ? minimumSalary(Number(r.annual)) : null;
  const [more, preview] = useState(0);
  const scenario = useMemo(() => {
    if (!more) return r;
    const input = {
      ...p,
      takeHome: decimal(cents(p.takeHome) + BigInt(more) * 100n),
    };
    return wealthInput.safeParse(input).success
      ? solveWealth(input, goals)
      : null;
  }, [more, p, goals, r]);
  const month = (s: string) =>
    new Date(s + "-01T12:00:00Z").toLocaleDateString("en-CA", {
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    });
  const [choice, choose] = useState(0);
  const [ratios, showRatios] = useState(false);
  // Both views show the base plan. Preview income only changes the preview series.
  const scale = Math.max(income, Number(r.takeHome));
  const allocation = [
    {
      name: "Expenses covered",
      amount: Math.min(income, Number(p.expenses)),
      color: "#81adf6",
    },
    {
      name: "Savings funded",
      amount: Math.max(0, Math.min(surplus, Number(r.required))),
      color: "#5ed9b6",
    },
    {
      name: gap > 0 ? "Shortfall" : "Margin",
      amount: Math.abs(gap),
      color: gap > 0 ? "#ffbc81" : "#bba4fc",
    },
  ];
  const paths = [
    { name: "Required", values: r.path.map(Number) },
    ...(r.current.length
      ? [{ name: "Budget", values: r.current.map(Number) }]
      : []),
    ...(more && scenario?.current.length
      ? [{ name: "Preview", values: scenario.current.map(Number) }]
      : []),
  ];
  return (
    <>
      <div className="mx-title outlook">
        <div>
          <small>
            {source} · {month(p.start)} – {month(r.end)}
          </small>
          <h2>
            {gap > 0
              ? fmt(gap) + " short each month"
              : gap < 0
                ? fmt(-gap) + " left after your goals"
                : "Your monthly plan is balanced"}
          </h2>
        </div>
        <div className="mx-choice">
          <button onClick={() => go(16)}>Bank sync</button>
          <button className="mx-go" onClick={() => go(0)}>
            Edit assumptions
          </button>
        </div>
      </div>
      <div className="mx-hero forecast">
        <section>
          <small>Monthly take-home needed</small>
          <div className="mx-big">{fmt(r.takeHome)}</div>
          <div className="base-income">
            Current take-home · {fmt(p.takeHome)}
          </div>
          <p>
            {r.firstMiss
              ? "Your first shortfall arrives in " + month(r.firstMiss) + "."
              : r.projected === null
                ? "Review your inputs."
                : "At your current pace, investments reach " +
                  fmt(r.projected) +
                  " by " +
                  month(r.end) +
                  "."}
          </p>
          <div className="forecast-target">
            <small>Target balance</small>
            <strong>{fmt(r.target)}</strong>
          </div>
          <button onClick={() => go(1)}>Explore trade-offs →</button>
        </section>
        <div className="trajectory">
          <div className="mx-title">
            <h3>Investment trajectory</h3>
            <small>{p.returnBps / 100}% net return</small>
          </div>
          <Plot
            labels={r.path.map((_, i) => (i ? "Year " + i : "Start"))}
            series={paths}
          />
          <details>
            <summary>Annual values</summary>
            <Grid
              head={["Year", ...paths.map((x) => x.name)]}
              rows={r.path.map((_, i) => [
                i,
                ...paths.map((x) => fmt(x.values[i])),
              ])}
            />
          </details>
        </div>
      </div>
      <section className="money-flow" aria-label="Monthly allocation">
        <div className="mx-title">
          <h3>Where your income goes</h3>
          <div className="mx-choice">
            <button aria-pressed={!ratios} onClick={() => showRatios(false)}>
              {p.currency}
            </button>
            <button
              aria-pressed={ratios}
              onClick={() => showRatios(true)}
              disabled={!income}
            >
              % of income
            </button>
          </div>
        </div>
        <div className="allocation" aria-hidden="true">
          {allocation.map(({ amount, color, name }) => (
            <span
              key={name}
              className={name === "Shortfall" ? "unfunded" : undefined}
              style={{
                width: (scale ? (100 * amount) / scale : 0) + "%",
                backgroundColor: color,
              }}
            />
          ))}
        </div>
        <div className="alloc-labels">
          {allocation.map(({ name, color, amount }) => (
            <span key={name}>
              <span style={{ backgroundColor: color }} />
              {name}{" "}
              <strong>
                {ratios && income ? pct(amount / income) : fmt(amount)}
              </strong>
            </span>
          ))}
        </div>
        {gap > 0 && (
          <small>
            The bar shows the full plan. Stripes mark the gap between income and
            the amount needed.
          </small>
        )}
      </section>
      <Metrics
        rows={[
          ["Monthly surplus", fmt(surplus)],
          ["Required savings / mo", fmt(r.required)],
          ["Savings rate", income ? pct(surplus / income) : "—"],
          [
            "Calendar reserve gap",
            cash.ok ? fmt(cash.data.needed) : "Check dates",
          ],
        ]}
      />
      <div className="mx-deck">
        <div className="mx-panel whatif">
          <div className="mx-title">
            <h3>What if you saved more?</h3>
            <strong>{fmt(more)} / mo</strong>
          </div>
          <p>
            Preview extra take-home pay invested each month after your
            commitments. Spending stays at {fmt(p.expenses)}.
          </p>
          <input
            aria-label="Extra monthly take-home"
            type="range"
            min={0}
            max={2000}
            step={25}
            value={more}
            onChange={(e) => preview(Number(e.target.value))}
          />
          <div className="mx-title">
            <small>$0</small>
            <small>$1,000</small>
            <small>$2,000</small>
          </div>
          <div className="mx-choice">
            {[0, 100, 250, 500, 1000].map((n) => (
              <button
                key={n}
                aria-pressed={n === more}
                onClick={() => preview(n)}
              >
                {n ? "+" + fmt(n) : "Reset"}
              </button>
            ))}
          </div>
          <div className="forecast-result" aria-live="polite">
            {!scenario ? (
              "This amount exceeds the planning limit."
            ) : scenario.firstMiss ? (
              "First missed payment · " + month(scenario.firstMiss)
            ) : scenario.projected !== null ? (
              <>
                <small>Projected balance · {month(r.end)}</small>
                <strong>{fmt(scenario.projected)}</strong>
                {more > 0 && r.projected !== null && (
                  <span>
                    {fmt(
                      decimal(cents(scenario.projected) - cents(r.projected)),
                    )}{" "}
                    above your budget path
                  </span>
                )}
              </>
            ) : null}
          </div>
          <button
            className="mx-go"
            disabled={!more || !scenario}
            onClick={() =>
              adjustIncome(decimal(cents(p.takeHome) + BigInt(more) * 100n))
            }
          >
            Apply to draft
          </button>
        </div>
        <div className="mx-panel">
          <div className="mx-title">
            <h3>Goal progress</h3>
            <small>{goals.length} goals</small>
          </div>
          {!goals.length && (
            <p>No goals in this currency. Add a goal in Plan.</p>
          )}
          {goals.map((x) => (
            <div className="mx-goal" key={x.id}>
              <div className="mx-title">
                <b>{x.name}</b>
                <small>{month(x.due_month)}</small>
              </div>
              <progress
                aria-label={x.name + " progress"}
                value={Math.max(0, Number(x.saved))}
                max={Number(x.target)}
              />
              <small>
                {fmt(x.saved)} of {fmt(x.target)}
              </small>
            </div>
          ))}
          <p>
            {p.includeGoals
              ? r.included.length + " remaining goals affect the projection."
              : "These goals are excluded from the projection."}
          </p>
          <div className="mx-choice">
            <button onClick={() => go(0)}>Manage goals</button>
            <button onClick={() => go(2)}>Cash calendar</button>
          </div>
        </div>
      </div>
      <div className="mx-panel">
        <h3>Explain my plan</h3>
        <div className="mx-choice">
          {["Income", "Deadlines", "Risk"].map((x, i) => (
            <button
              key={x}
              aria-pressed={choice === i}
              onClick={() => choose(i)}
            >
              {x}
            </button>
          ))}
        </div>
        <p>
          {choice === 0
            ? fmt(p.expenses) +
              " for monthly spending + " +
              fmt(r.required) +
              " for savings = " +
              fmt(r.takeHome) +
              " take-home. " +
              (gross !== null
                ? "The Ontario 2026 model estimates " +
                  fmt(gross) +
                  " gross per year."
                : "The estimate stops at take-home pay.")
            : choice === 1
              ? "Commitments total " +
                fmt(r.totalDue) +
                ". The most demanding deadline requires at least " +
                fmt(r.floor) +
                " per month. " +
                (r.binding
                  ? "The " + r.binding + " deadline sets your budget."
                  : "Your long-term target sets your budget.")
              : "The chart holds annual net growth at " +
                p.returnBps / 100 +
                "%. Stress testing varies returns across 2,000 paths and adds your selected shocks. It cannot predict actual returns."}
        </p>
        <button
          onClick={() => go([p.currency === "CAD" ? 3 : 1, 0, 4][choice])}
        >
          Review calculation
        </button>
      </div>
      <p>
        Cash calendar and plan use separate assumptions. The calendar reserve
        gap is the sum of each account’s opening shortfall. Values are
        estimates.
      </p>
    </>
  );
}
export function Debts({ p }: { p: WealthInput }) {
  const [v, set] = useState({
    cash: 3200,
    debt: 18000,
    apr: 6.5,
    monthly: 420,
    extra: 100,
    foreign: 0,
    rate: p.currency === "CAD" ? 1.35 : 0.74,
  });
  const field = (k: keyof typeof v, title: string, max = 1e9) => (
    <Field
      label={title}
      value={v[k]}
      set={(n) => set({ ...v, [k]: n })}
      max={max}
    />
  );
  const [source, identify] = useState("");
  const [asOf, stamp] = useState("");
  const a = payoffMonths(v.debt, v.apr, v.monthly),
    b = payoffMonths(v.debt, v.apr, v.monthly + v.extra);
  const max = Math.max(a?.months ?? 0, b?.months ?? 0);
  return (
    <>
      <h2>Balance sheet</h2>
      <div className="cloud">
        <button
          onClick={async () => {
            try {
              const r = await rates(),
                x = r.observations[0];
              set((old) => ({ ...old, rate: x.value }));
              stamp(x.date);
              identify(r.source + " · " + x.value + " CAD per USD · " + x.date);
            } catch {
              identify("Rate unavailable. Use a manual estimate.");
            }
          }}
        >
          Use latest USD/CAD
        </button>
        <p>{source}</p>
      </div>
      <p>
        Illustrative balances. Starting investments come from your plan. Add
        only uncounted cash and debt.
      </p>
      <Metrics
        rows={[
          [
            "Net worth",
            fmt(Number(p.invested) + v.cash + v.foreign * v.rate - v.debt),
          ],
          ["Interest avoided", a && b ? fmt(a.interest - b.interest) : "—"],
          ["Months saved", a && b ? a.months - b.months : "—"],
        ]}
      />
      <div className="mx-panel">
        <div className="mx-fields">
          {field("cash", "Cash · " + p.currency)}
          {field(
            "foreign",
            "Other cash · " + (p.currency === "CAD" ? "USD" : "CAD"),
          )}
          {field("rate", "Manual FX into " + p.currency, 100)}
          <label>
            Exchange rate date
            <input
              type="date"
              value={asOf}
              onChange={(e) => stamp(e.target.value)}
            />
          </label>
          {field("debt", "Loan balance")}
          {field("apr", "Fixed APR %", 100)}
          {field("monthly", "Monthly payment")}
          {field("extra", "Extra / month")}
        </div>
        <p>
          {v.foreign > 0 &&
            "Converted amount " +
              fmt(v.foreign * v.rate) +
              " · " +
              (asOf || "Undated rate") +
              ". "}
          FX is a scenario rate. Loan interest accrues monthly before the
          payment, with cent rounding. Include repayments once in plan expenses.
        </p>
        {a && b ? (
          <>
            <Plot
              labels={Array.from({ length: max + 1 }, (_, i) => "Month " + i)}
              series={[
                {
                  name: "Accelerated",
                  values: a.path.map((_, i) => b.path[i] ?? 0),
                },
                { name: "Standard", values: a.path },
              ]}
            />
            <details>
              <summary>Payment schedule</summary>
              <Grid
                head={["Month", "Standard balance", "Accelerated"]}
                rows={a.path.map((x, i) => [i, fmt(x), fmt(b.path[i] ?? 0)])}
              />
            </details>
          </>
        ) : (
          <p role="alert">
            At least one payment cannot retire this loan in 50 years.{" "}
            {b && "The higher payment clears it in " + b.months + " months."}
          </p>
        )}
      </div>
    </>
  );
}
type Bank = {
  id: string;
  institution_name: string;
  status: string;
  last_synced_at: string | null;
  failures: number;
  lease_until: string | null;
  requested: boolean;
  publications: number;
};
type Change = {
  sequence: string;
  description: string;
  state: string;
  amount: string;
  old_amount: string | null;
  recorded_at: string;
};
type Position = {
  symbol: string;
  value: number;
  currency: string | null;
  units: number;
  basis: number | null;
  asOf: string | null;
};
export function DataHealth({ currency }: { currency: string }) {
  const [items, set] = useState<Bank[]>([]),
    [changes, record] = useState<Change[]>([]),
    [positions, show] = useState<{
      source: string;
      positions: Position[];
    } | null>(null),
    [msg, say] = useState("Load the latest source records."),
    [busy, wait] = useState(false);
  async function refresh(id?: string, holding = false) {
    wait(true);
    show(null);
    try {
      if (id && !holding) await api("items/" + id + "/sync", "POST");
      const [rows, events] = await Promise.all([
        api<Bank[]>("items"),
        api<Change[]>("ledger/changes?currency=" + currency),
      ]);
      set(rows);
      record(events);
      if (id && holding)
        show(
          await api<{ source: string; positions: Position[] }>(
            "items/" + id + "/holdings",
          ),
        );
      say(
        "Checked " +
          new Date().toLocaleString() +
          " · " +
          currency +
          " ledger · " +
          rows.length +
          " connections",
      );
    } catch (e) {
      say(e instanceof Error ? e.message : "Connection error");
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <h2>Data health</h2>
      <div className="mx-row">
        <button className="mx-go" disabled={busy} onClick={() => refresh()}>
          Refresh records
        </button>
        <p role="status">{msg}</p>
      </div>
      {items.map((x) => (
        <div key={x.id} className="mx-panel">
          <h3>{x.institution_name}</h3>
          <p>
            {x.status} · Last sync {x.last_synced_at ?? "never"} ·{" "}
            {x.publications} commits · {x.failures} failures ·{" "}
            {x.failures >= 5
              ? "Paused"
              : x.lease_until
                ? "Claimed"
                : x.requested
                  ? "Queued"
                  : "Idle"}
          </p>
          {x.status === "active" && (
            <div className="mx-row">
              <button disabled={busy} onClick={() => refresh(x.id)}>
                Sync account
              </button>
              <button disabled={busy} onClick={() => refresh(x.id, true)}>
                Read positions
              </button>
            </div>
          )}
        </div>
      ))}
      {positions && (
        <div className="mx-panel">
          <h3>{positions.source}</h3>
          <p>
            Only {currency} holdings. Verify broker values and price dates
            before use. Missing cost excludes gain.
          </p>
          <Grid
            head={[
              "Security",
              "Price date",
              "Units",
              "Value",
              "Book cost",
              "Gain",
            ]}
            rows={positions.positions
              .filter((x) => x.currency === currency)
              .map((x) => [
                x.symbol,
                x.asOf ?? "Unknown",
                x.units,
                fmt(x.value),
                x.basis === null ? "Unknown" : fmt(x.basis),
                x.basis === null ? "—" : fmt(x.value - x.basis),
              ])}
          />
        </div>
      )}
      <h3>Last 50 ledger changes</h3>
      <Grid
        head={["Date", "Entry", "Change", "Prior", "Amount"]}
        rows={changes.map((x) => [
          new Date(x.recorded_at).toLocaleString(),
          x.description,
          x.state,
          x.old_amount === null ? "—" : fmt(x.old_amount),
          fmt(x.amount),
        ])}
      />
      <button
        disabled={!changes.length}
        onClick={() => download("ledger-changes.json", changes)}
      >
        Export changes
      </button>
    </>
  );
}
