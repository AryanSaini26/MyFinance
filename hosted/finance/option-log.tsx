"use client";
import { useEffect, useState } from "react";
import { liquidation, papers, type Paper } from "@/lib/paper-options";
import type { QuoteResponse } from "@/lib/quotes";
import { fmt, download } from "./instruments";
const key = "mf.paper-options.v1";
export function usePaper() {
  const [data, set] = useState<Paper[]>([]),
    [message, notify] = useState("");
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      try {
        set(papers.parse(JSON.parse(localStorage.getItem(key) ?? "[]")));
      } catch {
        notify("Could not read the paper journal. Check browser storage.");
      }
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  function write(rows: Paper[]) {
    const parsed = papers.safeParse(rows);
    if (!parsed.success) {
      notify(
        "Check the contract, whole quantity, premium and fees. Limit 100 positions.",
      );
      return;
    }
    set(parsed.data);
    try {
      localStorage.setItem(key, JSON.stringify(parsed.data));
      notify("Paper journal saved in this browser.");
    } catch {
      notify("Storage unavailable. Export this session to keep the journal.");
    }
  }
  return { data, write, message };
}
export function OptionLog({
  book,
  journal,
}: {
  book: QuoteResponse | null;
  journal: ReturnType<typeof usePaper>;
}) {
  const { data, write, message } = journal;
  if (!data.length && !message) return null;
  return (
    <div className="mx-panel">
      <div className="mx-title">
        <h3>Paper options · {data.length}</h3>
        <button
          disabled={!data.length}
          onClick={() => download("practice-options.json", data)}
        >
          Export journal
        </button>
      </div>
      <p role="status">{message}</p>
      <p>
        Practice only. Buy at ask and sell at bid, or write at bid and cover at
        ask. Net P&amp;L includes the same total fee at entry and exit. Open the
        same ticker, feed and term for a matching mark. An unchanged quote
        measures the spread and fees. No automatic settlement, margin checks or
        orders.
      </p>
      {data.map((x) => {
        const v =
          x.closed ??
          (book?.symbol === x.symbol
            ? liquidation(x, book.options, book.chainSource)
            : null);
        return (
          <div className="paperRow" key={x.id}>
            <div>
              <strong>
                {x.symbol} · {x.long ? "Long" : "Short"} {x.qty} × {x.strike}{" "}
                {x.side}
              </strong>
              <p>
                Expires {x.expiry} · {x.source}
                {x.symbol === "AAPL" && x.source.startsWith("Market Data")
                  ? " · " + x.term + " days"
                  : ""}
              </p>
              <small>
                Entry {fmt(x.price)} · {x.at.slice(0, 10)} · {fmt(x.fee)} fee
                per side
              </small>
            </div>
            <div>
              {v ? (
                <>
                  <strong className={v.net >= 0 ? "up" : "down"}>
                    {x.closed ? "Closed" : "If closed"} · {fmt(v.net)}
                  </strong>
                  <p>
                    {x.long ? "Bid" : "Ask"} {fmt(v.price)} ·{" "}
                    {v.at.slice(0, 10)}
                    {x.at === v.at ? " · Entry snapshot" : ""}
                  </p>
                </>
              ) : (
                <span>No matching mark</span>
              )}
            </div>
            <div className="mx-row">
              {v && !x.closed && (
                <button
                  onClick={() =>
                    write(
                      data.map((y) =>
                        y.id === x.id ? { ...y, closed: v } : y,
                      ),
                    )
                  }
                >
                  Close paper trade
                </button>
              )}
              <button
                onClick={() => {
                  if (confirm("Remove this practice record from this browser?"))
                    write(data.filter((y) => y.id !== x.id));
                }}
              >
                Remove
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
