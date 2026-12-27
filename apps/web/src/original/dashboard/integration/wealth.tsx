"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/client-api";
import {
  wealthInput,
  type WealthInput,
  type WealthResult,
} from "@/lib/wealth-plan";
import { cents, decimal } from "@/lib/goal-plan";
import "./wealth.css";
type Props = {
  currency: WealthInput["currency"];
  start: string;
  initial?: WealthInput;
  changed?: (input: WealthInput) => void;
  calculate?: (input: WealthInput) => Promise<WealthResult>;
};
const requestPlan = (plan: WealthInput) =>
  api<WealthResult>("goals/wealth", "POST", plan);
export function sample(
  currency: Props["currency"],
  start: string,
): WealthInput {
  return {
    currency,
    start,
    target: "1000000",
    invested: "25000",
    takeHome: "6000",
    expenses: "3500",
    years: 18,
    returnBps: 500,
    inflationBps: 0,
    cost: "0",
    costMonth: 12,
    includeGoals: true,
  };
}
const money = (n: string) => {
  const [whole, fraction] = n.split(".");
  return (
    "$" +
    BigInt(whole).toLocaleString("en-CA") +
    (fraction && fraction !== "00" ? "." + fraction : "")
  );
};
const short = (n: number) =>
  "$" +
  Intl.NumberFormat("en", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(n);
const date = (month: string) =>
  new Date(month + "-01T00:00:00Z").toLocaleString("en-CA", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
function Chart({ r }: { r: WealthResult }) {
  const [focus, setFocus] = useState<number | null>(null);
  const years = r.path.length - 1;
  const i = Math.min(focus ?? years, years);
  const max =
    Math.max(
      ...r.path.map(Number),
      ...r.current.map(Number),
      Number(r.target),
    ) * 1.1;
  const y = (v: string) => 100 - (Number(v) * 100) / max;
  const line = (values: string[]) =>
    values
      .map((v, k) => (k ? "L" : "M") + (k * 100) / years + " " + y(v))
      .join(" ");
  return (
    <div className="wp-chart">
      <div className="wp-legend">
        <span>
          <i />
          Required path
        </span>
        {r.projected !== null && (
          <span>
            <i className="wp-alt" />
            Current budget
          </span>
        )}
        <span>Year {i}</span>
      </div>
      <div className="wp-read">
        <strong>{money(r.path[i])}</strong>
        {r.current[i] && <span>{money(r.current[i])}</span>}
      </div>
      <div
        className="wp-plot"
        onPointerMove={(e) => {
          const b = e.currentTarget.getBoundingClientRect();
          setFocus(
            Math.max(0, Math.round(((e.clientX - b.left) * years) / b.width)),
          );
        }}
        onPointerLeave={() => setFocus(null)}
      >
        {[0, 1, 2, 3, 4].map((j) => (
          <div className="wp-gridline" key={j} style={{ top: j * 25 + "%" }}>
            <span>{short(((4 - j) * max) / 4)}</span>
          </div>
        ))}
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="wp-fill" x1="0" y1="0" x2="0" y2="1">
              <stop stopColor="var(--chart-base, #30daa9)" stopOpacity=".28" />
              <stop
                offset="1"
                stopColor="var(--chart-base, #30daa9)"
                stopOpacity="0"
              />
            </linearGradient>
          </defs>
          <path d={line(r.path) + " L100 100 L0 100 Z"} fill="url(#wp-fill)" />
          {[r.path, r.current].map(
            (values, k) =>
              values.length > 0 && (
                <path
                  key={k}
                  d={line(values)}
                  fill="none"
                  stroke={
                    k
                      ? "var(--chart-compare, #b1b6ff)"
                      : "var(--chart-base, #60e3bf)"
                  }
                  strokeWidth="3"
                  strokeDasharray={k ? "6 5" : undefined}
                  vectorEffect="non-scaling-stroke"
                />
              ),
          )}
        </svg>
        <div className="wp-pointer" style={{ left: (i * 100) / years + "%" }} />
        {[r.path, r.current].map(
          (v, k) =>
            v.length > 0 && (
              <div
                className="wp-dot"
                key={k}
                style={{
                  top: y(v[i]) + "%",
                  left: (i * 100) / years + "%",
                  background: k
                    ? "var(--chart-compare, #b1b6ff)"
                    : "var(--chart-base, #60e3bf)",
                }}
              />
            ),
        )}
        <div className="wp-axis">
          {Array.from({ length: Math.min(4, years) + 1 }, (_, j) => (
            <span key={j}>
              {j
                ? "Yr " + Math.round((j * years) / Math.min(4, years))
                : "Start"}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
export default function Wealth({
  currency,
  start,
  initial,
  changed,
  calculate = requestPlan,
}: Props) {
  const [input, setInput] = useState(() => initial ?? sample(currency, start));
  const [result, setResult] = useState<WealthResult | null>(null);
  const [pinned, pin] = useState<{
    input: WealthInput;
    result: WealthResult;
  } | null>(null);
  const [error, fail] = useState("");
  const [retry, setRetry] = useState(0);
  const [inflation, showInflation] = useState(!!initial?.inflationBps);
  const update = (v: Partial<WealthInput>) => {
    setResult(null);
    fail("");
    const next = { ...input, ...v };
    setInput(next);
    changed?.(next);
  };
  useEffect(() => {
    let active = true;
    const parsed = wealthInput.safeParse(input);
    if (!parsed.success) {
      fail(
        "Check the amounts and dates. Use a positive target and up to two decimal places. The extra cost must fall inside the plan.",
      );
      return;
    }
    const timer = setTimeout(() => {
      calculate(parsed.data)
        .then((r) => {
          if (active) setResult(r);
        })
        .catch(() => {
          if (active)
            fail("Unable to calculate. Check your connection and try again.");
        });
    }, 180);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [input, calculate, retry]);
  const cash = (
    key: "target" | "takeHome" | "expenses" | "invested" | "cost",
    name: string,
  ) => (
    <label>
      {name}
      <span className="wp-cash">
        $
        <input
          aria-label={name}
          inputMode="decimal"
          maxLength={15}
          value={input[key]}
          onChange={(e) => update({ [key]: e.target.value })}
        />
      </span>
    </label>
  );
  const range = (
    key: "years" | "returnBps" | "inflationBps",
    name: string,
    min: number,
    max: number,
    step: number,
  ) => (
    <label className="wp-range">
      {name}
      <b>{key === "years" ? input[key] + " yrs" : input[key] / 100 + "%"}</b>
      <input
        aria-label={name}
        type="range"
        min={min}
        max={max}
        step={step}
        value={input[key]}
        onChange={(e) => update({ [key]: Number(e.target.value) })}
      />
    </label>
  );
  const r = result;
  const delta =
    r && pinned ? cents(r.takeHome) - cents(pinned.result.takeHome) : 0n;
  return (
    <section className="wp" aria-label="Wealth planner">
      <div className="wp-head">
        <div>
          <h2>Wealth planner</h2>
          <p>{currency} · Editable scenario · Monthly cash flow</p>
        </div>
        <div>
          <button
            onClick={() => {
              showInflation(false);
              update(sample(currency, start));
            }}
          >
            Reset inputs
          </button>
          <button
            className="wp-accent"
            disabled={!r}
            onClick={() => r && pin({ input, result: r })}
          >
            {pinned ? "Replace baseline" : "Pin baseline"}
          </button>
        </div>
      </div>
      <div className="wp-layout">
        <section className="wp-panel">
          <h3>Plan assumptions</h3>
          <p>Sample values. Enter your own figures.</p>
          <div className="wp-fields">
            {cash("target", "Wealth target")}
            {cash("invested", "Starting investments")}
            {cash("takeHome", "Take-home / month")}
            {cash("expenses", "Spending / month")}
          </div>
          {range("years", "Time horizon", 1, 50, 1)}
          {range("returnBps", "Annual net return", -1000, 1500, 25)}
          <label className="wp-check">
            <input
              type="checkbox"
              checked={inflation}
              onChange={(e) => {
                showInflation(e.target.checked);
                update({ inflationBps: e.target.checked ? 200 : 0 });
              }}
            />
            Target in today’s dollars
          </label>
          {inflation && range("inflationBps", "Annual inflation", 0, 1000, 25)}
          <label className="wp-check">
            <input
              type="checkbox"
              checked={input.includeGoals}
              onChange={(e) => update({ includeGoals: e.target.checked })}
            />
            Protect active savings goals
          </label>
          <details>
            <summary>Timing &amp; one-time cost</summary>
            <label>
              First month
              <input
                type="month"
                value={input.start}
                onChange={(e) => update({ start: e.target.value })}
              />
            </label>
            <div className="wp-fields">
              {cash("cost", "Extra cost")}
              <label>
                Due in month
                <input
                  type="number"
                  min="1"
                  max={input.years * 12}
                  value={input.costMonth || ""}
                  onChange={(e) =>
                    update({ costMonth: Number(e.target.value) })
                  }
                />
              </label>
            </div>
          </details>
          <p className="wp-fine">
            Exclude money already set aside for goals from starting investments.
            Changes last until you leave this view.
          </p>
        </section>
        <div className="wp-main">
          {error ? (
            <div className="wp-panel" role="alert">
              {error}{" "}
              <button
                onClick={() => {
                  fail("");
                  setRetry((n) => n + 1);
                }}
              >
                Retry
              </button>
            </div>
          ) : !r ? (
            <div className="wp-panel wp-loader" role="status">
              Calculating…
            </div>
          ) : (
            <>
              <div className="wp-panel wp-hero">
                <div className="wp-kpi">
                  <div aria-live="polite">
                    <p>Required monthly take-home</p>
                    <strong>{money(r.takeHome)}</strong>
                  </div>
                  <div>
                    <p>Target by {date(r.end)}</p>
                    <b>{money(r.target)}</b>
                  </div>
                </div>
                <p className="wp-note">
                  {cents(r.gap) > 0n
                    ? money(r.gap) + " more per month needed"
                    : money(decimal(-cents(r.gap))) +
                      " per month above requirement"}
                </p>
                <Chart r={r} />
              </div>
              {pinned && (
                <div className="wp-panel wp-pin">
                  <div>
                    <h3>
                      {money(decimal(delta < 0n ? -delta : delta))}{" "}
                      {delta < 0n ? "less" : delta > 0n ? "more" : "change"} per
                      month
                    </h3>
                    <p>
                      Baseline · {money(pinned.result.takeHome)}/mo ·{" "}
                      {pinned.input.years} yrs · {pinned.input.returnBps / 100}%
                      net
                    </p>
                  </div>
                  <div>
                    <button
                      onClick={() => {
                        showInflation(pinned.input.inflationBps > 0);
                        update(pinned.input);
                      }}
                    >
                      Restore inputs
                    </button>
                    <button onClick={() => pin(null)}>Clear</button>
                  </div>
                </div>
              )}
              <div className="wp-cards">
                <div className="wp-panel">
                  <p>Annual take-home</p>
                  <b>{money(r.annual)}</b>
                </div>
                <div className="wp-panel">
                  <p>Monthly savings needed</p>
                  <b>{money(r.required)}</b>
                </div>
                <div className="wp-panel">
                  <p>Current path at year {input.years}</p>
                  <b>
                    {r.projected === null
                      ? "Cash shortfall"
                      : money(r.projected)}
                  </b>
                </div>
              </div>
              <div className="wp-panel wp-details">
                <h3>
                  {r.binding
                    ? "A deadline sets the minimum"
                    : "What drives this result?"}
                </h3>
                {r.firstMiss && (
                  <p className="wp-warn" role="alert">
                    Current income falls short in {date(r.firstMiss)}. The
                    current path is hidden because it would require outside
                    funding.
                  </p>
                )}
                <p>
                  {money(input.expenses)} for spending + {money(r.required)} for
                  savings each month.{" "}
                  {r.binding
                    ? "The " +
                      date(r.binding) +
                      " deadline sets the savings floor."
                    : "The portfolio target determines the savings requirement."}
                </p>
                <p>
                  {r.included.length} active goals included. {money(r.totalDue)}{" "}
                  in total costs including one-time spending. Monthly minimum
                  for deadlines alone is {money(r.floor)}.
                </p>
                {r.included.map((g, j) => (
                  <p key={j}>
                    {g.name} · {money(g.remaining)} remaining · {date(g.due)}
                  </p>
                ))}
                {r.overdue > 0 && (
                  <p>{r.overdue} overdue goals moved to month one.</p>
                )}
                {r.later > 0 && (
                  <p>{r.later} goals due after the horizon excluded.</p>
                )}
                <details>
                  <summary>Year-by-year balances</summary>
                  <table>
                    <thead>
                      <tr>
                        <th>Year</th>
                        <th>Required</th>
                        <th>Current</th>
                      </tr>
                    </thead>
                    <tbody>
                      {r.path.map((v, j) => (
                        <tr key={j}>
                          <td>{j}</td>
                          <td>{money(v)}</td>
                          <td>{r.current[j] ? money(r.current[j]) : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </details>
              </div>
            </>
          )}
        </div>
      </div>
      <p className="wp-fine">
        Illustrative projections in {currency}. Income and spending stay flat.
        Cash held for deadlines earns no interest. Remaining savings are
        invested at month-end at a fixed effective annual return after costs and
        taxes. Inflation adjusts only the target. No tax calculation, transfers
        or guaranteed returns.
      </p>
    </section>
  );
}
