"use client";
import { useState, useMemo, useId } from "react";
import { BriefcaseBusiness, CalendarDays, Clock3, ReceiptText, ChevronLeft, ChevronRight, Search, ArrowRight, X } from "lucide-react";
import { cents, decimal } from "@/lib/goal-plan";
import { recurring } from "@/lib/timeline";
import { spendingPace } from "@/lib/activity";
import type { Sheet } from "@/lib/statement";
import { categoryStyle } from "./budget-map";
import { fmt, pct } from "./instruments";
const money = (n: bigint) => fmt(decimal(n));
const monthName = (key: string, full = false) =>
  new Date(key + "-01T12:00Z").toLocaleDateString("en-CA", {
    timeZone: "UTC",
    month: full ? "long" : "short",
    year: full ? "numeric" : undefined,
  });
const small = new Intl.NumberFormat("en-CA", {
  notation: "compact",
  maximumFractionDigits: 1,
});
type Pace = ReturnType<typeof spendingPace>;
function Trend({
  data,
  month,
  category,
}: {
  data: Pace;
  month: string;
  category: string;
}) {
  const { now, before, prior, days } = data;
  const [hover, point] = useState<number | null>(null);
  const day = hover === null ? days : Math.min(hover, days);
  const id = useId().replaceAll(":", "");
  const current = now.totals[day],
    then = before.totals[day],
    delta = current - then;
  const peak = Math.max(
    1,
    Number(now.totals[days]) / 100,
    Number(before.totals[days]) / 100,
  );
  const step = 10 ** Math.floor(Math.log10(peak / 4));
  const unit = Math.ceil(peak / 4 / step) * step;
  const x = (i: number) => (100 * i) / days,
    y = (v: bigint) => 100 - Number(v) / (4 * unit);
  const line = (values: bigint[]) =>
    values.reduce(
      (s, v, i) => (i ? s + " H" + x(i) + " V" + y(v) : s),
      "M0 100",
    );
  const previous = !!before.posted && day > 0;
  const label = monthName(month) + " " + day;
  return (
    <>
      <div className="projection-total">{money(current)}</div>
      <div className="projection-sub">
        {previous ? (
          <>
            <strong className={delta > 0n ? "up-spend" : "down-spend"}>
              {delta === 0n
                ? "Unchanged"
                : money(delta < 0n ? -delta : delta) +
                  (delta > 0n ? " more" : " less")}
              {then !== 0n && delta !== 0n
                ? " (" + pct(Math.abs(Number(delta)) / Number(then)) + ")"
                : ""}
            </strong>{" "}
            vs. {monthName(prior)} 1–
            {Math.min(
              day,
              new Date(
                Date.parse(month + "-01T00:00Z") - 86400000,
              ).getUTCDate(),
            )}
          </>
        ) : day ? (
          "No matching activity last month"
        ) : (
          "Start of month"
        )}
      </div>
      <div className="plot-box">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="plot-guide" style={{ top: i * 25 + "%" }}>
            <span>{"$" + small.format(unit * (4 - i))}</span>
          </div>
        ))}
        <svg
          aria-hidden="true"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
        >
          <defs>
            <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
              <stop stopColor="var(--jade)" stopOpacity=".17" />
              <stop offset="1" stopColor="var(--jade)" stopOpacity=".015" />
            </linearGradient>
          </defs>
          <path d={line(now.totals) + " V100 Z"} fill={"url(#" + id + ")"} />
          {previous && (
            <path
              d={line(before.totals)}
              fill="none"
              stroke="var(--slate)"
              vectorEffect="non-scaling-stroke"
              strokeWidth="2"
              strokeDasharray="5 4"
            />
          )}
          <path
            d={line(now.totals)}
            fill="none"
            stroke="var(--jade)"
            strokeWidth="2.6"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        {[
          ...new Set([
            0,
            ...[0.25, 0.5, 0.75].map((f) => Math.round(days * f)),
            days,
          ]),
        ].map((i) => (
          <span key={i} className="plot-year" style={{ left: x(i) + "%" }}>
            {i || "Start"}
          </span>
        ))}
        {hover !== null && (
          <span className="crosshair" style={{ left: x(day) + "%" }} />
        )}
        {previous && (
          <span
            className="point"
            style={{
              background: "var(--slate)",
              left: x(day) + "%",
              top: y(then) + "%",
            }}
          />
        )}
        <span
          className="point"
          style={{
            background: "var(--jade)",
            left: x(day) + "%",
            top: y(current) + "%",
          }}
        />
        <input
          type="range"
          aria-label={(category || "Posted spending") + " by day"}
          min={0}
          max={days}
          value={day}
          aria-valuetext={(day ? label : "Start") + " " + money(current)}
          onChange={(e) => point(Number(e.target.value))}
          onPointerMove={(e) => {
            if (e.pointerType === "mouse") {
              const rect = e.currentTarget.getBoundingClientRect();
              point(
                Math.max(
                  0,
                  Math.min(
                    days,
                    Math.round((days * (e.clientX - rect.left)) / rect.width),
                  ),
                ),
              );
            }
          }}
          onPointerLeave={(e) => {
            if (e.pointerType === "mouse") point(null);
          }}
          onBlur={() => point(null)}
        />
      </div>
      <div className="plot-legend">
        <span>
          <i style={{ color: "var(--jade)", borderStyle: "solid" }} />
          {day ? label : "Start"} <b>{money(current)}</b>
        </span>
        {previous && (
          <span>
            <i style={{ color: "var(--slate)", borderStyle: "dashed" }} />
            {monthName(prior)} <b>{money(then)}</b>
          </span>
        )}
      </div>
    </>
  );
}
export function Activity({
  sheet,
  go,
  bank,
}: {
  sheet: Sheet | null;
  go: (n: number) => void;
  bank: boolean;
}) {
  const [selected, pick] = useState("");
  const months = sheet?.months.map((m) => m.month) ?? [];
  const index = months.includes(selected)
    ? months.indexOf(selected)
    : months.length - 1;
  if (!sheet || index < 0)
    return (
      <section className="surface">
        <h3>No posted activity to show</h3>
        <p>
          {bank
            ? "Review the linked ledger in Bank sync."
            : "Import a statement or check the rows and limits in Spending."}
        </p>
        <button onClick={() => go(bank ? 16 : 14)}>
          {bank ? "Bank sync" : "Open Spending"}
        </button>
      </section>
    );
  return (
    <Monthly
      key={months[index]}
      sheet={sheet}
      month={months[index]}
      earlier={months[index - 1]}
      later={months[index + 1]}
      pick={pick}
      go={go}
      bank={bank}
    />
  );
}
function Monthly({
  sheet,
  month,
  earlier,
  later,
  pick,
  go,
  bank,
}: {
  sheet: Sheet;
  month: string;
  earlier?: string;
  later?: string;
  pick: (m: string) => void;
  go: (n: number) => void;
  bank: boolean;
}) {
  const [focus, choose] = useState(""),
    [search, query] = useState(""),
    [limit, more] = useState(6),
    [all, expand] = useState(false);
  const total = useMemo(() => spendingPace(sheet, month), [sheet, month]);
  const category = total.now.categories.has(focus) ? focus : "";
  const data = useMemo(
    () => (category ? spendingPace(sheet, month, category) : total),
    [category, total, sheet, month],
  );
  const bills = useMemo(
    () =>
      recurring(sheet.rows.slice(0, 100), sheet.rows[0].date).sort((a, b) =>
        a.date.localeCompare(b.date),
      ),
    [sheet],
  );
  const spent = total.now.totals[total.days],
    income = total.now.income;
  const pendingTotal = total.pending.reduce((a, r) => a - cents(r.amount), 0n);
  const matches = data.purchases.filter((row) =>
    [row.description, row.category_id, row.account_id].some((field) =>
      field.toLowerCase().includes(search.trim().toLowerCase()),
    ),
  );
  const change = (key: string) => {
    choose(key);
    more(6);
    query("");
  };
  return (
    <>
      <section className="overview-grid statement-summary" aria-label="Statement summary, all categories">
        <div className="net-banner" style={{
          backgroundImage:"linear-gradient(90deg, #071d43ef, #071d4375 55%, transparent), url('/alpine.webp')"
        }}>
          <h2>Net cash flow</h2>
          <strong>{money(income - spent)}</strong>
          <span>{total.now.posted} posted {total.now.posted === 1 ? "transaction" : "transactions"}</span>
          <span><CalendarDays aria-hidden size={16} />{monthName(month, true)}</span>
        </div>
        <dl className="summary-totals">
          <div>
            <dt><BriefcaseBusiness aria-hidden size={18} />Money in</dt>
            <dd>{money(income)}</dd>
          </div>
          <div>
            <dt><ReceiptText aria-hidden size={18} />Money out</dt>
            <dd>{money(spent)}</dd>
          </div>
          <div>
            <dt><Clock3 aria-hidden size={18} />Pending debits</dt>
            <dd>{money(pendingTotal)}</dd>
          </div>
        </dl>
      </section>
      <div className="overview-grid activity-grid">
        <section className="surface projection">
          <div className="panel-heading">
            <h3>{category || "Posted spending"}</h3>
            <div className="period-nav">
              <button
                aria-label="Previous statement month"
                disabled={!earlier}
                onClick={() => earlier && pick(earlier)}
              >
                <ChevronLeft size={16} />
              </button>
              {monthName(month, true)}
              <button
                aria-label="Next statement month"
                disabled={!later}
                onClick={() => later && pick(later)}
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </div>
          <Trend key={category} data={data} month={month} category={category} />
        </section>
        <section className="surface categories">
          <div className="panel-heading">
            <h3>Where it went</h3>
            {category && (
              <button onClick={() => change("")}>
                All spending <X size={13} />
              </button>
            )}
          </div>
          {total.categories.length === 0 && (
            <p>No posted purchases in this month.</p>
          )}
          {total.categories
            .slice(0, all ? undefined : 6)
            .map(([name, amount]) => {
              const { Icon, tone } = categoryStyle(name);
              return (
                <button
                  key={name}
                  className="category-line"
                  aria-pressed={category === name}
                  onClick={() => change(category === name ? "" : name)}
                >
                  <span
                    className="activity-icon"
                    style={{
                      background:
                        "color-mix(in srgb," + tone + " 19%,var(--mx-bg))",
                    }}
                  >
                    <Icon size={17} />
                  </span>
                  <span>
                    {name}
                    <span className="activity-bar">
                      <i
                        style={{
                          width: (100 * Number(amount)) / Number(spent) + "%",
                          background: tone,
                        }}
                      />
                    </span>
                  </span>
                  <b>{money(amount)}</b>
                </button>
              );
            })}
          {total.categories.length > 6 && (
            <button className="open-budget" onClick={() => expand(!all)}>
              {all ? "Show fewer" : "All categories"}
            </button>
          )}
          <button className="open-budget" onClick={() => go(bank ? 16 : 14)}>
            {bank ? "Review bank activity" : "Review budget limits"}{" "}
            <ArrowRight size={15} />
          </button>
        </section>
      </div>
      <div className="overview-grid activity-bottom">
        <section className="surface purchases">
          <div className="panel-heading">
            <h3>{category || "Recent"} purchases</h3>
            <label>
              <Search size={15} />
              <input
                type="search"
                aria-label="Search purchases"
                name="purchase"
                autoComplete="off"
                placeholder="Search purchases…"
                value={search}
                onChange={(e) => {
                  query(e.target.value);
                  more(6);
                }}
              />
            </label>
          </div>
          {matches.slice(0, limit).map((row) => {
            const name = category || row.split[0].name;
            const { Icon, tone } = categoryStyle(name);
            const value = row.split.reduce(
              (sum, x) =>
                !category || x.name === category ? sum + x.amount : sum,
              0n,
            );
            return (
              <details key={row.id}>
                <summary>
                  <span
                    className="activity-icon"
                    style={{
                      background:
                        "color-mix(in srgb," + tone + " 19%,var(--mx-bg))",
                    }}
                  >
                    <Icon size={17} />
                  </span>
                  <span>
                    {row.description}
                    <small>
                      {monthName(month)} {Number(row.date.slice(-2))} ·{" "}
                      {row.split.length > 1 ? "Split purchase" : name}
                    </small>
                  </span>
                  <b>{money(value)}</b>
                  <ChevronRight size={15} />
                </summary>
                <div>
                  {row.account_id} · {row.reason} · {money(-cents(row.amount))}{" "}
                  total
                  {row.split.map((s, i) => (
                    <div key={i}>
                      {s.name} · {money(s.amount)}
                    </div>
                  ))}
                </div>
              </details>
            );
          })}
          {!matches.length && (
            <p>
              {search
                ? "No purchases match this search."
                : "No purchases to show."}
            </p>
          )}
          {matches.length > limit && (
            <button className="open-budget" onClick={() => more(limit + 12)}>
              Show more purchases
            </button>
          )}
        </section>
        <section className="surface statement-flow">
          <h3>After pending purchases</h3>
          <p>All categories · {monthName(month)}</p>
          <div>
            Posted net <b>{money(income - spent)}</b>
          </div>
          <div>
            Pending debits <b>{money(pendingTotal)}</b>
          </div>
          <div>
            If all settle{" "}
            <b
              className={
                income - spent >= pendingTotal ? "down-spend" : "up-spend"
              }
            >
              {money(income - spent - pendingTotal)}
            </b>
          </div>
          <p>Holds can change. Only posted purchases count toward spending.</p>
          {total.pending.length > 0 && (
            <details>
              <summary>{money(pendingTotal)} pending</summary>
              {total.pending.map((r) => (
                <div key={r.id}>
                  {r.description} · {money(-cents(r.amount))}
                </div>
              ))}
            </details>
          )}
        </section>
      </div>
      {!later && bills.length > 0 && (
        <section className="surface bill-list">
          <div className="panel-heading">
            <h3>Likely recurring bills</h3>
            <button className="open-budget" onClick={() => go(2)}>
              Cash calendar <ArrowRight size={15} />
            </button>
          </div>
          <p>
            Estimates from the last three similar charges at each merchant.
            Nothing is scheduled automatically.
          </p>
          {bills.map((b) => (
            <details key={b.id}>
              <summary>
                <b>{b.name}</b>
                <span>
                  {b.every} · {b.date}
                </span>
                <strong>{fmt(-Number(b.amount))}</strong>
              </summary>
              <p>
                Last posted {b.last} ·{" "}
                {b.low === b.high
                  ? "Same amount each time"
                  : "Recent amounts from " + fmt(b.low) + " to " + fmt(b.high)}
                . Confirm the next date with the merchant.
              </p>
            </details>
          ))}
        </section>
      )}
    </>
  );
}
