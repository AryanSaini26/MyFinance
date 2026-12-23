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
// One micro-USD times one hundred-millionth of a unit is 10^-12 cents.
// Sum before rounding. Do not extrapolate outside displayed liquidity.
export function sweep(q, buy, amount, exit, depth) {
  if (
    !cryptoPair(q.s) ||
    !Array.isArray(depth) ||
    !depth.length ||
    depth.length > 10
  )
    throw Error("Invalid depth.");
  let qty = 0n,
    gross = 0n,
    previous = 0,
    levels = 0,
    done = false;
  const cap = BigInt(amount) * 10000n * scale;
  for (const level of depth) {
    if (!Array.isArray(level) || level.length !== 2 || !level.every(positive))
      throw Error("Invalid level.");
    const [price, size] = level;
    if (
      previous
        ? buy
          ? price <= previous
          : price >= previous
        : price !== (buy ? q.ask : q.bid)
    )
      throw Error("Invalid ladder.");
    previous = price;
    if (done) continue;
    const wanted = amount ? (cap - gross) / BigInt(price) : exit - qty;
    const used = wanted > BigInt(size) ? BigInt(size) : wanted;
    if (used) levels++;
    qty += used;
    gross += used * BigInt(price);
    if (used === wanted) done = true;
  }
  if (!done) throw Error("Beyond displayed depth. Reduce the amount.");
  if (!qty) throw Error("No fill at this size.");
  return {
    qty,
    total: Number((gross + 500000000000n) / 1000000000000n),
    price: Number((gross + qty / 2n) / qty),
    levels,
  };
}
export function ledger(events) {
  if (!Array.isArray(events) || events.length > 5000)
    throw Error("Check practice history.");
  let cash = 1000000,
    realized = 0;
  const holdings = new Map(),
    rows = [];
  for (const { q, buy, amount, at, depth } of events) {
    if (
      !positive(at) ||
      !fresh(q, at) ||
      (depth !== undefined && (at < q.time || at - q.time > 5000)) ||
      typeof buy !== "boolean" ||
      (!positive(amount) && !(amount === 0 && !buy))
    )
      throw Error("Invalid practice entry.");
    const p = holdings.get(q.s) || { cost: 0, qty: 0n };
    let price = buy ? q.ask : q.bid;
    let qty = amount
      ? (BigInt(amount) * 10000n * scale) / BigInt(price)
      : p.qty;
    let total = value(qty, price),
      levels = 0;
    if (depth !== undefined)
      ({ price, qty, total, levels } = sweep(q, buy, amount, p.qty, depth));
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
    rows.push({
      s: q.s,
      buy,
      at,
      total,
      price,
      qty,
      ...(levels ? { levels } : {}),
    });
  }
  return { cash, holdings, realized, rows };
}
const dollar = (n) =>
  (n / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
const units = (q) =>
  (q / scale).toString() + "." + (q % scale).toString().padStart(8, "0");
const $ = (id) => document.getElementById("hold-" + id);
export function holdingsView(load) {
  let live = false,
    bookNow = null,
    snapshot = null,
    used = null,
    market = null,
    refresh,
    selected,
    active = false,
    busy = false;
  const card = document.createElement("section");
  card.id = "hold-box";
  card.hidden = true;
  card.innerHTML = `<h3>Practice holdings</h3><small>Separate $10,000 simulated account · USD</small><div id="hold-depth" hidden><div id="hold-top"></div><div id="hold-bars"></div><button id="hold-more">Show all levels</button></div><div id="hold-live"></div>
 <div id="hold-info"></div><label>Amount · USD <input id="hold-size" inputmode="decimal" value="100"/></label>
 <div id="hold-preview" hidden></div><div class="hold-actions"><button id="hold-buy">Paper buy</button><button id="hold-sell">Paper sell</button><button id="hold-exit">Sell all</button></div><p role="status" id="hold-note"></p>
 <details><summary>Holdings &amp; recent activity</summary><div id="hold-list"></div><p id="hold-log"></p><button id="hold-reset">Reset practice holdings</button></details>
 <details><summary>Pricing and assumptions</summary><p>With live depth active, the simulator walks up to ten Kraken levels in order. Each order must fit the displayed size. One fill per displayed update. Stop the live book to return to snapshots. Crypto buys use ask and sales use bid. Metals use an indicative price per troy ounce on both sides. Snapshots ignore liquidity. Neither mode models network latency, other traders, fees or taxes. This practice book is shared between these five symbols on this device until exported or saved. Equity tickets use a different account.</p></details>`;
  document.getElementById("iv-lab").before(card);
  const read = () => JSON.parse(localStorage.getItem(storageKey) ?? "[]");
  let expanded = false,
    cache,
    cacheText;
  function history() {
    const raw = localStorage.getItem(storageKey) ?? "[]";
    if (cacheText !== raw) {
      cache = ledger(JSON.parse(raw));
      cacheText = raw;
    }
    return cache;
  }
  function sideOf(buy, levels = bookNow) {
    return (buy ? levels.asks : levels.bids).map(([p, q]) => [p, q]);
  }
  const usd = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  });
  const format = (p) => "$" + usd.format(p / 1e6);
  function preview() {
    if (!live || !bookNow) return;
    const cents = Math.round(Number($("size").value) * 100);
    let result = "Enter a USD amount";
    if (positive(cents)) {
      try {
        const f = sweep(market, true, cents, 0n, sideOf(true));
        result =
          "Buy estimate · " +
          format(f.price) +
          " avg · " +
          f.levels +
          " level" +
          (f.levels > 1 ? "s" : "") +
          " · " +
          ((f.price / market.ask - 1) * 10000).toFixed(2) +
          " bps impact";
      } catch (e) {
        result = e.message;
      }
    }
    $("preview").textContent = result;
  }
  $("size").oninput = preview;
  $("more").onclick = () => {
    expanded = !expanded;
    $("more").textContent = expanded ? "Show top five" : "Show all levels";
    depth(live, bookNow);
  };
  function depth(on, b) {
    live = on;
    bookNow = b;
    market = on ? b?.q || null : snapshot;
    if (on && card.previousElementSibling?.id !== "iv-track")
      document.getElementById("iv-track").after(card);
    else if (!on) document.getElementById("iv-lab").before(card);
    $("depth").hidden = $("preview").hidden = !b;
    if (b) {
      const { asks, bids, q } = b;
      const size = (arr) => arr.reduce((v, l) => v + l[1], 0);
      const bidPct = Math.round((100 * size(bids)) / (size(bids) + size(asks)));
      $("top").textContent =
        "Spread " +
        format(q.ask - q.bid) +
        " · Depth by size · " +
        bidPct +
        "% bid / " +
        (100 - bidPct) +
        "% ask";
      const n = expanded ? 10 : 5,
        max = Math.max(...[...asks, ...bids].map((l) => l[1]));
      const cell = (level) =>
        level
          ? '<div style="--size:' +
            (100 * level[1]) / max +
            '%"><b>' +
            format(level[0]) +
            "</b><span>" +
            Number((level[1] / 1e8).toFixed(8)) +
            "</span></div>"
          : "";
      $("bars").innerHTML = [bids, asks]
        .map(
          (levels, i) =>
            '<div class="' +
            (i ? "down" : "up") +
            '"><div><b>' +
            (i ? "Ask" : "Bid") +
            "</b><span>" +
            selected.split("/")[0] +
            "</span></div>" +
            levels.slice(0, n).map(cell).join("") +
            "</div>",
        )
        .join("");
      preview();
    }
    if (active) render();
  }
  function render() {
    const ok =
        fresh(market, Date.now()) &&
        (!live || (Date.now() - market.time <= 5000 && bookNow !== used)),
      pair = cryptoPair(selected);
    $("live").textContent = market
      ? (live ? "Kraken L2 · " : pair ? "Alpaca snapshot · " : "") +
        (ok
          ? ""
          : live && used === bookNow
            ? "Awaiting update · "
            : "Stale · ") +
        (pair
          ? "Bid " +
            dollar(market.bid / 10000) +
            " / Ask " +
            dollar(market.ask / 10000)
          : "Indicative · " + dollar(market.bid / 10000) + " / oz") +
        " · " +
        new Date(market.time).toISOString().slice(11, 19) +
        " UTC"
      : live
        ? "Waiting for verified Kraken depth · Orders paused"
        : "Waiting for a recent price";
    for (const k of ["buy", "sell", "exit"]) $(k).disabled = true;
    try {
      const book = history(),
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
              dollar(r.total) +
              (r.levels
                ? " · Kraken · " + r.levels + " levels @ " + format(r.price)
                : ""),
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
    let initial;
    try {
      initial = localStorage.getItem(storageKey);
    } catch {
      $("note").textContent = "Storage unavailable.";
      return;
    }
    const captured = bookNow,
      q = market,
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
        if (localStorage.getItem(storageKey) !== initial)
          throw Error("History changed in another tab. Review and retry.");
        if (reset) {
          localStorage.removeItem(storageKey);
          $("note").textContent = "Practice holdings reset.";
          return;
        }
        if (
          !active ||
          (live ? !bookNow || !captured || q.s !== market.s : q !== market) ||
          !fresh(q, Date.now()) ||
          (live &&
            (!captured || captured === used || Date.now() - q.time > 5000))
        )
          throw Error("Price changed or expired. Review and try again.");
        if (
          side !== "exit" &&
          (!/^(0|[1-9]\d{0,7})(\.\d{1,2})?$/.test(entry) || Number(entry) <= 0)
        )
          throw Error(
            "Enter a positive USD amount with up to two decimal places.",
          );
        const item = {
          q: market,
          buy: side === "buy",
          amount: side === "exit" ? 0 : Math.round(Number(entry) * 100),
          at: Date.now(),
          ...(live ? { depth: sideOf(side === "buy") } : {}),
        };
        const events = read();
        events.push(item);
        const fill = ledger(events).rows.at(-1);
        if (live && captured !== bookNow) {
          const expected = sweep(
            q,
            item.buy,
            item.amount,
            fill.qty,
            sideOf(item.buy, captured),
          );
          if (
            expected.qty !== fill.qty ||
            expected.total !== fill.total ||
            expected.price !== fill.price
          )
            throw Error("Price changed. Review and try again.");
        }
        localStorage.setItem(storageKey, JSON.stringify(events));
        if (live) used = bookNow;
        $("note").textContent =
          "Simulated " +
          (fill.buy ? "buy" : "sale") +
          " · " +
          units(fill.qty) +
          " " +
          fill.s +
          " for " +
          dollar(fill.total) +
          (fill.levels
            ? " · " +
              format(fill.price) +
              " avg across " +
              fill.levels +
              (fill.levels === 1 ? " level" : " levels")
            : "");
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
    market = snapshot = bookNow = used = null;
    live = false;
    card.hidden = true;
  }
  function update(s, x) {
    if (active && s === selected) {
      snapshot = x ? quote(s, x) : null;
      if (live) return;
      market = snapshot;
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
      if (signal.aborted || document.hidden || working || live) return;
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
  return { start, clear, update, depth };
}
