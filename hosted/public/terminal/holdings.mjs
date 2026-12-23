import { cryptoPair, metal, request } from "./returns.mjs";
export const storageKey = "myfinance.holdings.v1",
  scale = 100000000n;
const positive = (x) => Number.isSafeInteger(x) && x > 0;
const quoteOk = (q) =>
  q &&
  (metal(q.s) || cryptoPair(q.s)) &&
  positive(q.bid) &&
  positive(q.ask) &&
  q.ask >= q.bid &&
  positive(q.time);
export function fresh(q, now) {
  return (
    quoteOk(q) &&
    now - q.time <= (metal(q.s) ? 120000 : 30000) &&
    q.time - now <= 5000
  );
}
export function quote(s, x) {
  const pair = cryptoPair(s),
    v = pair ? x.quotes?.[s] : x;
  if (!pair && (v.symbol !== s || v.currency !== "USD"))
    throw Error("Wrong market.");
  const q = {
    s,
    bid: Math.round(1e6 * (pair ? v?.bp : v.price)),
    ask: Math.round(1e6 * (pair ? v?.ap : v.price)),
    time: Date.parse(pair ? v?.t : v.updatedAt),
  };
  if (!quoteOk(q)) throw Error("Check quote data.");
  return q;
}
const value = (qty, price) =>
  Number((qty * BigInt(price) + scale * 5000n) / (scale * 10000n));
export function ledger(events) {
  if (!Array.isArray(events) || events.length > 5000)
    throw Error("Check practice history.");
  let cash = 1000000,
    realized = 0;
  const holdings = new Map(),
    rows = [];
  for (const { q, buy, amount, at } of events) {
    if (
      !positive(at) ||
      !fresh(q, at) ||
      typeof buy !== "boolean" ||
      (!positive(amount) && !(amount === 0 && !buy))
    )
      throw Error("Invalid practice entry.");
    const p = holdings.get(q.s) || { cost: 0, qty: 0n };
    const price = buy ? q.ask : q.bid;
    const qty = amount
      ? (BigInt(amount) * 10000n * scale) / BigInt(price)
      : p.qty;
    const total = value(qty, price);
    if (!positive(total) || !qty || total > 1e13)
      throw Error("Enter a larger amount or check the quote.");
    if (buy) {
      if (total > cash) throw Error("Insufficient practice cash.");
      p.qty += qty;
      p.cost += total;
      cash -= total;
    } else {
      if (qty > p.qty)
        throw Error(
          "Amount exceeds this holding. Choose Sell all to close it.",
        );
      const basis = Number((BigInt(p.cost) * qty + p.qty / 2n) / p.qty);
      p.qty -= qty;
      p.cost -= basis;
      cash += total;
      realized += total - basis;
    }
    holdings.set(q.s, p);
    rows.push({ s: q.s, buy, at, total, price, qty });
  }
  return { cash, holdings, realized, rows };
}
const dollar = (n) =>
  (n / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
const units = (q) =>
  (q / scale).toString() + "." + (q % scale).toString().padStart(8, "0");
const $ = (id) => document.getElementById("hold-" + id);
export function holdingsView(load) {
  let market = null,
    refresh,
    selected,
    active = false,
    busy = false;
  const card = document.createElement("section");
  card.id = "hold-box";
  card.hidden = true;
  card.innerHTML = `<h3>Practice holdings</h3><small>Separate $10,000 simulated account · USD</small><div id="hold-live"></div>
 <div id="hold-info"></div><label>Amount · USD <input id="hold-size" inputmode="decimal" value="100"/></label>
 <div class="hold-actions"><button id="hold-buy">Paper buy</button><button id="hold-sell">Paper sell</button><button id="hold-exit">Sell all</button></div><p role="status" id="hold-note"></p>
 <details><summary>Holdings &amp; recent activity</summary><div id="hold-list"></div><p id="hold-log"></p><button id="hold-reset">Reset practice holdings</button></details>
 <details><summary>Pricing and assumptions</summary><p>Instant simulation at the displayed snapshot. Crypto buys use ask and sales use bid. Metals use an indicative price per troy ounce on both sides. Ignores size, slippage, taxes and fees. This practice book is shared between these five symbols on this device until exported or saved. Equity tickets use a different account.</p></details>`;
  document.getElementById("iv-lab").before(card);
  const read = () => JSON.parse(localStorage.getItem(storageKey) ?? "[]");
  function render() {
    const ok = fresh(market, Date.now()),
      pair = cryptoPair(selected);
    $("live").textContent = market
      ? (ok ? "" : "Stale · ") +
        (pair
          ? "Bid " +
            dollar(market.bid / 10000) +
            " / Ask " +
            dollar(market.ask / 10000)
          : "Indicative · " + dollar(market.bid / 10000) + " / oz") +
        " · " +
        new Date(market.time).toISOString().slice(11, 19) +
        " UTC"
      : "Waiting for a recent price";
    for (const k of ["buy", "sell", "exit"]) $(k).disabled = true;
    try {
      const book = ledger(read()),
        pos = book.holdings.get(selected),
        list = $("list");
      list.replaceChildren();
      const details = [
        "Cash " + dollar(book.cash) + " · Realized " + dollar(book.realized),
      ];
      if (pos?.qty) {
        details.push(
          units(pos.qty) + " " + selected + " · Cost " + dollar(pos.cost),
        );
        if (ok)
          details.push(
            "Open P&L " + dollar(value(pos.qty, market.bid) - pos.cost),
          );
      }
      $("info").textContent = details.join("\n");
      for (const [s, p] of book.holdings)
        if (p.qty) {
          const b = document.createElement("button");
          b.textContent = s + " · " + units(p.qty);
          b.onclick = () => load(s);
          list.append(b);
        }
      $("log").textContent =
        book.rows
          .slice(-8)
          .reverse()
          .map(
            (r) =>
              new Date(r.at).toISOString().slice(0, 10) +
              " · " +
              (r.buy ? "Buy " : "Sell ") +
              r.s +
              " " +
              dollar(r.total),
          )
          .join("\n") || "No activity yet.";
      $("buy").disabled = busy || !ok;
      $("sell").disabled = $("exit").disabled = busy || !ok || !pos?.qty;
    } catch {
      $("info").textContent = "Practice storage unavailable or invalid.";
    }
  }
  async function trade(side) {
    if (busy || !active) return;
    const q = market,
      entry = $("size").value.trim(),
      reset = side === "reset";
    if (
      reset &&
      !confirm(
        "Clear only the five-asset practice account and its local history?",
      )
    )
      return;
    busy = true;
    render();
    try {
      const write = () => {
        if (reset) {
          localStorage.removeItem(storageKey);
          $("note").textContent = "Practice holdings reset.";
          return;
        }
        if (!active || q !== market || !fresh(q, Date.now()))
          throw Error("Price changed or expired. Review and try again.");
        if (
          side !== "exit" &&
          (!/^(0|[1-9]\d{0,7})(\.\d{1,2})?$/.test(entry) || Number(entry) <= 0)
        )
          throw Error(
            "Enter a positive USD amount with up to two decimal places.",
          );
        const item = {
          q,
          buy: side === "buy",
          amount: side === "exit" ? 0 : Math.round(Number(entry) * 100),
          at: Date.now(),
        };
        const events = read();
        events.push(item);
        const fill = ledger(events).rows.at(-1);
        localStorage.setItem(storageKey, JSON.stringify(events));
        $("note").textContent =
          "Simulated " +
          (fill.buy ? "buy" : "sale") +
          " · " +
          units(fill.qty) +
          " " +
          fill.s +
          " for " +
          dollar(fill.total);
      };
      if (navigator.locks) await navigator.locks.request(storageKey, write);
      else write();
    } catch (e) {
      $("note").textContent = e.message;
    } finally {
      busy = false;
      render();
    }
  }
  for (const side of ["buy", "sell", "exit", "reset"])
    $(side).onclick = () => trade(side);
  window.addEventListener("practice-restored", () => {
    if (active) render();
  });
  window.addEventListener("storage", (e) => {
    if (active && e.key === storageKey) render();
  });
  function clear() {
    active = false;
    clearInterval(refresh);
    market = null;
    card.hidden = true;
  }
  function update(s, x) {
    if (active && s === selected) {
      market = x ? quote(s, x) : null;
      render();
    }
  }
  function start(s, signal) {
    clear();
    if (!cryptoPair(s) && !metal(s)) return;
    active = true;
    selected = s;
    card.hidden = false;
    $("note").textContent = "";
    render();
    let working = false,
      last = 0;
    async function poll() {
      if (signal.aborted || document.hidden || working) return;
      if (cryptoPair(s) && Date.now() - last >= 10000) {
        last = Date.now();
        working = true;
        try {
          const x = await request(
            "https://data.alpaca.markets/v1beta3/crypto/us/latest/quotes?symbols=" +
              encodeURIComponent(s),
            signal,
          );
          if (!signal.aborted) update(s, x);
        } catch {
          if (!signal.aborted) update(s, null);
        } finally {
          working = false;
        }
      } else if (market && !fresh(market, Date.now())) render();
    }
    void poll();
    refresh = setInterval(poll, 2000);
  }
  return { start, clear, update };
}
