"use client";
import { useState, useMemo } from "react";
import { CandleTape } from "./candle-tape";
import { hasRange } from "@/lib/execution";
import { bars, fixture, practice, type Ticket } from "@/lib/market";
import {
  attempt,
  download,
  fmt,
  Field,
  FileInput,
  Grid,
  Metrics,
  Plot,
} from "./instruments";
const gapExample = [
  "date,open,high,low,close",
  "2025-01-06,99,102,98,100",
  "2025-01-07,100,101,99,100",
  "2025-01-08,100,101,99,100",
  "2025-01-09,100,101,99,100",
  "2025-01-10,90,108,87,102",
].join("\n");

export default function Desk({
  initial: imported,
}: {
  initial?: import("./markets").Replay;
}) {
  const [orders, write] = useState<Ticket[]>([]),
    [csv, load] = useState(imported?.text ?? ""),
    [units, size] = useState(10),
    [note, journal] = useState(""),
    [initial, balance] = useState(10000),
    [fee, cost] = useState(1),
    [bps, slip] = useState(5),
    [contract, option] = useState(false),
    [kind, choose] = useState<NonNullable<Ticket["kind"]>>("Market"),
    [level, setLevel] = useState<number>(),
    [stop, setStop] = useState<number>(),
    [target, setTarget] = useState<number>(),
    [halfSpread, spread] = useState(0),
    [capacity, cap] = useState(0),
    [halt, pause] = useState(0),
    [page, setPage] = useState(0);
  const data = useMemo(
    () => attempt(() => (csv ? bars(csv) : fixture())),
    [csv],
  );
  const x = useMemo(
    () =>
      data.ok
        ? practice(data.data, orders, initial, fee, bps, contract ? 100 : 1, {
            halfSpread,
            capacity,
            halt,
          })
        : null,
    [data, orders, initial, fee, bps, contract, halfSpread, capacity, halt],
  );
  const ohlc = useMemo(() => data.ok && data.data.every(hasRange), [data]);
  const last = x?.current.close ?? 1;
  const orderType = ohlc ? kind : "Market";
  const marker = level ?? Math.max(0.01, Math.round(last * 100) / 100);
  const lower = stop ?? Math.max(0.01, Math.floor(last * 98) / 100);
  const upper = target ?? Math.min(1e7, Math.ceil(last * 104) / 100);
  const queue = (side: Ticket["side"], extra: Partial<Ticket> = {}) => {
    const intent =
      side === "Wait" || orderType === "Market"
        ? {}
        : { kind: orderType, trigger: marker };
    write([...orders, { side, units, note, ...intent, ...extra }]);
    setPage(0);
    setStop(undefined);
    setTarget(undefined);
    setLevel(undefined);
    journal("");
  };
  function resetInputs() {
    option(false);
    spread(0);
    cap(0);
    pause(0);
    choose("Market");
    setStop(undefined);
    setTarget(undefined);
    setLevel(undefined);
  }
  return (
    <>
      <h2>Paper desk</h2>
      <p><a href="/terminal/index.html" target="_blank" rel="noopener noreferrer">Open trading terminal ↗</a> · Live IEX quotes or synthetic replay. Orders stay on this device.</p>
      <p>
        Practice with one instrument ·{" "}
        {csv === gapExample
          ? "Synthetic gap drill"
          : csv
            ? csv === imported?.text
              ? imported.title
              : "Local price file"
            : "Synthetic prices"}{" "}
        · Only past bars are visible. Every decision advances one bar, including
        rejected orders.
      </p>
      <div className="mx-split">
        <div className="mx-panel">
          <h3>Order ticket</h3>
          <details open={!orders.length}>
            <summary>Account and price source</summary>
            <fieldset disabled={orders.length > 0} className="mx-fields">
              <Field
                label="Initial cash"
                value={initial}
                set={balance}
                min={1}
                step={1}
              />
              <Field label="Order fee" value={fee} set={cost} max={1000} />
              <Field
                label="Slippage (bps)"
                value={bps}
                set={slip}
                max={1000}
                step={1}
              />
              <FileInput
                set={(s) => {
                  load(s);
                  resetInputs();
                }}
              />
              {!csv && (
                <button
                  onClick={() => {
                    load(gapExample);
                    resetInputs();
                    size(10);
                    cost(1);
                    slip(0);
                    balance(10000);
                  }}
                >
                  Try gap drill
                </button>
              )}
              {csv && (
                <>
                  <label>
                    <input
                      type="checkbox"
                      checked={contract}
                      onChange={(e) => {
                        option(e.target.checked);
                        size(1);
                      }}
                    />{" "}
                    Contract premiums × 100
                  </label>
                  <button
                    onClick={() => {
                      load("");
                      resetInputs();
                    }}
                  >
                    Use example
                  </button>
                </>
              )}
            </fieldset>
            <p>
              CSV with date,open,high,low,close or date,open,close for one stock
              or one option series. For options use per-share premiums and stop
              before expiry. No assignment or automatic exercise.
            </p>
          </details>
          <details>
            <summary>
              Market conditions ·{" "}
              {capacity || halt || halfSpread ? "custom" : "standard"}
            </summary>
            <fieldset disabled={orders.length > 0} className="mx-fields">
              <Field
                label="Half-spread (bps)"
                value={halfSpread}
                set={spread}
                max={500}
                step={1}
              />
              <Field
                label="Fill limit per bar"
                value={capacity}
                set={cap}
                max={1000000}
                step={1}
              />
              <Field
                label="Halt on decision #"
                value={halt}
                set={pause}
                max={5000}
                step={1}
              />
            </fieldset>
            <p>
              Zero turns each condition off. Try a fill limit of 4 and buy 10.
              Single orders expire after one bar. A paired exit protects
              remaining units. A halt prevents fills for one decision.
              Historical closes still mark your holdings.
            </p>
          </details>
          {csv === gapExample && x && !capacity && !halt && !halfSpread && (
            <p>
              {x.remaining === 3
                ? "Buy 10 shares at the next open with the default settings."
                : x.remaining === 2 && x.units
                  ? "Under Protect position, arm both exits with the suggested levels."
                  : x.remaining === 1 && x.active
                    ? "Choose Next bar to test your bracket through an opening gap."
                    : !x.remaining && x.audit.at(-1)?.reason === "Stop at open"
                      ? "The opening gap crossed your stop. The sell used the opening price even though the session later recovered."
                      : "Restart the replay to try a different decision."}
            </p>
          )}
          {x && !ohlc && (
            <p>
              Only opening and closing prices are available. Add high and low
              columns for conditional orders.
            </p>
          )}
          {!x?.active && (
            <>
              {ohlc && (
                <div className="mx-row" role="group" aria-label="Order type">
                  {(["Market", "Limit", "Stop"] as const).map((v) => (
                    <button
                      key={v}
                      aria-pressed={orderType === v}
                      onClick={() => choose(v)}
                    >
                      {v}
                    </button>
                  ))}
                </div>
              )}
              {orderType !== "Market" && (
                <Field
                  label={orderType + " price"}
                  value={marker}
                  min={0.01}
                  set={setLevel}
                />
              )}
              <Field
                label={contract ? "Contracts" : "Shares"}
                value={units}
                min={1}
                max={1000000}
                set={size}
                step={1}
              />
            </>
          )}
          <textarea
            maxLength={400}
            rows={2}
            aria-label="Trade thesis"
            placeholder="Why this trade?"
            value={note}
            onChange={(e) => journal(e.target.value)}
          />
          {x?.active && (
            <p>
              Protecting all {x.units} units · Stop {fmt(x.active.stop)} ·
              Target {fmt(x.active.target)}
            </p>
          )}
          <div className="mx-row">
            {!x?.active && (
              <>
                <button
                  className="mx-go"
                  disabled={
                    !x?.remaining || (orderType === "Stop" && marker <= last)
                  }
                  onClick={() => queue("Buy")}
                >
                  {orderType === "Market"
                    ? "Buy next open"
                    : "Buy " + orderType.toLowerCase()}
                </button>
                <button
                  disabled={
                    !x?.remaining ||
                    !x.units ||
                    (orderType === "Stop" && marker >= last)
                  }
                  onClick={() => queue("Sell")}
                >
                  {orderType === "Market"
                    ? "Sell next open"
                    : "Sell " + orderType.toLowerCase()}
                </button>
              </>
            )}
            <button disabled={!x?.remaining} onClick={() => queue("Wait")}>
              Next bar
            </button>
            {x?.active && (
              <button
                disabled={!x.remaining}
                onClick={() => queue("Wait", { cancel: true })}
              >
                Cancel exits &amp; advance
              </button>
            )}
          </div>
          {ohlc && x && !x.active && x.units > 0 && x.remaining > 0 && (
            <details>
              <summary>Protect position · {x.units} units</summary>
              <div className="mx-fields">
                <Field
                  label="Stop loss"
                  value={lower}
                  set={setStop}
                  min={0.01}
                />
                <Field
                  label="Take profit"
                  value={upper}
                  set={setTarget}
                  min={0.01}
                />
              </div>
              <button
                className="mx-go"
                disabled={lower >= last || upper <= last}
                onClick={() =>
                  queue("Wait", { protect: { stop: lower, target: upper } })
                }
              >
                Arm exits &amp; advance
              </button>
              {lower >= last || upper <= last ? (
                <p role="alert">
                  Use a stop below and target above the latest close.
                </p>
              ) : (
                <p>
                  From this close ·{" "}
                  {fmt((last - lower) * x.units * (contract ? 100 : 1))} down to
                  stop
                  {" · "}
                  {fmt((upper - last) * x.units * (contract ? 100 : 1))} up to
                  target. Gaps and costs can increase losses.
                </p>
              )}
            </details>
          )}
          {orderType === "Stop" && !x?.active && (
            <p>Set a buy stop above the last close, or a sell stop below it.</p>
          )}
          <p>
            Long only · One bar for single orders. Paired exits stay active
            until a fill, cancellation or replay end.
          </p>
          <details>
            <summary>How fills work</summary>
            <p>
              Market orders fill at the next open. Limit orders can improve at
              the open and otherwise fill at the limit on touch. Stop orders
              become market orders at a touch or a gap through the stop.
            </p>
            <p>
              One exit cancels the other. The opening price has priority. If
              both levels trade within the same bar and the sequence is unknown,
              the stop wins. Prices round to cents, with half cents rounded up.
              The fee applies once per fill. Optional half-spread adds to
              slippage on both sides. A per-bar limit simulates scarce
              liquidity. Neither setting models exchange queue priority.
            </p>
          </details>
        </div>
        <div className="mx-panel">
          {x ? (
            <>
              <div className="mx-row">
                <h3>
                  {x.current.day} · {fmt(x.current.close)}
                </h3>
                <small>{x.remaining} bars left</small>
              </div>
              <Metrics
                rows={[
                  ["Cash", fmt(x.cash)],
                  ["Units", x.units],
                  ["Equity", fmt(x.equity)],
                  ["Net P&L", fmt(x.profit)],
                ]}
              />
              {ohlc ? (
                <CandleTape session={x} />
              ) : (
                <Plot
                  series={[
                    { name: "Close", values: x.visible.map((b) => b.close) },
                  ]}
                  labels={x.visible.map((b) => b.day)}
                />
              )}
              <div className="mx-row">
                <small>
                  Realized {fmt(x.realized)} · Open {fmt(x.unrealized)} · Fees
                  paid {fmt(x.fees)}
                </small>
              </div>
              <div role="status">
                {x.audit.slice(-1).map((r) => (
                  <span key={r.day}>
                    {r.status} · {r.reason}
                    {r.price !== null &&
                      " · " + r.side + " " + r.qty + " at " + fmt(r.price)}
                  </span>
                ))}{" "}
                {!x.remaining &&
                  "Replay complete. Open units are marked at the last close."}
              </div>
              {x.audit.length > 0 && (
                <details>
                  <summary>Performance vs. buy and hold</summary>
                  <Metrics
                    rows={[
                      ["Buy and hold", fmt(x.hold)],
                      ["Difference", fmt(x.equity - x.hold)],
                      ["Max drawdown", (100 * x.drawdown).toFixed(2) + "%"],
                    ]}
                  />
                  <Plot
                    labels={[x.audit[0].signal, ...x.audit.map((r) => r.day)]}
                    series={[
                      {
                        name: "Desk",
                        values: [initial, ...x.audit.map((r) => r.equity)],
                      },
                      {
                        name: "Hold",
                        values: [initial, ...x.audit.map((r) => r.hold)],
                      },
                    ]}
                  />
                  <p>
                    The benchmark buys as many whole units as cash and position
                    limits and the chosen fill cap allow on the first tradable
                    open. Both paths use the same fee and slippage. Open
                    positions use closing marks with no exit fee.
                  </p>
                </details>
              )}
              <details>
                <summary>
                  Revealed prices{x.visible.length > 100 && " · latest 100"}
                </summary>
                <Grid
                  head={["Date", "Open", "High", "Low", "Close"]}
                  rows={x.visible
                    .slice(-100)
                    .map((b) => [
                      b.day,
                      fmt(b.open),
                      b.high === undefined ? "—" : fmt(b.high),
                      b.low === undefined ? "—" : fmt(b.low),
                      fmt(b.close),
                    ])}
                />
              </details>
            </>
          ) : (
            <p role="alert">{!data.ok && data.message}</p>
          )}
        </div>
      </div>
      {x && (
        <div className="mx-panel">
          <div className="mx-row">
            <h3>Trade log</h3>
            <button
              onClick={() =>
                download("paper-journal.json", {
                  source:
                    csv === gapExample
                      ? "synthetic gap drill"
                      : csv
                        ? csv === imported?.text
                          ? imported.title
                          : "import"
                        : "synthetic",
                  policy: "daily-ohlc-stop-first-v2",
                  friction: { halfSpread, capacity, halt },
                  contract,
                  initial,
                  fee,
                  bps,
                  orders,
                  ...x,
                })
              }
            >
              Export journal
            </button>
            <button
              disabled={!orders.length}
              onClick={() => {
                if (
                  window.confirm("Clear this practice session and restart?")
                ) {
                  write([]);
                  setPage(0);
                  journal("");
                  choose("Market");
                  setLevel(undefined);
                  setStop(undefined);
                  setTarget(undefined);
                }
              }}
            >
              Restart replay
            </button>
          </div>
          {x.audit.length > 50 && (
            <div className="mx-row">
              <button disabled={!page} onClick={() => setPage(page - 1)}>
                Newer
              </button>
              <small>
                Page {page + 1} of {Math.ceil(x.audit.length / 50)}
              </small>
              <button
                disabled={50 * (page + 1) >= x.audit.length}
                onClick={() => setPage(page + 1)}
              >
                Older
              </button>
            </div>
          )}
          <Grid
            head={[
              "Signal",
              "Session",
              "Action",
              "Quantity",
              "Fill",
              "Status",
              "Execution",
              "Equity",
              "Thesis",
            ]}
            rows={x.audit
              .slice(
                Math.max(0, x.audit.length - (page + 1) * 50),
                x.audit.length - page * 50,
              )
              .reverse()
              .map((t) => [
                t.signal,
                t.day,
                t.side,
                t.status === "Partial fill"
                  ? t.qty + " of " + t.requested
                  : t.qty,
                t.price === null ? "—" : fmt(t.price),
                t.status,
                t.reason,
                fmt(t.equity),
                t.note,
              ])}
          />
        </div>
      )}
    </>
  );
}
