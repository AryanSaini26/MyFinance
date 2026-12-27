"use client";
import { Activity } from "./activity";
import type { Sheet } from "@/lib/statement";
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
  Plot,
  attempt,
  download,
} from "./instruments";
import {
  Calculator,
  ChartSpline,
  CalendarDays,
  BriefcaseBusiness,
  Gauge,
  ChartPie,
  ChartNoAxesCombined,
  SlidersHorizontal,
  Landmark,
  History,
  ChartCandlestick,
  PanelsTopLeft,
  Wallet,
  Database,
  ReceiptText,
  ChartColumnBig,
  ArrowLeftRight,
  Rows3,
  ArrowRight,
  Pencil,
  Target,
  Plus,
  PiggyBank,
} from "lucide-react";
import { Projection, Allocation } from "./overview";
const icons = [
  Calculator,
  ChartSpline,
  CalendarDays,
  BriefcaseBusiness,
  Gauge,
  ChartPie,
  ChartNoAxesCombined,
  SlidersHorizontal,
  Landmark,
  History,
  ChartCandlestick,
  PanelsTopLeft,
  Wallet,
  Database,
  ReceiptText,
  ChartColumnBig,
  ArrowLeftRight,
  Rows3,
  PiggyBank,
];
export function SymbolIcon({ i }: { i: number }) {
  const Icon = icons[i] ?? Wallet;
  return <Icon aria-hidden="true" strokeWidth={1.7} size={17} />;
}
export function Dashboard({
  activity,
  bank,
  view,
  changeView,
  source,
  adjustIncome,
  p,
  r,
  go,
  goals,
  calendar,
}: {
  activity: { sheet: Sheet | null; label: string };
  bank: boolean;
  view: "Activity" | "Forecast";
  changeView: (s: "Activity" | "Forecast") => void;
  p: WealthInput;
  r: WealthResult;
  go: (n: number) => void;
  source: string;
  adjustIncome: (value: string) => void;
  goals: GoalInput[];
  calendar: Timeline;
}) {
  const showing = view === "Activity";
  const [help, guide] = useState(false);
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
      <div className="hub-heading">
        <div>
          <div className="view-select">
            <h1>Overview</h1>
            <div className="switch" role="group" aria-label="Overview view">
              {(["Activity", "Forecast"] as const).map((v) => (
                <button
                  key={v}
                  aria-pressed={v === view}
                  onClick={() => changeView(v)}
                >
                  {v}
                </button>
              ))}
            </div>
          </div>
          {showing ? (
            <p>
              {activity.label} <span>·</span> {p.currency} <span>·</span>{" "}
              {activity.label === "Example statement" ? (
                <button
                  className="get-started"
                  aria-expanded={help}
                  onClick={() => guide(!help)}
                >
                  {help ? "Hide quick start" : "Get started"}
                </button>
              ) : activity.sheet ? (
                "Posted purchases"
              ) : (
                "Check source"
              )}
            </p>
          ) : (
            <p>
              {source} <span>·</span> {month(p.start)} – {month(r.end)}{" "}
              <span>·</span> {p.currency}
            </p>
          )}
        </div>
        <div className="hub-actions">
          <button onClick={() => go(16)}>
            <ArrowLeftRight size={15} />
            Bank sync
          </button>
          <button className="mx-go" onClick={() => go(showing ? 14 : 0)}>
            {showing ? (
              <>
                <ReceiptText size={15} />
                Open spending
              </>
            ) : (
              <>
                <Pencil size={14} />
                Edit plan
              </>
            )}
          </button>
        </div>
      </div>
      {showing ? (
        <>
          {activity.label === "Example statement" && help && (
            <section
              className="surface guide-start start-path"
              aria-label="Getting started"
            >
              <div className="panel-heading">
                <h3>What would you like to check?</h3>
                <button onClick={() => guide(false)}>Close</button>
              </div>
              <p>
                You’re exploring sample data. Try a scenario first, or import a statement. Spending only changes your plan when you apply the averages.
              </p>
              <div className="start-choices">
                <button onClick={() => go(2)}>Will rent clear? <span>Test a late deposit ↗</span></button>
                <button onClick={() => go(14)}>Where did it go? <span>Import a statement ↗</span></button>
                <button onClick={() => go(18)}>Can I afford it? <span>Set savings goals ↗</span></button>
                <button onClick={() => go(6)}>Would my rule work? <span>Test a strategy ↗</span></button>
              </div>
            </section>
          )}
          <Activity sheet={activity.sheet} bank={bank} go={go} />
        </>
      ) : (
        <>
          <div className="overview-grid">
            <Projection p={p} r={r} paths={paths} month={month} />
            <Allocation
              income={income}
              surplus={surplus}
              gap={gap}
              required={Number(r.required)}
              currency={p.currency}
              go={go}
            />
          </div>
          <div className="insight">
            <div>
              <Target size={21} />
            </div>
            <div>
              <strong>
                {gap > 0
                  ? fmt(gap) + " short each month"
                  : gap < 0
                    ? fmt(-gap) + " left after goals"
                    : "Your plan is balanced"}
              </strong>
              <p>
                {fmt(r.takeHome)} in monthly take-home pay covers your expenses
                and {fmt(r.required)} in savings.
                {r.firstMiss &&
                  " First shortfall in " + month(r.firstMiss) + "."}
              </p>
            </div>
            <button onClick={() => go(1)}>
              Explore trade-offs <ArrowRight size={16} />
            </button>
          </div>
          <div className="overview-grid overview-next">
            <section className="surface whatif">
              <div className="mx-title">
                <h3>What if you saved more?</h3>
                <strong>{fmt(more)} / mo</strong>
              </div>
              <p>
                Invest extra monthly income while keeping expenses at{" "}
                {fmt(p.expenses)}.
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
                          decimal(
                            cents(scenario.projected) - cents(r.projected),
                          ),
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
            </section>
            <section className="surface goal-list">
              <div className="mx-title">
                <h3>Goals</h3>
                <button aria-label="Manage goals" onClick={() => go(18)}>
                  <Plus size={16} />
                  Manage
                </button>
              </div>
              {!goals.length && (
                <p>No goals in this currency. Select Manage to add one.</p>
              )}
              {goals.map((x) => (
                <div className="mx-goal" key={x.id}>
                  <div className="mx-title">
                    <b>
                      <PiggyBank size={17} />
                      {x.name}
                    </b>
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
                  ? r.included.length +
                    " remaining goals affect the projection."
                  : "These goals are excluded from the projection."}
              </p>
              <button onClick={() => go(2)}>
                Cash calendar <ArrowRight size={15} />
              </button>
            </section>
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
            Calendar reserve gap ·{" "}
            {cash.ok ? fmt(cash.data.needed) : "Check dates"}. Cash calendar and
            plan use separate assumptions. The calendar reserve gap is the sum
            of each account’s opening shortfall. Values are estimates.
          </p>
        </>
      )}{" "}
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
      <h2 className="page-label">Balance sheet</h2>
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
