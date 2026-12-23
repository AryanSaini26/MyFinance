"use client";
import { performanceStatement } from "@/lib/close";
import { FxReplay } from "./cloud";
import { useMemo, useState } from "react";
import {
  bars,
  fixture,
  labStudy,
  payoff,
  settlement,
  holdings,
  type Strategy,
} from "@/lib/market";
import {
  attempt,
  download,
  Field,
  FileInput,
  fmt,
  pct,
  Grid,
  Metrics,
  Plot,
} from "./instruments";
const sampleBook = [
  "2026-01-01,NORTH,BUY,20,100,5",
  "2026-02-03,NORTH,DIV,20,1",
  "2026-03-20,NORTH,SPLIT,2,0",
  "2026-04-02,NORTH,SELL,10,65,3",
  "2026-05-02,MAPLE,BUY,25,90,2",
  "2026-12-01,NORTH,MARK,30,71",
  "2026-12-01,MAPLE,MARK,25,83",
].join("\n");
const sampleMarks =
  "2027-01-31,26100,600\n2027-02-28,26300,600\n2027-03-31,27600,600";
function Returns() {
  const [start, setStart] = useState("25000"),
    [marks, setMarks] = useState(sampleMarks);
  const r = attempt(() => performanceStatement(start, marks));
  const demo = marks === sampleMarks && start === "25000";
  return (
    <section className="mx-panel">
      <h3>Returns after deposits and withdrawals</h3>
      <p>
        {demo ? "Fictional example · " : "Manual valuations · "}Separate from
        the holdings above. Use total account value including cash in a single
        currency. Record a valuation after each external flow. Enter deposits as
        positive and withdrawals as negative. Trades and reinvested dividends
        stay inside the account.
      </p>
      <label>
        Opening value
        <input
          inputMode="decimal"
          value={start}
          onChange={(e) => setStart(e.target.value)}
        />
      </label>
      <label>
        Valuation date, closing value, net external flow
        <textarea
          rows={4}
          value={marks}
          onChange={(e) => setMarks(e.target.value)}
        />
      </label>
      <FileInput set={setMarks} />
      <button
        onClick={() => {
          setStart("25000");
          setMarks(sampleMarks);
        }}
      >
        Restore return example
      </button>
      {r.ok ? (
        <>
          <Metrics
            rows={[
              ["Closing value", fmt(r.data.value)],
              ["Net deposits", fmt(r.data.flow)],
              ["Investment gain", fmt(r.data.gain)],
              ["Time-weighted return", r.data.returnPct.toFixed(2) + "%"],
            ]}
          />
          <Grid
            head={["Date", "Value", "Flow", "Gain", "Cumulative return"]}
            rows={r.data.path.map((x) => [
              x.day,
              fmt(x.value),
              fmt(x.flow),
              fmt(x.gain),
              x.returnPct.toFixed(2) + "%",
            ])}
          />
          <p>
            Each external flow is assumed to occur at the period close. Returns
            are linked across periods and are not annualized. Use a new series
            if the account reaches zero.
          </p>
          <button
            onClick={() =>
              download("returns.json", { opening: start, ...r.data })
            }
          >
            Export returns
          </button>
        </>
      ) : (
        <p role="alert">{r.message}</p>
      )}
    </section>
  );
}
export function Portfolio({ apply }: { apply: (v: string) => void }) {
  const [csv, set] = useState(sampleBook),
    result = attempt(() => holdings(csv));
  const rows = result.ok ? result.data : [];
  const total = (k: "value" | "basis" | "gain" | "income" | "realized") =>
    rows.reduce((s, x) => s + Number(x[k]), 0);
  return (
    <>
      <h2>Portfolio ledger</h2>
      <p>
        {csv === sampleBook ? "Fictional holdings" : "Manual statement"} ·
        Fractional shares · One currency · Average book cost
      </p>
      {result.ok ? (
        <>
          <Metrics
            rows={[
              ["Market value", fmt(total("value"))],
              ["Open gain", fmt(total("gain"))],
              ["Realized", fmt(total("realized"))],
              ["Dividends", fmt(total("income"))],
            ]}
          />
          <div className="mx-panel">
            <h3>Allocation</h3>
            <div className="mx-bar">
              {rows.map((x, i) => (
                <i
                  key={x.symbol}
                  style={{
                    width: pct(Number(x.value) / (total("value") || 1)),
                    background: "hsl(" + ((160 + i * 71) % 360) + " 62% 67%)",
                  }}
                />
              ))}
            </div>
            <Grid
              head={[
                "Asset",
                "Weight",
                "Units",
                "Cost",
                "Value",
                "Open P&L",
                "Realized",
                "Income",
              ]}
              rows={rows.map((x) => [
                x.symbol,
                pct(Number(x.value) / (total("value") || 1)),
                x.units,
                fmt(x.basis),
                fmt(x.value),
                fmt(x.gain),
                fmt(x.realized),
                fmt(x.income),
              ])}
            />
            <div className="mx-row">
              <button
                className="mx-go"
                disabled={total("value") > 999999999999}
                onClick={() => apply(total("value").toFixed(2))}
              >
                Use value as starting investments
              </button>
              <button onClick={() => download("positions.json", rows)}>
                Export holdings
              </button>
            </div>
            <p>
              Replaces the planning balance. Exclude earmarked assets. Cash, FX
              and tax adjustments are excluded.
            </p>
          </div>
        </>
      ) : (
        <p role="alert">{result.message}</p>
      )}
      <div className="mx-panel">
        <h3>Statement import</h3>
        <p>
          One row per event, in date order, without a header. Use date, ticker,
          BUY / SELL / DIV / SPLIT / MARK, units, price per share and optional
          fee. Use up to six decimal places for shares. For splits use a whole
          multiplier and zero price. MARK must match final units.
        </p>
        <textarea
          aria-label="Holdings CSV"
          value={csv}
          onChange={(e) => set(e.target.value)}
          rows={8}
        />
        <FileInput set={set} />
        <button onClick={() => set(sampleBook)}>Restore example</button>
      </div>
      <Returns />
    </>
  );
}
function RunSummary({
  mode,
  study,
}: {
  mode: Strategy;
  study: ReturnType<typeof labStudy>;
}) {
  const {
    a,
    scenarios: [base],
  } = study;
  const gaps = a.values.map((v, i) => v - study.b.values[i]);
  const extent = Math.max(0.01, ...gaps.map(Math.abs)),
    count = Math.min(45, gaps.length),
    width = 360 / count;
  return (
    <section className="mx-run">
      <div>
        <small>HYPOTHETICAL · NEXT OPEN</small>
        <h3>
          {mode} returned {pct(base.change)}.
        </h3>
        <p>
          Buy &amp; hold returned {pct(base.hold)}.{" "}
          {Math.abs(base.gap) < 0.0005
            ? "The two finished level to one decimal place."
            : mode +
              (base.gap > 0 ? " led by " : " trailed by ") +
              (Math.abs(base.gap) * 100).toFixed(1) +
              " percentage points."}
        </p>
        <p>
          {a.worst
            ? "The largest drop was " +
              pct(a.drawdown) +
              " on " +
              a.worst.trough +
              (a.worst.recovery
                ? ". The account recovered on " + a.worst.recovery + "."
                : " and the account ended below its prior peak.")
            : "There was no decline from a previous peak."}
        </p>
      </div>
      <div className="bm-spread">
        <svg viewBox="0 0 360 112" aria-hidden="true">
          <path d="M0 56H360" stroke="currentColor" />
          {Array.from({ length: count }, (_, i) => {
            const v = gaps[Math.round((i * (gaps.length - 1)) / (count - 1))],
              h = (50 * Math.abs(v)) / extent;
            return (
              <rect
                key={i}
                x={i * width + 1}
                width={width - 2}
                y={v < 0 ? 56 : 56 - h}
                height={h}
                rx={1.5}
                fill={v < 0 ? "#f0af75" : "var(--mx-mint)"}
              />
            );
          })}
        </svg>
        <small>Gap to buy &amp; hold · above or below zero</small>
      </div>
    </section>
  );
}
export function Lab({ initial }: { initial?: import("./markets").Replay }) {
  const [mode, choose] = useState<Strategy>("Trend"),
    [csv, load] = useState(initial?.text ?? ""),
    [view, setView] = useState<"values" | "declines" | "exposure">("values"),
    [journal, note] = useState("");
  const [v, set] = useState({
    fast: 12,
    slow: 36,
    capital: 10000,
    fee: 1,
    bps: 5,
  });
  const field = (k: keyof typeof v, label: string, max: number, step = 1) => (
    <Field
      label={label}
      value={v[k]}
      set={(n) => set({ ...v, [k]: n })}
      max={max}
      step={step}
    />
  );
  const result = useMemo(
    () => attempt(() => labStudy(csv ? bars(csv) : fixture(), mode, v)),
    [csv, mode, v],
  );
  const x = result.ok ? result.data : null;
  return (
    <>
      <h2>Strategy lab</h2>
      <FxReplay apply={load} />
      <p>
        Practice account ·{" "}
        {csv
          ? csv === initial?.text
            ? initial.title
            : "Imported bars · Check source and adjustments"
          : "Synthetic series · 360 bars"}{" "}
        · Long only
      </p>
      {x && <RunSummary mode={mode} study={x} />}
      <div className="mx-split">
        <aside className="mx-panel">
          <h3>Trading rule</h3>
          <div className="mx-choice">
            {(["Trend", "Reversal", "Momentum"] as const).map((s) => (
              <button
                key={s}
                aria-pressed={mode === s}
                onClick={() => choose(s)}
              >
                {s}
              </button>
            ))}
          </div>
          <p>
            {mode === "Trend"
              ? "Hold while the fast moving average exceeds the slow average."
              : mode === "Reversal"
                ? "Hold while price is below the slow moving average."
                : "Hold while price exceeds the first close in the slow window."}
          </p>
          <div className="mx-fields">
            {mode === "Trend" && field("fast", "Fast bars", 1000)}
            {field("slow", "Slow bars", 2000)}
            {field("capital", "Cash", 10000000)}
            {field("fee", "Fee per fill", 1000, 0.01)}
            {field("bps", "Slippage (bps)", 1000)}
          </div>
          <details>
            <summary>Import prices</summary>
            <p>
              Ascending date,open,close. Up to 5,000 rows, consistent currency
              and split adjustments. All rows stay in this tab.
            </p>
            <FileInput set={load} />
            <textarea
              aria-label="Price bars"
              rows={4}
              value={csv}
              onChange={(e) => load(e.target.value)}
            />
            <button onClick={() => load("")}>Use synthetic prices</button>
          </details>
        </aside>
        <div className="mx-panel">
          {x ? (
            <>
              <div className="mx-row">
                <h3>Strategy vs. buy &amp; hold</h3>
                <small>
                  {x.data.length} bars · {x.a.trades.length} fills
                </small>
              </div>
              <Metrics
                rows={[
                  ["Return", pct(x.a.profit / v.capital)],
                  ["Buy & hold", pct(x.b.profit / v.capital)],
                  ["Drawdown", pct(-x.a.drawdown)],
                  ["Fees + slippage", fmt(x.a.costs)],
                ]}
              />
              <div
                className="mx-choice"
                role="group"
                aria-label="Compare performance"
              >
                {(["values", "declines", "exposure"] as const).map((k) => (
                  <button
                    key={k}
                    aria-pressed={view === k}
                    onClick={() => setView(k)}
                  >
                    {
                      {
                        values: "Equity",
                        declines: "Drawdown",
                        exposure: "Exposure",
                      }[k]
                    }
                  </button>
                ))}
              </div>
              <Plot
                key={view}
                format={view === "values" ? fmt : pct}
                series={[
                  { name: mode, values: x.a[view] },
                  { name: "Buy & hold", values: x.b[view] },
                ]}
                labels={x.data.map((b) => b.day)}
              />
              {view === "declines" && (
                <p>
                  Each line tracks the drop from its own highest closing value,
                  including opening cash. Zero means a peak.
                </p>
              )}
              {view === "exposure" && (
                <p>
                  Share value as a percentage of equity at each close. Time
                  invested counts closes with shares after the warm-up.
                </p>
              )}
              <p>
                Signals use the close. Orders fill at the next open with
                identical fees, slippage and warm-up for both strategies. Whole
                shares, no borrowing, dividends or final liquidation.
              </p>
            </>
          ) : (
            <p role="alert">{!result.ok && result.message}</p>
          )}
        </div>
      </div>
      {x && (
        <div className="mx-panel">
          <h3>How sensitive is the result?</h3>
          <Grid
            head={[
              "Scenario",
              "First eligible open",
              "Last close",
              "Slippage",
              mode,
              "Buy & hold",
              "Gap",
              "Worst drop",
              "Fills",
            ]}
            rows={x.scenarios.map((r) => [
              r.title,
              r.start,
              r.end,
              r.bps + " bps",
              pct(r.change),
              pct(r.hold),
              (r.gap * 100).toFixed(2) + " pp",
              pct(-r.drawdown),
              String(r.fills),
            ])}
          />
          <p>
            Both runs use the same starting cash, fees and trading dates. The
            gap is measured in percentage points.{" "}
            {v.bps === 1000
              ? "Slippage is already at the model limit."
              : "The higher-cost run adds up to 10 basis points of slippage per fill."}{" "}
            {x.scenarios.some((r) => r.title === "Last 30%")
              ? "Each split starts in cash with the preceding " +
                v.slow +
                " bars for signals. These are slices of the same history, so they cannot establish future performance."
              : "Use a shorter slow window or more prices to compare periods."}
          </p>
          <h3>Worst decline and recovery</h3>
          <Grid
            head={[
              "Rule",
              "Invested time",
              "Peak",
              "Low",
              "Drawdown",
              "Recovered",
              "Bars since peak*",
            ]}
            rows={[x.a, x.b].map((r, i) => [
              i === 0 ? mode : "Buy & hold",
              pct(r.investedFraction),
              r.worst?.peak ?? "—",
              r.worst?.trough ?? "—",
              pct(-r.drawdown),
              r.worst ? (r.worst.recovery ?? "Still below peak") : "No decline",
              String(r.worst?.barsSincePeak ?? 0),
            ])}
          />
          <p>
            * From the peak to its first recovery or the last bar if
            unrecovered. Invested time excludes the first {v.slow} bars.
          </p>
          <h3>Execution journal</h3>
          <p>
            {x.a.shares} shares still open · {fmt(x.a.cash)} cash ·{" "}
            {fmt(x.a.profit - x.b.profit)} versus benchmark
          </p>
          <Grid
            head={[
              "Signal close",
              "Next open",
              "Order",
              "Shares",
              "Fill",
              "Cash left",
            ]}
            rows={x.a.trades.map((t) => [
              t.signal,
              t.day,
              t.side,
              t.qty,
              fmt(t.price),
              fmt(t.cash),
            ])}
          />
          {!x.a.trades.length && <p>No executable signal in this window.</p>}
          <details>
            <summary>Daily account values</summary>
            <Grid
              head={["Date", "Open", "Close", mode, "Hold"]}
              rows={x.data.map((b, i) => [
                b.day,
                fmt(b.open),
                fmt(b.close),
                fmt(x.a.values[i]),
                fmt(x.b.values[i]),
              ])}
            />
          </details>
          <textarea
            aria-label="Research note"
            placeholder="What would invalidate this strategy?"
            rows={2}
            value={journal}
            onChange={(e) => note(e.target.value)}
          />
          <button
            onClick={() =>
              download("backtest.json", {
                model: "next-open-v2",
                source: csv ? "import" : "synthetic",
                mode,
                ...v,
                journal,
                ...x,
              })
            }
          >
            Export run and journal
          </button>
        </div>
      )}
    </>
  );
}
export function Options({ initial }: { initial?: import("./markets").Ticket }) {
  const [call, type] = useState(initial ? initial.c.side === "call" : true),
    [long, side] = useState(initial?.long ?? true);
  const [v, set] = useState({
    strike: initial?.c.strike ?? 100,
    premium: (initial?.long ? initial.c.ask : initial?.c.bid) ?? 4,
    end: initial?.c.underlying ?? 112,
    contracts: initial?.qty ?? 1,
    fee: initial?.fee ?? 1,
  });
  const field = (k: keyof typeof v, label: string) => (
    <Field
      label={label}
      value={v[k]}
      set={(n) => set({ ...v, [k]: n })}
      min={k === "contracts" ? 1 : 0}
      max={k === "contracts" ? 1000 : 100000}
      step={k === "contracts" ? 1 : 0.01}
    />
  );
  const calc = (price: number) =>
    payoff(call, long, v.strike, v.premium, price, v.contracts, v.fee);
  const prices = Array.from(
    { length: 61 },
    (_, i) => (Math.max(1, v.strike * 1.6, v.end * 1.2) * i) / 60,
  );
  const cost = v.premium + ((long ? 1 : -1) * v.fee) / (100 * v.contracts);
  const [funds, cash] = useState(10000),
    [shares, own] = useState(0);
  const delivery = settlement(
    call,
    long,
    v.strike,
    v.end,
    v.contracts,
    funds,
    shares,
  );
  const be = v.strike + (call ? 1 : -1) * cost;
  return (
    <>
      <h2>Options at expiry</h2>
      {initial && (
        <p>
          Started from {initial.c.code} · {initial.c.at.slice(0, 10)} · USD{" "}
          {initial.long ? "ask" : "bid"} · Editable assumptions. Switching sides
          keeps the entered premium.
        </p>
      )}
      <p>
        Hypothetical payoff · 100 shares per contract · No orders or margin
        account
      </p>
      <div className="mx-split">
        <div className="mx-panel">
          <div className="mx-choice">
            <button aria-pressed={long} onClick={() => side(true)}>
              Buy
            </button>
            <button aria-pressed={!long} onClick={() => side(false)}>
              Write
            </button>
            <button aria-pressed={call} onClick={() => type(true)}>
              Call
            </button>
            <button aria-pressed={!call} onClick={() => type(false)}>
              Put
            </button>
          </div>
          <div className="mx-fields">
            {field("strike", "Strike")}
            {field("premium", "Premium / share")}
            {field("end", "Final price")}
            {field("contracts", "Contracts")}
            {field("fee", "Total fees")}
          </div>
          <p>
            The option P&L excludes stock gains, early assignment, time value
            and liquidity. Writing uncovered calls can produce unlimited losses.
          </p>
          <h3>
            {long
              ? "Exercise check"
              : call
                ? "Covered call check"
                : "Cash-secured put check"}
          </h3>
          <div className="mx-fields">
            {call === long ? (
              <Field
                label="Cash after fees and premium"
                value={funds}
                set={cash}
                min={0}
                max={1000000000}
              />
            ) : (
              <Field
                label="Available shares"
                value={shares}
                set={own}
                min={0}
                step={1}
                max={100000}
              />
            )}
          </div>
          <p>
            {delivery.stock ? delivery.stock + " shares" : fmt(delivery.cash)}{" "}
            required for physical delivery.{" "}
            {delivery.required
              ? delivery.required + " shares short."
              : delivery.shortfall
                ? fmt(delivery.shortfall) + " short."
                : "Fully covered in this example."}
          </p>
          <p>
            <b>
              {!delivery.active
                ? "Expires unexercised"
                : long
                  ? "Assumed exercise"
                  : "Assumed assignment"}
            </b>{" "}
            · {delivery.units > 0 ? "+" : ""}
            {delivery.units} shares · {fmt(delivery.amount)} cash.
          </p>
          <small>
            Illustration assumes physical settlement only when strictly in the
            money, even if you lack the funds or shares. Actual outcomes depend
            on instructions and broker rules.
          </small>
        </div>
        <div className="mx-panel">
          <Metrics
            rows={[
              ["Expiry P&L", fmt(calc(v.end))],
              ["Break-even", be < 0 || cost < 0 ? "None" : fmt(be)],
              [
                "Worst P&L",
                !long && call
                  ? "Unbounded"
                  : fmt(Math.min(calc(0), calc(v.strike))),
              ],
            ]}
          />
          <Plot
            labels={prices.map((x) => "Spot " + fmt(x))}
            series={[
              { name: "P&L", values: prices.map(calc) },
              { name: "Zero", values: prices.map(() => 0) },
            ]}
          />
          <details>
            <summary>Payoff table</summary>
            <Grid
              head={["Final price", "Profit or loss"]}
              rows={prices.map((x) => [fmt(x), fmt(calc(x))])}
            />
          </details>
        </div>
      </div>
    </>
  );
}
