"use client";
import { useState, useMemo } from "react";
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
export default function Desk() {
  const [orders, write] = useState<Ticket[]>([]),
    [csv, load] = useState(""),
    [units, size] = useState(10),
    [note, journal] = useState(""),
    [initial, balance] = useState(10000),
    [fee, cost] = useState(1),
    [bps, slip] = useState(5),
    [contract, option] = useState(false);
  const data = useMemo(
    () => attempt(() => (csv ? bars(csv) : fixture())),
    [csv],
  );
  const x = data.ok
    ? practice(data.data, orders, initial, fee, bps, contract ? 100 : 1)
    : null;
  const queue = (side: Ticket["side"]) => {
    write([...orders, { side, units, note }]);
    journal("");
  };
  return (
    <>
      <h2>Paper desk</h2>
      <p>
        <a
          href="/terminal/index.html"
          target="_blank"
          rel="noopener noreferrer"
        >
          Open trading terminal ↗
        </a>{" "}
        · Live IEX quotes or synthetic replay. Orders stay on this device.
      </p>
      <p>
        Practice with one instrument ·{" "}
        {csv ? "Local price file" : "Synthetic prices"} · Only past bars are
        visible. Every decision advances one bar, including rejected orders.
      </p>
      <div className="mx-split">
        <div className="mx-panel">
          <h3>Order ticket</h3>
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
                option(false);
              }}
            />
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
                    option(false);
                  }}
                >
                  Use example
                </button>
              </>
            )}
          </fieldset>
          <p>
            CSV with date,open,close for one stock or one option series. For
            options use per-share premiums and stop before expiry. No assignment
            or automatic exercise.
          </p>
          <Field
            label={contract ? "Contracts" : "Shares"}
            value={units}
            min={1}
            max={1000000}
            set={size}
            step={1}
          />
          <textarea
            maxLength={400}
            rows={2}
            aria-label="Trade thesis"
            placeholder="Why this trade?"
            value={note}
            onChange={(e) => journal(e.target.value)}
          />
          <div className="mx-row">
            <button
              className="mx-go"
              disabled={!x?.remaining}
              onClick={() => queue("Buy")}
            >
              Buy next open
            </button>
            <button
              disabled={!x?.remaining || !x.units}
              onClick={() => queue("Sell")}
            >
              Sell next open
            </button>
            <button disabled={!x?.remaining} onClick={() => queue("Wait")}>
              Next bar
            </button>
          </div>
          <p>
            Long only. Selling closes existing units. Orders must fit cash or
            holdings at the next open.
          </p>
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
              <Plot
                series={[
                  { name: "Close", values: x.visible.map((b) => b.close) },
                ]}
                labels={x.visible.map((b) => b.day)}
              />
              <div role="status">
                {x.audit.length > 0 && x.audit[x.audit.length - 1].status}{" "}
                {!x.remaining &&
                  "Replay complete. Open units are marked at the last close."}
              </div>
              <details>
                <summary>Revealed prices</summary>
                <Grid
                  head={["Date", "Open", "Close"]}
                  rows={x.visible.map((b) => [
                    b.day,
                    fmt(b.open),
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
                  source: csv ? "import" : "synthetic",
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
                  journal("");
                }
              }}
            >
              Restart replay
            </button>
          </div>
          <Grid
            head={[
              "Signal",
              "Next open",
              "Action",
              "Quantity",
              "Fill",
              "Status",
              "Equity",
              "Thesis",
            ]}
            rows={x.audit
              .slice()
              .reverse()
              .map((t) => [
                t.signal,
                t.day,
                t.side,
                t.qty,
                t.price === null ? "—" : fmt(t.price),
                t.status,
                fmt(t.equity),
                t.note,
              ])}
          />
        </div>
      )}
    </>
  );
}
