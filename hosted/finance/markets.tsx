"use client";
import { remember, recall, forget } from "@/lib/paper-session";
import { OptionLog, usePaper } from "./option-log";
import Intraday from "./intraday";
import { CandleTape } from "./candle-tape";
import { hasRange } from "@/lib/execution";
import {
  accepts,
  verify,
  listen,
  direct,
  type Pair,
  type Tick,
} from "@/lib/alpaca-direct";
import { useState, useEffect, useRef } from "react";
import { api } from "@/lib/client-api";
import type { QuoteResponse as Book, Contract } from "@/lib/quotes";
import { Grid, Metrics, Plot, fmt, download, Field } from "./instruments";
const price = (x: number | null | undefined, btc = false) =>
  x == null ? "—" : btc ? x.toFixed(5) : x.toFixed(2);
const human = (n: number | null) =>
  n == null ? "—" : Intl.NumberFormat("en", { notation: "compact" }).format(n);
const iso = (s: string) =>
  s.length > 10 ? s.slice(0, 19).replace("T", " ") + " UTC" : s;
const bucket = (x: number) => (x < 0 ? "down" : x > 0 ? "up" : "");
const signed = (n: number) => (n > 0 ? "+" : "") + n.toFixed(2) + "%";
export type Ticket = {
  c: Contract;
  long: boolean;
  symbol: string;
  fee: number;
  qty: number;
};
export type Replay = { text: string; title: string };
export default function Markets({
  ticket,
  bars,
  active,
  initial,
}: {
  ticket: (x: Ticket) => void;
  bars: (x: Replay, i: number) => void;
  active: boolean;
  initial: string;
}) {
  const journal = usePaper();
  const [symbol, setSymbol] = useState(initial),
    [draft, edit] = useState(initial),
    [mode, feed] = useState("public"),
    [term, month] = useState(30);
  const [report, set] = useState<Book | null>(null),
    [loading, spin] = useState(false),
    [msg, warn] = useState(""),
    [mirror, retry] = useState(0);
  const [expiry, expire] = useState(""),
    [range, period] = useState(63),
    [code, select] = useState(""),
    [side, choose] = useState("call"),
    [rows, expand] = useState(false);
  const [watch, save] = useState(["AAPL", "MSFT", "NVDA", "SPY", "BTC"]),
    [stream, auto] = useState(false);
  const [qty, size] = useState(1),
    [fee, cost] = useState(0.65),
    [bid, ask] = useState(false);

  const vault = useRef<Pair | null>(null),
    pending = useRef<AbortController | null>(null);
  const [linked, link] = useState(false),
    [open, expandConnect] = useState(false),
    [checking, checkingNow] = useState(false),
    [status, say] = useState(""),
    [wsStatus, showWS] = useState(""),
    [tick, push] = useState<(Tick & { symbol: string }) | null>(null),
    [runWS, restartWS] = useState(0);
  const [sticky, keep] = useState(true),
    [until, expires] = useState(0),
    [restoring, restore] = useState(true);
  function disconnect() {
    void forget();
    expires(0);
    restore(false);
    pending.current?.abort();
    pending.current = null;
    vault.current = null;
    link(false);
    say("");
    showWS("");
    push(null);
    auto(false);
    feed("public");
    set(null);
    checkingNow(false);
    expandConnect(false);
    retry((t) => t + 1);
  }
  useEffect(() => {
    const c = new AbortController();
    pending.current = c;
    const restoreSaved = async () => {
      try {
        const prior = await recall();
        if (c.signal.aborted || !prior) return;
        const trading = await verify(prior.pair, c.signal);
        if (c.signal.aborted) return;
        vault.current = prior.pair;
        expires(prior.until);
        link(true);
        auto(true);
        feed("alpaca");
        const saved = sessionStorage.getItem("mf.ticker");
        if (saved && /^[A-Z]{1,5}$/.test(saved) && saved !== "BTC") {
          setSymbol(saved);
          edit(saved);
        }
        say(
          "Paper account verified · Restored · Market " +
            (trading ? "open" : "closed") +
            " at connection",
        );
      } catch {
        if (!c.signal.aborted)
          say(
            "Could not restore the paper session. Reconnect or clear the saved session.",
          );
      } finally {
        if (!c.signal.aborted) restore(false);
      }
    };
    void restoreSaved();
    return () => {
      c.abort();
      pending.current?.abort();
      vault.current = null;
    };
  }, []);
  useEffect(() => {
    if (!until) return;
    const check = () => {
      if (Date.now() >= until) disconnect();
    };
    const timer = setTimeout(check, Math.max(1, until - Date.now()));
    document.addEventListener("visibilitychange", check);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [until]);
  useEffect(() => {
    if (linked && mode === "alpaca" && symbol !== "BTC")
      try {
        sessionStorage.setItem("mf.ticker", symbol);
      } catch {}
  }, [linked, mode, symbol]);
  async function connect(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget,
      values = new FormData(form);
    const p = {
      id: String(values.get("identifier")).trim(),
      secret: String(values.get("phrase")).trim(),
    };
    form.reset();
    if (!accepts(p)) {
      say(
        "Use a PK paper Key ID and the matching secret. Real-money keys are not accepted.",
      );
      return;
    }
    const c = new AbortController();
    pending.current = c;
    checkingNow(true);
    say("Verifying paper access and IEX…");
    try {
      const trading = await verify(p, c.signal);
      if (c.signal.aborted) return;
      const end = sticky ? await remember(p).catch(() => 0) : 0;
      if (!sticky) await forget();
      if (c.signal.aborted) return;
      expires(end);
      vault.current = p;
      link(true);
      auto(true);
      if (symbol === "BTC") chooseSymbol("AAPL");
      set(null);
      feed("alpaca");
      expandConnect(false);
      say(
        "Paper account verified · Market " +
          (trading ? "open" : "closed") +
          " at connection",
      );
    } catch (err) {
      if (!c.signal.aborted)
        say(
          err instanceof Error && err.name === "Error"
            ? err.message
            : "Connection unavailable. Check your network or try again.",
        );
    } finally {
      if (!c.signal.aborted) checkingNow(false);
    }
  }
  useEffect(() => {
    if (!linked || !active || !vault.current || mode !== "alpaca") return;
    let latest = 0;
    try {
      return listen(
        vault.current,
        symbol,
        (message) => {
          showWS(message);
          if (message !== "IEX trade received") push(null);
        },
        (t) => {
          if (Date.parse(t.at) >= latest) {
            latest = Date.parse(t.at);
            push({ ...t, symbol });
          }
        },
      );
    } catch {
      const timer = setTimeout(
        () => showWS("Stream unavailable. Use a snapshot."),
        0,
      );
      return () => clearTimeout(timer);
    }
  }, [active, symbol, mode, linked, runWS]);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      try {
        const saved = JSON.parse(localStorage.getItem("mf.watch") || "null");
        if (Array.isArray(saved) && saved.every((x) => /^[A-Z]{1,5}$/.test(x)))
          save(saved.slice(0, 12));
      } catch {}
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  const [previous, setPrevious] = useState(initial);
  if (previous !== initial) {
    setPrevious(initial);
    setSymbol(initial);
    edit(initial);
    feed("public");
    push(null);
  }
  function chooseSymbol(s: string) {
    if (!/^[A-Z]{1,5}$/.test(s)) {
      warn("Enter one to five letters.");
      return;
    }
    push(null);
    setSymbol(s);
    edit(s);
    select("");
    expire("");
    expand(false);
    if (s === "BTC") feed("public");
  }
  useEffect(() => {
    if (!active || restoring) return;
    const c = new AbortController();
    const path = "market?symbol=" + symbol + "&term=" + term + "&mode=" + mode;
    const fetchBook = async () => {
      if (mode === "alpaca" && linked && vault.current)
        return direct(vault.current, symbol, c.signal);
      if (mode === "public" && symbol !== "AAPL" && symbol !== "BTC") {
        const stock = await api<Book>(
          path + "&part=stock",
          "GET",
          undefined,
          c.signal,
        ).catch(() => null);
        if (c.signal.aborted) throw new Error("Lookup cancelled");
        if (stock?.stock.length)
          set((prev) =>
            prev?.symbol === symbol && prev.mode === mode && prev.options.length
              ? prev
              : stock,
          );
      }
      return api<Book>(path, "GET", undefined, c.signal);
    };
    Promise.resolve()
      .then(() => {
        if (c.signal.aborted) throw new Error("Lookup cancelled");
        spin(true);
        warn("");
        return fetchBook();
      })
      .then((x) => {
        if (c.signal.aborted) return;
        set((prev) =>
          mode === "public" &&
          !x.stock.length &&
          !x.price &&
          !x.options.length &&
          prev?.symbol === symbol &&
          prev.mode === mode &&
          prev.stock.length
            ? { ...prev, filings: x.filings, warning: x.warning }
            : x,
        );
        warn(x.warning.join(" "));
      })
      .catch((e) => {
        if (!c.signal.aborted)
          warn(
            (e instanceof Error ? e.message : "Refresh failed.") +
              " Earlier observations retain their original timestamps.",
          );
      })
      .finally(() => {
        if (!c.signal.aborted) spin(false);
      });
    return () => c.abort();
  }, [symbol, mode, term, mirror, active, linked, restoring]);
  useEffect(() => {
    if (
      !active ||
      !stream ||
      loading ||
      !(symbol === "BTC" || mode === "alpaca")
    )
      return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") retry((t) => t + 1);
    }, 60000);
    return () => clearInterval(timer);
  }, [active, stream, loading, symbol, mode]);
  const btc = symbol === "BTC",
    b = report?.symbol === symbol && report.mode === mode ? report : null;
  const contracts = b?.options ?? [],
    dates = [...new Set(contracts.map((c) => c.expiry))].sort();
  const expiryDate = dates.includes(expiry)
    ? expiry
    : (dates.find(
        (d) =>
          d >=
          new Date(Date.parse(b?.fetched ?? "1970-01-01") + 86400000 * 4)
            .toISOString()
            .slice(0, 10),
      ) ?? dates[0]);
  const chain = contracts.filter((c) => c.expiry === expiryDate);
  const underlying =
    chain.find((c) => c.underlying)?.underlying ?? b?.price ?? 0;
  const nearest = (x: Contract, y: Contract) =>
    Math.abs(x.strike - underlying) - Math.abs(y.strike - underlying);
  const same = chain.filter((c) => c.side === side).sort(nearest);
  const all = (rows ? same : same.slice(0, 11))
    .slice()
    .sort((x, y) => x.strike - y.strike);
  const current = all.find((c) => c.code === code) ?? same[0];
  const series = b?.stock.slice(-range) ?? [],
    last = series.at(-1),
    prev = series.at(-2);
  const [candlestick, candlesOn] = useState(true);
  const complete = series.length > 1 && series.every(hasRange);
  const anchor = series[0]?.close;
  const quote = current && (bid ? current.bid : current.ask);
  const stars = watch.includes(symbol);
  function toggle() {
    const next = stars
      ? watch.filter((x) => x !== symbol)
      : [...watch, symbol].slice(-12);
    save(next);
    try {
      localStorage.setItem("mf.watch", JSON.stringify(next));
    } catch {
      warn("Watchlist available until this tab closes.");
    }
  }
  const load = (i: number) => {
    if (!b || !b.stock.length) return;
    const ranges = b.stock.every(hasRange);
    bars(
      {
        text: b.stock
          .map((x) =>
            (ranges
              ? [x.day, x.open, x.high, x.low, x.close]
              : [x.day, x.open, x.close]
            ).join(","),
          )
          .join("\n"),
        title:
          b.symbol +
          " · USD · " +
          b.source +
          " · " +
          b.stock.length +
          " sessions",
      },
      i,
    );
  };
  const lastTrade =
    mode === "alpaca" &&
    linked &&
    tick?.symbol === symbol &&
    tick.at >= (b?.at ?? "")
      ? tick
      : null;
  const latest = b?.fetched ?? "";
  return (
    <section className="quotes">
      <div className="mx-title">
        <div>
          <small>RESEARCH · READ ONLY</small>
          <h2>Markets</h2>
        </div>
        <form
          className="symbol"
          onSubmit={(e) => {
            e.preventDefault();
            chooseSymbol(draft.trim().toUpperCase());
          }}
        >
          <input
            autoComplete="off"
            aria-label="Ticker"
            value={draft}
            placeholder="Ticker"
            maxLength={5}
            onChange={(e) => edit(e.target.value.toUpperCase())}
          />
          <button className="mx-go">Look up</button>
        </form>
      </div>
      <div className="bridge">
        <div className="mx-row">
          <div>
            <strong>Alpaca Basic</strong>
            <small>
              {restoring
                ? "Restoring your connection…"
                : linked
                  ? status
                  : "IEX stock trades · Indicative options"}
            </small>
          </div>
          {linked ? (
            <button onClick={disconnect}>Disconnect Alpaca</button>
          ) : (
            <button
              className="mx-go"
              aria-expanded={open}
              onClick={() => {
                expandConnect(!open);
                say("");
              }}
              disabled={checking || restoring}
            >
              {open ? "Cancel setup" : "Connect Alpaca"}
            </button>
          )}
        </div>
        {linked && (
          <small>
            {until
              ? "Refresh recovery on · This tab until " +
                new Date(until).toLocaleString()
              : "Memory only · Refresh will disconnect" +
                (sticky ? " because browser storage is unavailable." : "")}
          </small>
        )}
        {!linked && !open && status && (
          <p role="status">
            {status} <button onClick={disconnect}>Clear saved session</button>
          </p>
        )}
        {open && !linked && (
          <form method="post" autoComplete="off" onSubmit={connect}>
            <p>
              Open the{" "}
              <a
                href="https://app.alpaca.markets/account/login"
                rel="noreferrer"
                target="_blank"
              >
                Alpaca dashboard
              </a>
              , switch to Paper Trading and generate a pair under API Keys. Only
              use paper keys on your own device. Your browser sends them
              directly to Alpaca. Disconnect removes refresh access.
            </p>
            <label className="keepPaper">
              <input
                type="checkbox"
                checked={sticky}
                onChange={(e) => keep(e.target.checked)}
              />
              Stay connected through refreshes for 12 hours in this tab
            </label>
            <small>
              Stores an encrypted copy in this tab with a non-exportable browser
              key. Disconnect before leaving a shared device.
            </small>
            <div className="mx-fields">
              <label>
                Paper Key ID
                <input
                  type="password"
                  name="identifier"
                  autoComplete="off"
                  placeholder="PK…"
                  required
                  disabled={checking || restoring}
                />
              </label>
              <label>
                Paper Secret Key
                <input
                  type="password"
                  name="phrase"
                  autoComplete="new-password"
                  required
                  disabled={checking || restoring}
                />
              </label>
            </div>
            <button className="mx-go" disabled={checking || restoring}>
              {checking ? "Checking…" : "Verify & connect"}
            </button>
            <span role="status"> {status}</span>
          </form>
        )}
        {linked && mode === "alpaca" && (
          <>
            <div className="mx-row">
              <small>{wsStatus}</small>
              <button onClick={() => restartWS((i) => i + 1)}>
                Reconnect stream
              </button>
            </div>
            <p>
              Live trades are from IEX only. Options use modified quotes and
              delayed trades. Auto-refresh updates snapshots about once per
              minute while this screen is visible. The chart shows daily closes.
            </p>
          </>
        )}
      </div>
      <div className="mx-row favourites">
        {watch.map((s) => (
          <button
            key={s}
            aria-pressed={s === symbol}
            onClick={() => chooseSymbol(s)}
          >
            {s}
          </button>
        ))}
        <button onClick={toggle}>
          {stars ? "Remove " + symbol : "+ Watch " + symbol}
        </button>
      </div>
      <div className="mx-row ribbon">
        <label>
          Feed{" "}
          <select
            value={mode}
            disabled={btc}
            onChange={(e) => {
              feed(e.target.value);
              select("");
              expire("");
            }}
          >
            <option value="public">
              {btc ? "Crypto snapshot" : "Public archive"}
            </option>
            <option disabled={!linked && !report?.connected} value="alpaca">
              Alpaca{" "}
              {!linked && !report?.connected ? "· setup needed" : "· IEX"}
            </option>
          </select>
        </label>
        <button onClick={() => retry((t) => t + 1)} disabled={loading}>
          {loading ? "Fetching…" : "Refresh"}
        </button>
        {(btc || mode === "alpaca") && (
          <label>
            <input
              type="checkbox"
              checked={stream}
              onChange={(e) => auto(e.target.checked)}
            />{" "}
            Every minute
          </label>
        )}
        <small role="status">
          {b
            ? "Retrieved " + iso(latest)
            : loading
              ? "Loading " + symbol + "…"
              : "No quote loaded"}
        </small>
      </div>
      {!btc && active && <Intraday key={symbol} ticker={symbol} />}
      {!b && <OptionLog book={null} journal={journal} />}
      {linked && mode === "alpaca" && b && (
        <p role="status">
          {b.options.length} indicative contracts · Quote timestamps vary by
          strike. The underlying is from the accompanying IEX snapshot.
        </p>
      )}
      {msg && <p role="alert">{msg}</p>}
      {!loading && !b && msg && (
        <section className="surface first-version">
          <h3>Practice without a quote feed</h3>
          <p>
            Replay a synthetic trading day, inspect fills and compare the result
            with buy and hold. No account connection needed.
          </p>
          <a href="/terminal/index.html?view=practice">Open blind replay →</a>
        </section>
      )}
      {loading && !b && (
        <div className="mx-panel waiting" role="status">
          Checking {symbol} prices and contract availability…
        </div>
      )}
      {b && (
        <>
          {!btc && last && (
            <div className="mx-panel m-hero">
              <div className="mx-title">
                <div>
                  <small>
                    {symbol} · USD · {b.source}
                  </small>
                  <h2>
                    {fmt(lastTrade?.price ?? b.price!)}{" "}
                    <small className={bucket(last.close - anchor)}>
                      {series.length > 1
                        ? signed(100 * (last.close / anchor - 1)) + " in chart"
                        : loading
                          ? "Loading history…"
                          : "One session available"}
                    </small>
                  </h2>
                  <p>Price as of {iso(lastTrade?.at ?? b.at ?? last.day)}</p>
                </div>
                <div className="mx-choice">
                  {[5, 21, 63, 250].map((n, i) => (
                    <button
                      key={n}
                      aria-pressed={range === n}
                      onClick={() => period(n)}
                    >
                      {["1W", "1M", "3M", "All"][i]}
                    </button>
                  ))}
                </div>
              </div>
              {complete && (
                <div
                  className="mx-row"
                  role="group"
                  aria-label="Daily chart type"
                >
                  <button
                    aria-pressed={candlestick}
                    onClick={() => candlesOn(true)}
                  >
                    Candles
                  </button>
                  <button
                    aria-pressed={!candlestick}
                    onClick={() => candlesOn(false)}
                  >
                    Line
                  </button>
                </div>
              )}
              {complete && candlestick ? (
                <CandleTape
                  market
                  session={{ visible: series, audit: [], active: null }}
                />
              ) : (
                series.length > 1 && (
                  <Plot
                    labels={series.map((x) => x.day)}
                    series={[
                      { name: "Close", values: series.map((x) => x.close) },
                    ]}
                  />
                )
              )}
              <Metrics
                rows={[
                  ["Open", fmt(last.open)],
                  ["Previous bar", prev ? fmt(prev.close) : "—"],
                  ["Volume", human(last.volume)],
                  ["Sessions shown", series.length],
                ]}
              />
              <div className="mx-row">
                <button disabled={b.stock.length < 40} onClick={() => load(6)}>
                  Backtest history
                </button>
                <button disabled={b.stock.length < 3} onClick={() => load(10)}>
                  Practice replay
                </button>
                <button onClick={() => download(symbol + "-snapshot.json", b)}>
                  Export snapshot
                </button>
              </div>
              <details>
                <summary>Daily prices and limitations</summary>
                <p>
                  Replay uses all loaded sessions, supplied prices and no
                  dividend adjustments. Splits and missing sessions can distort
                  returns. Check corporate actions before use.
                </p>
                <Grid
                  head={["Session", "Open", "Close", "Volume"]}
                  rows={series.map((x) => [
                    x.day,
                    fmt(x.open),
                    fmt(x.close),
                    human(x.volume),
                  ])}
                />
              </details>
            </div>
          )}
          {!btc && !last && (
            <p>
              {b.price
                ? symbol + " · " + fmt(b.price) + " · " + iso(b.at ?? "")
                : "No daily bars for this symbol."}
            </p>
          )}
          {btc && (
            <div className="mx-panel m-hero">
              <small>BTC · {b.source}</small>
              <h2>
                {fmt(b.price ?? underlying)} <small>USD</small>
              </h2>
              <p>
                {b.at ? "Last trade · " + iso(b.at) : "Forward · " + expiryDate}{" "}
                {current ? "Option premiums are in BTC." : ""}
              </p>
            </div>
          )}
          <div className="mx-title">
            <div>
              <small>{b.chainSource}</small>
              <h3>Option chain</h3>
            </div>
            {symbol === "AAPL" && mode === "public" && (
              <label>
                Target term{" "}
                <select
                  value={term}
                  onChange={(e) => {
                    month(+e.target.value);
                    set(null);
                    select("");
                    expire("");
                  }}
                >
                  {[30, 60, 90].map((t) => (
                    <option key={t} value={t}>
                      {t} days
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          {current ? (
            <>
              <div className="mx-row">
                <div className="mx-choice">
                  {["call", "put"].map((s) => (
                    <button
                      key={s}
                      aria-pressed={side === s}
                      onClick={() => {
                        choose(s);
                        select("");
                      }}
                    >
                      {s === "call" ? "Calls" : "Puts"}
                    </button>
                  ))}
                </div>
                <label>
                  Expiration{" "}
                  <select
                    value={expiryDate}
                    onChange={(e) => {
                      expire(e.target.value);
                      select("");
                    }}
                  >
                    {dates.map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                </label>
                <button onClick={() => expand(!rows)}>
                  {rows ? "Near money" : "All loaded strikes"}
                </button>
              </div>
              <p>
                Chain as of{" "}
                {iso(
                  b.chainSource.startsWith("DoltHub")
                    ? current.at.slice(0, 10)
                    : current.at,
                )}{" "}
                · Underlying {fmt(underlying)} ·{" "}
                {btc ? "BTC premiums" : "USD per share"}
                {expiryDate < new Date().toISOString().slice(0, 10)
                  ? " · Expired"
                  : ""}
              </p>
              <div className="book">
                <div className="mx-grid depth" tabIndex={0}>
                  <table>
                    <thead>
                      <tr>
                        {[
                          "Strike",
                          "Bid",
                          "Ask",
                          "IV",
                          "Delta",
                          "Open int.",
                        ].map((h) => (
                          <th key={h}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {all.map((c) => (
                        <tr
                          key={c.code}
                          className={current.code === c.code ? "selected" : ""}
                        >
                          <td>
                            <button
                              aria-label={c.side + " strike " + c.strike}
                              aria-pressed={current.code === c.code}
                              onClick={() => select(c.code)}
                            >
                              {c.strike.toLocaleString("en-CA")}
                            </button>
                          </td>
                          <td className="up">{price(c.bid, btc)}</td>
                          <td className="down">{price(c.ask, btc)}</td>
                          <td>
                            {c.iv == null ? "—" : (100 * c.iv).toFixed(1) + "%"}
                          </td>
                          <td>{price(c.delta)}</td>
                          <td>{human(c.interest)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <aside className="mx-panel contract">
                  <small>{btc ? "MARKET SNAPSHOT" : "EXPIRY SCENARIO"}</small>
                  <h3>
                    {current.strike} {current.side}
                  </h3>
                  <small>{current.code}</small>
                  <p>
                    Midpoint <b>{price(current.mid, btc)}</b> · Spread{" "}
                    <b>
                      {current.ask && current.bid
                        ? price(current.ask - current.bid, btc)
                        : "—"}
                    </b>
                  </p>
                  <p>
                    Last trade {price(current.last, btc)} · Volume{" "}
                    {human(current.volume)}
                  </p>
                  {!btc && (
                    <>
                      <div className="mx-choice">
                        <button aria-pressed={!bid} onClick={() => ask(false)}>
                          Buy at ask
                        </button>
                        <button aria-pressed={bid} onClick={() => ask(true)}>
                          Write at bid
                        </button>
                      </div>
                      <div className="mx-fields">
                        <Field
                          label="Contracts"
                          value={qty}
                          set={size}
                          min={1}
                          step={1}
                          max={1000}
                        />
                        <Field label="Fees · USD" value={fee} set={cost} />
                      </div>
                      <p>
                        Premium {bid ? "received" : "paid"}{" "}
                        <b>{quote ? fmt(quote * qty * 100) : "Unavailable"}</b>{" "}
                        before fees.
                      </p>
                      <button
                        className="mx-go"
                        disabled={!quote || !underlying}
                        onClick={() =>
                          ticket({ symbol, qty, fee, c: current, long: !bid })
                        }
                      >
                        Model payoff
                      </button>
                      <button
                        className="paperSave"
                        disabled={
                          !quote ||
                          !Number.isInteger(qty) ||
                          current.at.slice(0, 10) > current.expiry ||
                          journal.data.length >= 100
                        }
                        onClick={() =>
                          journal.write([
                            {
                              id: crypto.randomUUID(),
                              symbol,
                              source: b.chainSource,
                              term,
                              code: current.code,
                              side: current.side,
                              strike: current.strike,
                              expiry: current.expiry,
                              at: current.at,
                              qty,
                              long: !bid,
                              price: quote!,
                              fee,
                            },
                            ...journal.data,
                          ])
                        }
                      >
                        Log paper trade
                      </button>
                      <p>
                        Stored in this browser · {journal.data.length}/100
                        entries.
                      </p>
                      <p>
                        Practice only. Prices may be stale. No order is placed.
                      </p>
                    </>
                  )}
                </aside>
              </div>
            </>
          ) : (
            <p>
              {loading
                ? "Checking available strikes…"
                : "Contracts unavailable. Select another symbol or source."}
            </p>
          )}
          <OptionLog book={b} journal={journal} />
          {!!b.filings.length && (
            <div className="mx-panel">
              <h3>SEC filings · {symbol}</h3>
              {b.filings.map((x) => (
                <a
                  className="filing"
                  key={x.url}
                  href={x.url}
                  target="_blank"
                  rel="noreferrer"
                >
                  <b>{x.type}</b>
                  <span>{x.day}</span>
                  <span>Read on EDGAR</span>
                </a>
              ))}
              <p>These current filings are separate from historical replays.</p>
            </div>
          )}
        </>
      )}
      <details>
        <summary>Coverage and data sources</summary>
        <p>
          Apple uses{" "}
          <a
            href="https://www.marketdata.app/docs/api/authentication/"
            target="_blank"
            rel="noreferrer"
          >
            Market Data
          </a>{" "}
          historical demo data. Other stock symbols use a{" "}
          <a
            href="https://www.dolthub.com/repositories/post-no-preference"
            target="_blank"
            rel="noreferrer"
          >
            community daily archive
          </a>{" "}
          where available. Stock and chain dates can differ. Historical data is
          refreshed after 15 minutes. For common archive tickers, a failed
          request can show a dated backup up to seven days old. Watchlist
          symbols stay in this browser. The watchlist does not trigger
          background requests.
        </p>
        <p>
          BTC spot uses Coinbase Exchange. Options depend on Deribit
          availability. Quotes may be stale. Refresh checks the provider with a
          30-second cache. Displayed contracts can be a subset of available
          strikes.
        </p>
        <p>
          Optional US feed · Alpaca Basic offers IEX-only trades and indicative
          options with modified quotes and delayed trades. Choose Connect Alpaca
          for a temporary session. The app reads the paper clock, an AAPL
          verification snapshot and requested market data only. Never paste
          trading credentials into the worksheet or chat.
        </p>
      </details>
    </section>
  );
}
