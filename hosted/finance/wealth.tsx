"use client";
import { useState } from "react";
import { Projection } from "./overview";
import { fmt } from "./instruments";
import { ArrowRight, Bookmark } from "lucide-react";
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
  initial: WealthInput;
  changed: (input: WealthInput) => void;
  computed: WealthResult | null;
  go: (i: number) => void;
};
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
const date = (month: string) =>
  new Date(month + "-01T00:00:00Z").toLocaleString("en-CA", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
export default function Wealth({
  currency,
  start,
  initial: input,
  changed,
  computed: r,
  go,
}: Props) {
  const [pinned, pin] = useState<{
    input: WealthInput;
    result: WealthResult;
  } | null>(null);
  const [inflation, showInflation] = useState(!!input.inflationBps);
  const parsed = wealthInput.safeParse(input);
  const invalid = (key: keyof WealthInput) =>
    !parsed.success &&
    parsed.error.issues.some((issue) => issue.path[0] === key);
  const update = (v: Partial<WealthInput>) => {
    const next = { ...input, ...v };
    if (v.years && Number(next.cost) === 0)
      next.costMonth = Math.min(next.costMonth, next.years * 12);
    changed(next);
  };
  const paths = r
    ? [
        { name: "Required", values: r.path.map(Number) },
        ...(r.current.length
          ? [{ name: "Budget", values: r.current.map(Number) }]
          : []),
      ]
    : [];
  const gap = r ? cents(r.gap) : 0n;
  const timingProblem =
    invalid("start") ||
    invalid("cost") ||
    invalid("costMonth") ||
    input.costMonth > input.years * 12;
  const delta =
    r && pinned ? cents(r.takeHome) - cents(pinned.result.takeHome) : 0n;
  const [editing, setEditing] = useState<string>();
  const [advanced, setAdvanced] = useState(false);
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
          aria-invalid={invalid(key)}
          inputMode="decimal"
          maxLength={15}
          onFocus={() => setEditing(key)}
          onBlur={() => setEditing(undefined)}
          value={
            editing === key || invalid(key)
              ? input[key]
              : input[key].replace(/\B(?=(\d{3})+(?!\d))/g, ",")
          }
          onChange={(e) => {
            const raw = e.target.value;
            update({
              [key]: /^\d{1,3}(,\d{3})+(\.\d{0,2})?$/.test(raw)
                ? raw.replaceAll(",", "")
                : raw,
            });
          }}
        />
      </span>
      {invalid(key) && (
        <small className="field-error">
          {key === "target"
            ? "Enter a positive amount."
            : "Enter zero or more, up to two decimal places."}
        </small>
      )}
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
  return (
    <section className="wp plan-builder" aria-label="Wealth planner">
      {r ? (
        <div className="plan-outcome" aria-live="polite">
          <div>
            <p>Monthly savings</p>
            <strong>
              {fmt(decimal(cents(input.takeHome) - cents(input.expenses)))}
            </strong>{" "}
            <span>of {money(r.required)} needed</span>
            {Number(r.required) > 0 && (
              <progress
                aria-label="Monthly savings relative to target"
                max={Number(r.required)}
                value={Math.max(
                  0,
                  Math.min(
                    Number(r.required),
                    Number(input.takeHome) - Number(input.expenses),
                  ),
                )}
              />
            )}
          </div>
          <div>
            <b className={gap > 0n ? "up-spend" : "down-spend"}>
              {gap > 0n
                ? money(r.gap) + " short each month"
                : gap === 0n
                  ? "On target"
                  : money(decimal(-gap)) + " above target"}
            </b>
            <button className="open-budget" onClick={() => go(1)}>
              Compare options <ArrowRight size={15} />
            </button>
          </div>
        </div>
      ) : (
        <p role="alert" className="plan-error">
          {timingProblem
            ? "Check the start date, amount and due month under Timing. The cost must fall inside your plan."
            : "Check your plan fields and dates. Use up to two decimal places."}
        </p>
      )}
      <div className="wp-layout">
        <section className="wp-panel">
          <div className="panel-heading">
            <h2>Plan inputs</h2>
            <button
              className="open-budget"
              onClick={() => {
                showInflation(false);
                update(sample(currency, start));
              }}
            >
              Reset inputs
            </button>
          </div>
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
          <details
            open={advanced || timingProblem}
            onToggle={(e) => setAdvanced(e.currentTarget.open)}
          >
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
          <button className="open-budget" onClick={() => go(18)}>
            Manage goals <ArrowRight size={15} />
          </button>
        </section>
        <div className="wp-main">
          {r && (
            <>
              <Projection r={r} paths={paths} p={input} month={date} />
              <div className="plan-compare">
                <div>
                  Required take-home <strong>{money(r.takeHome)}/mo</strong> ·{" "}
                  {money(r.annual)}/yr
                </div>
                <button onClick={() => pin({ input, result: r })}>
                  <Bookmark size={15} />
                  {pinned ? "Replace baseline" : "Pin baseline"}
                </button>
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
              <details className="wp-panel wp-details">
                <summary>How this plan works</summary>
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
              </details>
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
