"use client";
import { useState, useId } from "react";
import { ArrowUpRight, ArrowRight } from "lucide-react";
import type { WealthInput, WealthResult } from "@/lib/wealth-plan";
import { cents, decimal } from "@/lib/goal-plan";
import { fmt, pct, Grid } from "./instruments";

type Series = { name: string; values: number[] };
const compact = new Intl.NumberFormat("en-CA", {
  notation: "compact",
  maximumFractionDigits: 1,
});
export function Projection({
  paths,
  p,
  r,
  month,
}: {
  paths: Series[];
  p: WealthInput;
  r: WealthResult;
  month: (s: string) => string;
}) {
  const [windowYears, changeWindow] = useState(0);
  const [cursor, select] = useState<number | null>(null);
  const id = useId().replaceAll(":", "");
  const horizon = r.path.length - 1;
  const end = windowYears && windowYears < horizon ? windowYears : horizon;
  const active = cursor === null ? end : Math.min(cursor, end);
  const label = (index: number) =>
    index === 0
      ? month(p.start)
      : month(
          String(
            Number(p.start.slice(0, 4)) +
              index -
              (p.start.endsWith("-01") ? 1 : 0),
          ) + r.end.slice(4),
        );
  const main = paths[1]?.name === "Budget" ? 1 : 0;
  const deposits = (main ? r.currentDeposits : r.requiredDeposits)[active];
  const growth = decimal(
    cents((main ? r.current : r.path)[active]) -
      cents(p.invested) -
      cents(deposits),
  );
  const peak = Math.max(1, ...paths.flatMap((s) => s.values.slice(0, end + 1)));
  const magnitude = 10 ** Math.floor(Math.log10(peak / 4));
  const increment = Math.ceil(peak / 4 / magnitude - 0.000001) * magnitude;
  const top = increment * 4;
  const x = (i: number) => (100 * i) / Math.max(1, end);
  const y = (v: number) => 100 - (100 * v) / top;
  const line = (s: Series) =>
    s.values
      .slice(0, end + 1)
      .map((v, i) => (i ? "L" : "M") + x(i) + " " + y(v))
      .join(" ");
  const tone = (i: number) =>
    i === main ? "var(--jade)" : i === 0 ? "var(--slate)" : "var(--violet)";
  const order = paths
    .map((_, i) => i)
    .sort((a, b) => Number(b === main) - Number(a === main));
  return (
    <section className="surface projection" aria-label="Investment projection">
      <div className="panel-heading">
        <h3>{main ? "Projected investments" : "Required investments"}</h3>
        {horizon > 5 && (
          <div className="switch" aria-label="Projection horizon">
            {[5, 10, 0]
              .filter((n) => n < horizon)
              .map((n) => (
                <button
                  key={n}
                  aria-pressed={n === end || (!n && end === horizon)}
                  onClick={() => {
                    changeWindow(n);
                    select(null);
                  }}
                >
                  {n ? n + "Y" : "All"}
                </button>
              ))}
          </div>
        )}
      </div>
      <div className="projection-total">{fmt(paths[main].values[active])}</div>
      <div className="projection-sub">
        {label(active)} <span>·</span> {p.returnBps / 100}% assumed annual net
        return
      </div>
      <div className="plot-box">
        {[4, 3, 2, 1, 0].map((n) => (
          <div
            className="plot-guide"
            style={{ top: (4 - n) * 25 + "%" }}
            key={n}
          >
            <span>${compact.format(n * increment)}</span>
          </div>
        ))}
        <svg
          preserveAspectRatio="none"
          viewBox="0 0 100 100"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
              <stop stopColor="var(--jade)" stopOpacity="0.24" />
              <stop offset="1" stopColor="var(--jade)" stopOpacity="0.015" />
            </linearGradient>
          </defs>
          <path
            d={line(paths[main]) + " L100 100 L0 100Z"}
            fill={"url(#" + id + ")"}
          />
          {paths.map((s, i) => (
            <path
              key={s.name}
              d={line(s)}
              stroke={tone(i)}
              strokeWidth={i === main ? 2.75 : 2}
              strokeDasharray={i === main ? undefined : "5 5"}
              strokeLinejoin="round"
              strokeLinecap="round"
              fill="none"
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </svg>
        {active < end && (
          <div className="crosshair" style={{ left: x(active) + "%" }} />
        )}
        {paths.map((s, i) => (
          <i
            className="point"
            key={s.name}
            style={{
              left: x(active) + "%",
              top: y(s.values[active]) + "%",
              background: tone(i),
            }}
          />
        ))}
        {Array.from(
          new Set(
            Array.from({ length: 5 }, (_, i) => Math.round((end * i) / 4)),
          ),
        ).map((i) => (
          <span className="plot-year" key={i} style={{ left: x(i) + "%" }}>
            {i === 0 ? "Start" : label(i).slice(-4)}
          </span>
        ))}
        <input
          aria-label="Inspect projection year"
          aria-valuetext={
            label(active) +
            " " +
            paths.map((s) => s.name + " " + fmt(s.values[active])).join(", ")
          }
          type="range"
          min="0"
          max={end}
          step="1"
          value={active}
          onChange={(e) => select(+e.currentTarget.value)}
          onPointerMove={(e) => {
            if (e.pointerType !== "mouse") return;
            const rect = e.currentTarget.getBoundingClientRect();
            select(
              Math.min(
                end,
                Math.max(
                  0,
                  Math.round(((e.clientX - rect.left) * end) / rect.width),
                ),
              ),
            );
          }}
          onPointerLeave={(e) => {
            if (e.pointerType === "mouse") select(null);
          }}
          onBlur={() => select(null)}
        />
      </div>
      <div className="balance-parts">
        <span>
          Starting balance<b>{fmt(p.invested)}</b>
        </span>
        <span>
          Deposits<b>{fmt(deposits)}</b>
        </span>
        <span>
          Growth<b>{fmt(growth)}</b>
        </span>
      </div>
      <div className="plot-legend">
        {order.map((i) => (
          <span key={i}>
            <i
              style={{
                color: tone(i),
                borderStyle: i === main ? "solid" : "dashed",
              }}
            />
            {paths[i].name === "Budget"
              ? "Current plan"
              : paths[i].name === "Required"
                ? "Target path"
                : "Preview"}{" "}
            <b>{fmt(paths[i].values[active])}</b>
          </span>
        ))}
      </div>
      <details>
        <summary>Annual values</summary>
        <p>
          Target balance {fmt(r.target)} by {month(r.end)}. Values are
          estimates.
        </p>
        <Grid
          head={["Date", ...paths.map((s) => s.name)]}
          rows={r.path.map((_, i) => [
            label(i),
            ...paths.map((s) => fmt(s.values[i])),
          ])}
        />
      </details>
    </section>
  );
}
export function Allocation({
  income,
  surplus,
  gap,
  required,
  currency,
  go,
}: {
  income: number;
  surplus: number;
  gap: number;
  required: number;
  currency: string;
  go: (i: number) => void;
}) {
  const [ratios, setRatios] = useState(false);
  const rows = [
    {
      name: "Expenses",
      value: Math.min(income, income - surplus),
      color: "var(--jade)",
    },
    {
      name: "Savings",
      value: Math.max(0, Math.min(surplus, required)),
      color: "var(--violet)",
    },
    {
      name: "Unallocated",
      value: Math.max(0, -gap),
      color: "var(--apricot)",
    },
  ];
  const total = rows.reduce((v, item) => v + item.value, 0);
  return (
    <section className="surface monthly" aria-label="Monthly allocation">
      <div className="panel-heading">
        <h3>Monthly budget</h3>
        <button aria-label="Open spending" onClick={() => go(14)}>
          <ArrowUpRight size={19} />
        </button>
      </div>
      <div className="budget-wheel">
        <svg viewBox="0 0 120 120" aria-hidden="true">
          <circle
            cx="60"
            cy="60"
            r="52"
            stroke="var(--wash)"
            strokeWidth="12"
            fill="none"
          />
          {rows.map(({ name, color, value }, i) => {
            if (!value || !total) return null;
            const length = (value * 100) / total;
            const inset = value === total ? 0 : Math.min(0.58, length / 4);
            const offset =
              (100 *
                rows.slice(0, i).reduce((sum, item) => sum + item.value, 0)) /
              total;
            return (
              <circle
                key={name}
                cx="60"
                cy="60"
                r="52"
                pathLength="100"
                stroke={color}
                strokeWidth="12"
                fill="none"
                transform="rotate(-90 60 60)"
                strokeDasharray={length - inset * 2 + " 100"}
                strokeDashoffset={-offset - inset}
              />
            );
          })}
        </svg>
        <div>
          <strong>{income ? pct(surplus / income) : "—"}</strong>Savings rate
        </div>
      </div>
      <div className="panel-heading mini">
        <span>Take-home {fmt(income)}</span>
        <div className="switch">
          <button
            aria-pressed={!ratios || !income}
            onClick={() => setRatios(false)}
          >
            {currency}
          </button>
          <button
            aria-label="Percent of income"
            disabled={!income}
            aria-pressed={ratios && !!income}
            onClick={() => setRatios(true)}
          >
            %
          </button>
        </div>
      </div>
      <div className="allocation-rows">
        {rows
          .filter((x) => x.value || x.name !== "Unallocated")
          .map(({ name, value, color }) => (
            <div key={name}>
              <span style={{ background: color }} />
              {name}
              <b>{ratios && income ? pct(value / income) : fmt(value)}</b>
            </div>
          ))}
      </div>
      {gap > 0 && <p className="up-spend">{fmt(gap)} more needed per month</p>}
      <button className="open-budget" onClick={() => go(14)}>
        View spending <ArrowRight size={15} />
      </button>
    </section>
  );
}
