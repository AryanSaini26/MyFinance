import { explore } from "./strategies.mjs?v=32";
import { listings } from "./universe.mjs";
import {
  coin,
  ribbons,
  drawTape,
  tape,
  visualize,
  incident,
} from "./studio.mjs?v=31";
incident();
setInterval(incident, 120000);
let chartMode = "candles";
import { open, free, styles } from "./orders.mjs";
import {
  switcher,
  stockPanel,
  classicPanel,
  statusPanel,
  pendingOrders,
} from "./panels.mjs?v=30";
import { planTools } from "./plans.mjs";
import { isStock } from "./ledger.mjs";
import {
  names,
  kinds,
  blank,
  validMonth,
  portfolio,
  gross,
  fee,
  apply,
  fresh,
} from "./ledger.mjs";
import { stream } from "./feed.mjs?v=31";
const $ = (id) => document.getElementById(id);
const put = (id, s) => {
  if ($(id) && $(id).textContent !== s) $(id).textContent = s;
};
const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});
const money = (c) => usd.format(c / 100);
const price = (n) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: n < 100e6 ? 5 : 2,
  }).format(n / 1e6);
const units = (u) =>
  new Intl.NumberFormat("en-US", { maximumFractionDigits: 6 }).format(u / 1e6);
const localDay = () => {
  const d = new Date();
  return new Date(+d - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
};
const time = (t) =>
  new Date(t).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
const stat = (label, val, id = "") =>
  "<div><dt>" +
  label +
  "</dt><dd " +
  (id ? 'id="' + id + '"' : "") +
  ">" +
  val +
  "</dd></div>";
function csv(name, lines) {
  const el = document.createElement("a");
  el.href = URL.createObjectURL(
    new Blob([lines.map((row) => row.join(",")).join("\r\n")], {
      type: "text/csv",
    }),
  );
  el.download = "myfinance-" + name + ".csv";
  el.click();
  setTimeout(() => URL.revokeObjectURL(el.href), 2000);
}
function graph(series) {
  const a = series.points.map((x) => x[1]);
  const date = (t) =>
    new Date(t).toLocaleString(
      [],
      series.points.length === 96
        ? { hour: "numeric", minute: "2-digit" }
        : { month: "short", day: "numeric" },
    );
  $("lineMode").disabled = false;
  visualize(series, chartMode);
  $("candles").onclick = () => {
    chartMode = "candles";
    graph(series);
  };
  $("lineMode").onclick = () => {
    chartMode = "line";
    graph(series);
  };
  const view = $("plot");
  const cursor = document.createElement("div");
  cursor.className = "cursor";
  cursor.hidden = true;
  view.append(cursor);
  view.setAttribute("tabindex", "0");
  view.setAttribute("role", "slider");
  view.setAttribute("aria-label", "Explore historical closes");
  view.setAttribute("aria-valuemin", "1");
  view.setAttribute("aria-valuemax", a.length);
  let index = a.length - 1;
  function inspect(i, visible = true) {
    index = Math.min(a.length - 1, Math.max(0, i));
    const [t, v] = series.points[index];
    const description =
      new Date(t).toLocaleString([], {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      }) +
      " · " +
      price(v * 1e6) +
      (series.points[index].length === 6
        ? " · O " +
          usd.format(series.points[index][2]) +
          " H " +
          usd.format(series.points[index][3]) +
          " L " +
          usd.format(series.points[index][4])
        : "");
    view.setAttribute("aria-valuenow", index + 1);
    view.setAttribute("aria-valuetext", description);
    cursor.hidden = !visible;
    cursor.style.left = (100 * (index + 0.5)) / a.length + "%";
    put(
      "atPrice",
      visible
        ? description
        : "Completed intervals · " +
            (series.points[0].length === 6 ? "Volume below · " : "") +
            "Drag to inspect",
    );
  }
  inspect(index, document.activeElement === view);
  view.onpointermove = view.onpointerdown = (e) => {
    const r = view.getBoundingClientRect();
    inspect(Math.round(((e.clientX - r.left) * (a.length - 1)) / r.width));
  };
  view.onfocus = () => inspect(index);
  view.onblur = view.onpointerleave = () => inspect(index, false);
  view.onkeydown = (e) => {
    const jumps = {
      ArrowRight: index + 1,
      ArrowUp: index + 1,
      ArrowDown: index - 1,
      ArrowLeft: index - 1,
      Home: 0,
      End: a.length - 1,
    };
    if (Object.hasOwn(jumps, e.key)) {
      e.preventDefault();
      inspect(jumps[e.key]);
    }
  };
  $("ticks").innerHTML = [0, 0.33, 0.67, 1]
    .map(
      (r) =>
        "<span>" +
        date(series.points[Math.round((a.length - 1) * r)][0]) +
        "</span>",
    )
    .join("");
  put(
    "seriesname",
    series.source +
      " · " +
      { 96: "15 min", 168: "1 hour", 180: "4 hour" }[a.length] +
      " closes",
  );
}
export function mountDesk({ ask, expire }) {
  let stableRoute = location.hash,
    state = blank(),
    revision = "new",
    signed = false,
    locked = true,
    failed = false,
    epoch = 0,
    stop = () => {},
    page,
    symbol,
    period,
    month,
    side = "buy",
    current = null,
    filter = "",
    pending = false,
    dirty = false;
  const ch =
    typeof BroadcastChannel !== "undefined"
      ? new BroadcastChannel("mf-practice")
      : null;
  function status(msg = "") {
    put(
      "sync",
      locked
        ? "Updating…"
        : failed
          ? "Refresh required"
          : signed
            ? "Saved to account"
            : "Guest · tab only",
    );
    put("feedback", msg);
    if ($("feedback")) {
      $("feedback").hidden = !msg;
      if (msg && window.scrollY > 230)
        $("feedback").scrollIntoView({ block: "nearest" });
    }
    for (const el of document.querySelectorAll("#desk [data-write]"))
      el.disabled = locked || failed;
    if ($("refresh")) $("refresh").disabled = locked;
  }
  async function api(data) {
    const h = { "X-Practice": "1", "Content-Type": "application/json" };
    if (data) h["If-Match"] = '"' + revision + '"';
    const r = await fetch("/api/practice/account", {
      method: data ? "POST" : "GET",
      headers: h,
      cache: "no-store",
      signal: AbortSignal.timeout(13000),
      body: data ? JSON.stringify(data) : undefined,
    });
    const b = await r.json();
    if (!r.ok) throw Object.assign(Error(b.error || ""), { status: r.status });
    return b;
  }
  function logout() {
    expire();
    session(false);
    status("Session ended. Sign in again to restore your saved data.");
  }
  async function session(on, announce = false) {
    const n = ++epoch;
    if ($("modal").open) $("modal").close();
    stop();
    signed = on;
    state = blank();
    revision = "new";
    locked = on;
    failed = false;
    dirty = false;
    if (announce) ch?.postMessage("identity");
    if (!on) {
      render();
      return;
    }
    render();
    try {
      const result = await api();
      if (n !== epoch) return;
      state = result.state;
      revision = result.revision;
    } catch (e) {
      if (n !== epoch) return;
      if (e.status === 401) return logout();
      failed = true;
    }
    if (n === epoch) {
      locked = false;
      render(failed ? "Couldn’t load the account. Refresh to retry." : "");
    }
  }
  async function commit(action, success, q) {
    if (locked || failed) return;
    const n = epoch;
    locked = true;
    status();
    try {
      const preview = apply(state, action, q);
      if (signed) {
        const result = await api(action);
        if (n !== epoch) return;
        revision = result.revision;
        state = result.state;
        ch?.postMessage("changed");
      } else state = preview;
      dirty = false;
      locked = false;
      render(success + (signed ? "" : " · Guest changes clear on reload."));
    } catch (e) {
      if (n !== epoch) return;
      locked = false;
      if (e.status === 401) return logout();
      if (e.status === 412) {
        await session(true);
        status(
          "Changed in another tab. Check the latest values before retrying.",
        );
        return;
      }
      if (signed && !e.status && (e.name !== "Error" || e instanceof TypeError))
        failed = true;
      status(
        failed
          ? "Couldn’t confirm the save. Refresh and check your history before retrying."
          : e.message || "Couldn’t save. Check your connection and try again.",
      );
    } finally {
      if (n === epoch && pending) {
        pending = false;
        status("Account changed elsewhere. Refresh before continuing.");
      }
    }
  }
  if (ch)
    ch.onmessage = ({ data }) => {
      if (data === "identity") {
        expire();
        session(false);
        location.reload();
      } else if (signed) {
        if (locked) pending = true;
        else if (dirty || $("modal").open || $("qty")?.value)
          status("Another tab saved changes. Refresh before continuing.");
        else session(true);
      }
    };
  function route() {
    const [tab, asset, range] = location.hash.slice(1).split("/");
    if (tab === "main" && page) return;
    if (dirty && location.hash !== stableRoute) {
      const next = location.hash;
      window.history.replaceState(
        null,
        "",
        location.pathname + location.search + stableRoute,
      );
      if ($("month")) $("month").value = month;
      if ($("saved")) $("saved").value = "";
      ask(
        "Discard unsaved changes?",
        "Save your plan or add your expense before leaving to keep these changes.",
        "Discard changes",
        () => {
          dirty = false;
          location.hash = next;
        },
      );
      return;
    }
    stableRoute = location.hash;
    if ($("modal").open) $("modal").close();
    page = [
      "replay",
      "history",
      "budget",
      "classic",
      "stocks",
      "strategies",
      "status",
    ].includes(tab)
      ? tab
      : "markets";
    month = validMonth(asset) ? asset : localDay().slice(0, 7);
    symbol = Object.hasOwn(names, asset) ? asset : "BTC";
    period = ["1D", "1W", "1M"].includes(range) ? range : "1D";
    filter = page === "history" && Object.hasOwn(names, asset) ? asset : "";
    side = "buy";
    dirty = false;
    render();
    window.scrollTo(0, 0);
  }
  function render(msg = "") {
    stop();
    stop = () => {};
    current = null;
    for (const a of document.querySelectorAll("nav a")) {
      if (a.hash === "#" + (page === "stocks" ? "markets" : page))
        a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    }
    $("replaybody").hidden = page !== "replay";
    $("desk").hidden = page === "replay";
    $("desk").replaceChildren();
    if (page === "replay") return;
    $("desk").dataset.page = page;
    const title = {
      strategies: "Strategy lab",
      markets: "Paper trading",
      classic: "Classic terminal",
      stocks: "US stocks",
      status: "Service health",
      history: "Trade history",
      budget: "Monthly budget",
    }[page];
    $("desk").innerHTML =
      '<div class="mast"><div><small>' +
      (page === "status"
        ? "Operations"
        : page === "stocks"
          ? "Research &nbsp; / &nbsp; USD"
          : page === "budget"
            ? "Planning &nbsp; / &nbsp; CAD"
            : "Simulation &nbsp; / &nbsp; USD") +
      "</small><h1>" +
      title +
      '</h1></div><div class="syncbox"><span id="sync"></span>' +
      (signed
        ? '<button id="refresh">Refresh</button>'
        : '<button id="connect">Sign in to save</button>') +
      '</div></div><p id="feedback" role="status" hidden></p><div id="panel"></div>';
    if ($("refresh"))
      $("refresh").onclick = () =>
        dirty
          ? ask(
              "Refresh account?",
              "This discards unsaved edits.",
              "Refresh",
              () => session(true),
            )
          : session(true);
    if ($("connect")) $("connect").onclick = () => $("signin").click();
    if (!locked && !failed) {
      const p = portfolio(state.fills);
      if (page === "classic") classicPanel();
      else if (page === "status") statusPanel();
      else if (page === "strategies") explore($("panel"), location.hash);
      else if (page === "stocks") {
        const sym = location.hash.split("/")[1];
        stockPanel(Object.hasOwn(listings, sym) ? sym : "AAPL");
      } else if (page === "budget") budget();
      else if (page === "markets") markets(p);
      else historyPanel(p);
    } else
      put(
        "panel",
        locked ? "Loading account…" : "Refresh to load your saved data.",
      );
    if (page === "markets" && $("panel").querySelector(".switches")) {
      $("panel")
        .querySelector(".switches")
        .append($("desk").querySelector(".syncbox"));
    }
    if ($("resting")) {
      pendingOrders(state, { units, price, ask, commit }, page === "history");
      watchOrders();
    }
    status(msg);
  }
  function watchOrders() {
    const orders = [
      ...new Map(
        (state.orders || []).filter(open).map((o) => [o.source + o.symbol, o]),
      ).values(),
    ];
    if (!orders?.length) return;
    let ended = false,
      running = false,
      index = 0;
    const before = stop;
    const cycle = async () => {
      if (
        ended ||
        running ||
        locked ||
        failed ||
        document.hidden ||
        $("modal").open
      )
        return;
      running = true;
      const { symbol: s, source } = orders[index++ % orders.length];
      const a = { type: "check", symbol: s, source };
      const prev = revision,
        initial = state;
      try {
        let next;
        if (signed) next = await api(a);
        else {
          let q = current;
          if (!fresh(q) || q.symbol !== s || q.source !== source) {
            const r = await fetch("/api/markets/" + s + "/book", {
              credentials: "omit",
              cache: "no-store",
              signal: AbortSignal.timeout(9000),
            });
            if (!r.ok) throw Error();
            q = await r.json();
          }
          if (q.source !== source) throw Error();
          const value = apply(state, a, q);
          next = { state: value, unchanged: value === state };
        }
        if (ended || locked || prev !== revision || initial !== state) return;
        put("orderHealth", "Last check · " + time(Date.now()));
        if (next.unchanged) return;
        if (signed) {
          revision = next.revision;
          ch?.postMessage("changed");
        }
        const filled = next.state.fills.length > state.fills.length;
        state = next.state;
        if ($("modal").open) $("modal").close();
        render(
          filled
            ? "Paper order filled. See History for the final price."
            : "Order status updated.",
        );
      } catch (e) {
        if (ended || locked) return;
        if (e.status === 401) return logout();
        if (e.status === 412) {
          await session(true);
          return;
        }
        put("orderHealth", "Price unavailable · retrying");
      } finally {
        running = false;
      }
    };
    const timer = setInterval(cycle, 5500),
      first = setTimeout(cycle, 1250);
    stop = () => {
      ended = true;
      clearTimeout(first);
      clearInterval(timer);
      before();
    };
  }
  function metrics(p) {
    return (
      "<dl>" +
      stat("Paper cash", money(p.cash)) +
      stat(
        "Open cost basis",
        money(Object.values(p.holdings).reduce((v, h) => v + h.cost, 0)),
      ) +
      stat("Realized P&L", money(p.realized)) +
      stat("Fees paid", money(p.fees)) +
      "</dl>"
    );
  }
  function markets(p) {
    const held = p.holdings[symbol];
    $("panel").innerHTML =
      switcher(symbol) +
      '<div class="assets">' +
      Object.entries(names)
        .filter(([s]) => isStock(s) === isStock(symbol))
        .map(
          ([s, n]) =>
            "<a " +
            (symbol === s ? 'aria-current="true"' : "") +
            ' href="#markets/' +
            s +
            "/" +
            period +
            '">' +
            coin(s) +
            "<div><b>" +
            s +
            "</b><span>" +
            n +
            '</span></div><div class="spark" id="mini' +
            s +
            '"></div></a>',
        )
        .join("") +
      "</div>" +
      '<div class="workspace"><section class="chart"><div class="line"><strong>' +
      coin(symbol) +
      " " +
      names[symbol] +
      (isStock(symbol) ? " · Perp" : "") +
      ' / USD</strong><div class="toggle">' +
      ["1D", "1W", "1M"]
        .map(
          (i) =>
            '<a href="#markets/' +
            symbol +
            "/" +
            i +
            '" ' +
            (i === period ? 'aria-current="true"' : "") +
            ">" +
            i +
            "</a>",
        )
        .join("") +
      "</div></div>" +
      '<div class="mid"><span id="mark" class="big">—</span><span id="movement"></span><div class="toggle modes"><button id="lineMode" aria-label="Line chart" title="Line chart"><svg width="21" height="18" viewBox="0 0 22 18" aria-hidden="true"><path d="M1 15 8 7l5 4 8-9" fill="none" stroke="currentColor" stroke-width="2"/></svg></button><button id="candles" aria-label="Candlestick chart" title="Candlestick chart"><svg width="21" height="18" viewBox="0 0 22 18" stroke="currentColor" aria-hidden="true"><path d="M5 4v14m6-18v14m6-11v14"/><path stroke-width="4" d="M5 7v8m6-12v7m6-4v7"/></svg></button></div></div><div id="atPrice"></div><div class="field"><div id="plot">Loading price history…</div><div id="scale" aria-hidden="true"></div></div><div class="line axis" id="ticks"></div><div class="line key"><span id="venue">Connecting…</span><span id="seriesname"></span></div><a class="launch" href="#strategies/' +
      (symbol === "ETH" ? "ETH" : "BTC") +
      '">' +
      ribbons() +
      '<div><small>Strategy lab</small><b>Test six rules against buy &amp; hold</b></div><span aria-hidden="true">→</span></a></section>' +
      '<aside><div class="line"><h2>Order ticket</h2><small>Paper</small></div><div class="sides"><button id="buy">Buy</button><button id="sell">Sell</button></div><div class="line prices"><span>Bid <b id="bid">—</b></span><span>Ask <b id="ask">—</b></span></div>' +
      '<select name="orderType" id="orderType" aria-label="Order type"><option value="market">Market</option><option value="limit">Limit</option><option value="stop">Stop market</option><option value="stop-limit">Stop limit</option></select><div class="thresholds"><label hidden id="stLabel">Stop · USD<input type="number" inputmode="decimal" name="stopPx" id="stopPx" min="0.000001" step="0.000001"></label><label hidden id="liLabel">Limit · USD<input type="number" inputmode="decimal" name="limitPx" id="limitPx" min="0.000001" step="0.000001"></label></div>' +
      '<label for="qty">Quantity · ' +
      symbol +
      '<span id="available"></span></label><input id="qty" name="quantity" type="number" min="0.000001" step="0.000001" inputmode="decimal" autocomplete="off" placeholder="0.01…"><div class="fractions">' +
      [10, 25, 50, 100]
        .map((n) => '<button data-frac="' + n + '">' + n + "%</button>")
        .join("") +
      "</div>" +
      '<div class="pair"><span>Est. fee · 0.05%</span><b id="ticketfee">—</b></div><div class="pair"><span id="totalLabel">Estimated cost</span><b id="total">—</b></div><button class="primary full" id="reviewOrder" disabled>Review buy</button><p class="hint" id="orderHint"></p></aside></div>' +
      "<dl>" +
      stat("Portfolio value", "—", "marked") +
      stat("Paper cash", money(p.cash)) +
      stat("Total return", "—", "yieldPct") +
      stat("Realized P&L", money(p.realized)) +
      "</dl>" +
      '<div id="resting" hidden></div><div class="line"><h2>Positions</h2><a href="#history">View history →</a></div><div class="list">' +
      Object.entries(p.holdings)
        .filter(([, h]) => h.units)
        .map(
          ([s, h]) =>
            '<a class="row" href="#markets/' +
            s +
            "/" +
            period +
            '"><b>' +
            s +
            "</b><span>" +
            units(h.units) +
            " units</span><span>" +
            money(h.cost) +
            " basis</span><span " +
            ('id="unrealized' + s + '"') +
            ">Updating…</span></a>",
        )
        .join("") +
      "</div>" +
      '<p class="caption">' +
      (p.rows.length ? "" : "Your first paper buy will appear here. ") +
      "Value uses cash plus the latest bid for each holding, before exit fees. Other positions refresh every 8 seconds. Missing quotes pause totals.</p><details><summary>How prices &amp; fills work</summary><p>The headline is the bid/ask midpoint. Hyperliquid perpetual books provide reference prices. When unavailable, the app tries Kraken spot snapshots. Check the labels for each source. 1M covers 30 days. Returns use the first and last completed candles in view. This is a long-only cash simulation without leverage, funding, deposits or wallets. Buys fill at the ask, sells at the bid, up to the size shown by the book. Signed-in orders use a fresh server quote. Prices older than 12 seconds or over 0.5% from review are rejected. Orders never reach an exchange.</p></details>";
    if (isStock(symbol))
      document
        .querySelector(".assets")
        .insertAdjacentHTML(
          "afterend",
          '<p class="tickerWarning">Equity perpetual reference · Not shares · Prices can differ from the underlying stock. <a href="#stocks/' +
            symbol +
            '">View stock chart ↗</a></p>',
        );
    const available = free(state, symbol);
    const readPx = (id) => Math.round($(id).valueAsNumber * 1e6);
    function ticket() {
      const kind = $("orderType").value;
      const advanced = kind !== "market";
      const useLimit = kind.includes("limit"),
        useStop = kind.includes("stop");
      $("liLabel").hidden = !useLimit;
      $("stLabel").hidden = !useStop;
      const buy = side === "buy",
        q = fresh(current) ? current : null;
      for (const s of ["buy", "sell"])
        $(s).setAttribute("aria-pressed", s === side);
      put(
        "available",
        buy ? money(available.cash) : units(available.units) + " held",
      );
      put("totalLabel", buy ? "Estimated cost" : "Est. proceeds");
      put("reviewOrder", "Review " + side);
      const u = Math.round($("qty").valueAsNumber * 1e6);
      const ok =
        $("qty").validity.valid &&
        Number.isSafeInteger(u) &&
        u > 0 &&
        u <= 1e12;
      const px = buy ? q?.ask : q?.bid;
      const estimate = useLimit
        ? readPx("limitPx")
        : useStop
          ? readPx("stopPx")
          : px;
      const n =
        q &&
        ok &&
        Number.isSafeInteger(estimate) &&
        estimate > 0 &&
        estimate <= 1e13
          ? gross(u, estimate)
          : 0;
      put("ticketfee", n ? money(fee(n)) : "—");
      put("total", n ? money(n + (buy ? 1 : -1) * fee(n)) : "—");
      const order = {
        id: crypto.randomUUID(),
        type: advanced ? "submit" : "trade",
        kind,
        limit: useLimit ? readPx("limitPx") : 0,
        stop: useStop ? readPx("stopPx") : 0,
        symbol,
        side,
        units: u,
        reference: px,
        source: q?.source,
      };
      let message = !q
        ? "Waiting for a fresh quote…"
        : !ok
          ? "Enter up to 6 decimal places."
          : "";
      if (!message)
        try {
          apply(state, order, q);
        } catch (e) {
          message = e.message;
        }
      put(
        "orderHint",
        message ||
          (buy ? "Ask" : "Bid") +
            " size · " +
            units(buy ? q.buySize : q.sellSize) +
            " " +
            symbol,
      );
      $("reviewOrder").disabled = !!message || locked || failed;
      return order;
    }
    for (const s of ["buy", "sell"])
      $(s).onclick = () => {
        side = s;
        $("qty").value = "";
        ticket();
      };
    $("qty").oninput = ticket;
    $("orderType").onchange = ticket;
    $("limitPx").oninput = $("stopPx").oninput = ticket;
    for (const b of document.querySelectorAll("[data-frac]"))
      b.onclick = () => {
        if (!fresh(current)) return;
        const max =
          side === "sell"
            ? available.units
            : Math.floor(
                (available.cash * 1e10) /
                  ($("orderType").value.includes("limit")
                    ? readPx("limitPx") || current.ask
                    : $("orderType").value === "stop"
                      ? readPx("stopPx") || current.ask
                      : current.ask) /
                  1.0005,
              );
        $("qty").value = (
          Math.floor((max * Number(b.dataset.frac)) / 100) / 1e6
        ).toFixed(6);
        ticket();
      };
    $("reviewOrder").onclick = () => {
      const o = ticket(),
        q = current;
      if ($("reviewOrder").disabled) return;
      if (o.type === "submit") {
        const info =
          styles[o.kind] +
          " · " +
          o.side +
          " " +
          units(o.units) +
          " " +
          symbol +
          (o.stop ? " · Stop " + price(o.stop) : "") +
          (o.limit ? " · Limit " + price(o.limit) : "") +
          ". " +
          o.source +
          (signed
            ? ". Saved orders can fill while you’re away, even after sign-out. Background checks are periodic and may miss price changes."
            : ". Leave Markets or History open for guest orders.") +
          " Expires in 24 hours. Stop prices are not guaranteed.";
        return ask("Place paper order?", info, "Place order", async () => {
          let latest = current;
          if (!fresh(latest)) {
            try {
              const r = await fetch("/api/markets/" + o.symbol + "/book", {
                credentials: "omit",
                cache: "no-store",
                signal: AbortSignal.timeout(9500),
              });
              if (!r.ok) throw Error();
              latest = await r.json();
            } catch {
              return status(
                "No fresh quote. Review the order again when prices resume.",
              );
            }
            if (
              !fresh(latest) ||
              latest.source !== o.source ||
              symbol !== o.symbol ||
              page !== "markets"
            )
              return status("The quote changed. Review the order again.");
          }
          return commit(o, "Order placed. Review open orders below.", latest);
        });
      }
      const updateClock = () => {
        const seconds = Math.max(
          0,
          Math.ceil((q.at + 12000 - Date.now()) / 1000),
        );
        put(
          "clock",
          seconds
            ? "Quote expires in " + seconds + "s"
            : "Quote expired. Review the latest price before confirming.",
        );
        put("confirm", seconds ? "Confirm " + o.side : "Refresh quote");
      };
      ask(
        "Confirm paper " + side + "?",
        units(o.units) +
          " " +
          symbol +
          " at about " +
          price(o.reference) +
          " · " +
          q.source +
          ". " +
          $("totalLabel").textContent +
          " " +
          $("total").textContent +
          " including fees. Up to 0.5% price change. No real money moves.",
        "Confirm " + side,
        () => {
          if (!fresh(q)) {
            if (fresh(current)) $("reviewOrder").click();
            else
              status(
                "Waiting for a fresh quote. Review the order again when prices resume.",
              );
            return;
          }
          return commit(
            o,
            "Paper " + o.side + " filled. See History for the final price.",
            q,
          );
        },
      );
      const clock = document.createElement("p");
      clock.id = "clock";
      $("gis").replaceChildren(clock);
      updateClock();
      const watch = setInterval(() => {
        if (clock.isConnected && $("modal").open) updateClock();
        else clearInterval(watch);
      }, 250);
    };
    const positions = Object.entries(p.holdings).filter(([, h]) => h.units);
    const marks = new Map();
    let retired = false;
    async function markOthers() {
      if (document.hidden || retired) return;
      await Promise.all(
        positions.map(async ([s]) => {
          if (s === symbol) return;
          try {
            const r = await fetch("/api/markets/" + s + "/book", {
              credentials: "omit",
              signal: AbortSignal.timeout(7600),
            });
            if (!r.ok) return;
            const snap = await r.json();
            if (snap.symbol === s && fresh(snap) && !retired)
              marks.set(s, snap);
          } catch {}
        }),
      );
      if (!retired) totals();
    }
    function totals() {
      let equity = p.cash,
        complete = true;
      for (const [asset, h] of positions) {
        const b = marks.get(asset);
        const v = fresh(b) ? gross(h.units, b.bid) : null;
        if (v === null) complete = false;
        else equity += v;
        put(
          "unrealized" + asset,
          v === null ? "Quote pending" : money(v - h.cost) + " · " + b.source,
        );
      }
      put("marked", complete ? money(equity) : "—");
      put(
        "yieldPct",
        complete ? ((equity - 1000000) / 10000).toFixed(2) + "%" : "—",
      );
    }
    markOthers();
    const refreshMarks = setInterval(markOthers, 8000);
    function paint(q) {
      current = q;
      if ($("venue")) $("venue").dataset.live = String(!!q);
      put("mark", q ? price((q.ask + q.bid) / 2) : "—");
      put("bid", q ? price(q.bid) : "—");
      put("ask", q ? price(q.ask) : "—");
      put(
        "venue",
        q
          ? q.source + " · " + q.mode + " · " + time(q.at)
          : "Waiting for a fresh quote…",
      );
      marks.set(symbol, q);
      totals();
      ticket();
    }
    ticket();
    const stopTape = tape(symbol, period);
    const start = () =>
      stream(symbol, period, paint, (data) => {
        if (data) {
          graph(data);
          drawTape(symbol, data.points);
        } else {
          const empty = document.createElement("div");
          empty.id = "plot";
          $("plot").replaceWith(empty);
          put("atPrice", "");
          put("scale", "");
          $("candles").disabled = $("lineMode").disabled = true;
          put("plot", "Price history unavailable. Retrying…");
          for (const id of ["movement", "seriesname", "ticks"]) put(id, "");
        }
      });
    let cancel = document.hidden ? null : start();
    const visibility = () => {
      cancel?.();
      paint(null);
      cancel = document.hidden ? null : start();
      if (!document.hidden) markOthers();
    };
    document.addEventListener("visibilitychange", visibility);
    stop = () => {
      retired = true;
      stopTape();
      clearInterval(refreshMarks);
      cancel?.();
      document.removeEventListener("visibilitychange", visibility);
    };
  }

  function historyPanel(p) {
    const rows = p.rows.filter((r) => !filter || r.symbol === filter).reverse();
    $("panel").innerHTML =
      metrics(p) +
      '<div id="resting" hidden></div>' +
      '<div class="line bar"><label>Show <select name="filter" id="filter"><option value="">All assets</option>' +
      Object.keys(names)
        .map((s) => "<option>" + s + "</option>")
        .join("") +
      '</select></label><div class="line"><button id="tradeCSV">Export CSV</button><button data-write id="wipe">Reset Portfolio</button></div></div><div id="trades" class="list"></div><button id="more" hidden>Show more</button><p class="caption">Times shown in your time zone. Realized P&L uses average cost including fees. Totals cover the full portfolio. Export covers the selected asset.</p>';
    $("filter").value = filter;
    $("filter").onchange = (e) => (location.hash = "history/" + e.target.value);
    $("tradeCSV").disabled = !rows.length;
    $("wipe").hidden = !p.rows.length && !state.orders?.length;
    if (!rows.length)
      $("trades").innerHTML =
        '<div class="empty">No fills here yet. <a href="#markets">Practice a trade →</a></div>';
    let shown = 0;
    function more() {
      $("trades").insertAdjacentHTML(
        "beforeend",
        rows
          .slice(shown, shown + 25)
          .map(
            (r) =>
              '<div class="row"><div><b>' +
              r.side.toUpperCase() +
              " · " +
              r.symbol +
              "</b><p>" +
              new Date(r.at).toLocaleString() +
              "</p></div><div>" +
              units(r.units) +
              " × " +
              price(r.px) +
              "<p>" +
              r.source +
              "</p></div><div>" +
              money(r.amount) +
              "<p>" +
              money(r.fee) +
              " fee</p></div><div>" +
              money(r.cash) +
              " cash<p>" +
              (r.side === "sell"
                ? money(r.pnl) + " realized"
                : "Position added") +
              "</p></div></div>",
          )
          .join(""),
      );
      shown += 25;
      $("more").hidden = shown >= rows.length;
    }
    more();
    $("more").onclick = more;
    $("tradeCSV").onclick = () =>
      csv("trades", [
        [
          "utc",
          "symbol",
          "side",
          "units",
          "price_usd",
          "fee_usd",
          "cash_usd",
          "realized_usd",
          "venue",
          "quote_utc",
          "order_id",
          "order_type",
        ],
        ...rows.map((r) => [
          new Date(r.at).toISOString(),
          r.symbol,
          r.side,
          r.units / 1e6,
          r.px / 1e6,
          r.fee / 100,
          r.cash / 100,
          r.pnl / 100,
          r.source,
          new Date(r.quotedAt).toISOString(),
          r.id,
          r.kind || "market",
        ]),
      ]);
    $("wipe").onclick = () =>
      ask(
        "Reset paper portfolio?",
        "Delete all orders and paper trades across every asset and start with $10,000. Your budget and replays stay intact. Export your history first to keep a copy.",
        "Delete all fills",
        () => commit({ type: "reset" }, "Paper portfolio reset."),
      );
  }
  function budget() {
    const plan = state.months[month],
      expenses = plan?.expenses || [],
      spent = (k) =>
        expenses.reduce(
          (v, e) => v + (k === undefined || e.kind === k ? e.amount : 0),
          0,
        );
    const limits = plan?.limits || kinds.map(() => 0);
    const today = localDay();
    const monthText = new Date(month + "-01T12:00").toLocaleDateString([], {
      month: "long",
      year: "numeric",
    });
    const field = (id, label, val) =>
      '<label for="' +
      id +
      '">' +
      label +
      '</label><input type="number" min="0" step=".01" max="10000000" autocomplete="off" inputmode="decimal" placeholder="0.00…" name="' +
      id +
      '" id="' +
      id +
      '" value="' +
      (val ? val / 100 : "") +
      '">';
    const amt = (id) => Math.round(($(id).valueAsNumber || 0) * 100);
    const list = Object.keys(state.months).sort().reverse();
    $("panel").innerHTML =
      '<div class="line bar"><input aria-label="Budget month" id="month" name="month" type="month" value="' +
      month +
      '" min="2000-01" max="2099-12"><select id="saved" name="saved" aria-label="Saved months"><option value="">Saved months (' +
      list.length +
      ")</option>" +
      list.map((m) => "<option>" + m + "</option>").join("") +
      "</select></div>" +
      (plan
        ? "<dl>" +
          stat("Income", money(plan.income)) +
          stat("Spent", money(spent())) +
          stat("Savings target", money(plan.goal)) +
          stat("Left after target", money(plan.income - plan.goal - spent())) +
          "</dl>"
        : "") +
      '<div id="planTools"></div><div class="workspace budgetgrid"><section class="sheet"><div class="line"><h2>' +
      monthText +
      '</h2><button id="edit" ' +
      (!plan ? "hidden" : "") +
      ">Edit plan</button></div>" +
      '<form id="plan" ' +
      (plan ? "hidden" : "") +
      '><p class="caption">Set take-home income and a savings target. Assign the rest to category limits or leave a buffer.</p><div class="fields">' +
      [
        field("income", "Take-home pay", plan?.income),
        field("goal", "Savings target", plan?.goal),
        ...kinds.map((k, i) => field("cap" + i, k, limits[i])),
      ]
        .map((x) => "<div>" + x + "</div>")
        .join("") +
      '</div><div class="pair"><span>Unassigned</span><b id="buffer"></b></div><button class="primary full" data-write>Save plan</button></form>' +
      '<div id="progress" ' +
      (!plan ? "hidden" : "") +
      ">" +
      kinds
        .map((k, i) => {
          const n = spent(i),
            v = limits[i],
            left = v - n;
          return (
            '<div class="pair"><b>' +
            k +
            '</b><span class="' +
            (left < 0 ? "over" : "") +
            '">' +
            money(n) +
            " / " +
            money(v) +
            (left < 0 ? " · " + money(-left) + " over" : "") +
            '</span></div><progress aria-label="' +
            k +
            ' spent" max="' +
            (v || 1) +
            '" value="' +
            Math.min(n, v || 1) +
            '"></progress>'
          );
        })
        .join("") +
      "</div></section>" +
      '<aside><h2>Record spending</h2><form id="add"><fieldset ' +
      (!plan ? "disabled" : "") +
      '><label for="kind">Category</label><select id="kind" name="kind">' +
      kinds.map((k) => "<option>" + k + "</option>").join("") +
      "</select>" +
      field("amount", "Amount · CAD") +
      '<label for="day">Date</label><input name="day" id="day" type="date" required value="' +
      (month === today.slice(0, 7) ? today : month + "-01") +
      '"><button class="primary full" data-write>Add expense</button></fieldset></form><p class="caption">' +
      (!plan ? "Save a plan before recording expenses. " : "") +
      "Your budget is independent of paper trading. Use practice amounts.</p></aside></div>" +
      '<div class="line bar"><h2>Expenses</h2><div class="line" ' +
      (!plan ? "hidden" : "") +
      '><button id="budgetCSV">Export CSV</button><button id="clearMonth" data-write>Delete Month</button></div></div><div class="list">' +
      (expenses.length
        ? [...expenses]
            .reverse()
            .sort((a, b) => b.day.localeCompare(a.day))
            .map(
              (e) =>
                '<div class="row"><b>' +
                kinds[e.kind] +
                "</b><span>" +
                e.day +
                "</span><span>" +
                money(e.amount) +
                '</span><button data-write data-remove="' +
                e.id +
                '">Remove</button></div>',
            )
            .join("")
        : "<p>No expenses recorded for this month.</p>") +
      "</div>";
    planTools(state, month, today, { commit, ask, money, dirty: () => dirty });
    $("income").required = $("amount").required = true;
    $("income").min = $("amount").min = "0.01";
    for (const key of ["month", "saved"])
      $(key).onchange = (e) => {
        if (validMonth(e.target.value))
          location.hash = "budget/" + e.target.value;
      };
    $("edit").onclick = () => {
      if (dirty && $("plan").hidden) {
        status("Add or clear your expense before editing the plan.");
        return;
      }
      $("plan").hidden = !$("plan").hidden;
      $("progress").hidden = !$("plan").hidden;
      $("add").querySelector("fieldset").disabled = !$("plan").hidden;
      put("edit", $("plan").hidden ? "Edit plan" : "Cancel");
      if ($("plan").hidden) {
        dirty = false;
        render();
      }
    };
    const values = () => kinds.map((_, i) => amt("cap" + i));
    const draft = !signed && !plan;
    let example = false;
    const bar = document.createElement("section");
    bar.className = "allocation";
    bar.setAttribute("aria-label", "Planned allocation");
    bar.innerHTML = '<div class="allocation-track" aria-hidden="true"></div><div class="allocation-key"></div><p id="balanceHint" role="status"></p>';
    $("buffer").parentElement.before(bar);
    if (draft) {
      const button = document.createElement("button");
      button.id = "tryPlan";
      button.type = "button";
      button.textContent = "Try a sample month";
      $("plan").querySelector(".fields").before(button);
      button.onclick = () => {
        if (dirty && !example) return;
        example = !example;
        const sample = [3500, 600, 1300, 400, 150, 160, 310, 280];
        ["income", "goal", ...kinds.map((_,i) => "cap"+i)].forEach((key,i) => {
          $(key).value = example ? String(sample[i]) : "";
        });
        dirty = example;
        button.textContent = example ? "Clear sample" : "Try a sample month";
        compute();
      };
    }
    function compute() {
      const earnings = amt("income"), saving = amt("goal");
      const assigned = values().reduce((a, b) => a + b, 0);
      const left = earnings - saving - assigned;
      put("buffer", money(left));
      $("buffer").classList.toggle("over", left < 0);
      const parts = [["Spending",assigned,"#8dbbff"],["Savings",saving,"var(--accent)"],["Buffer",Math.max(0,left),"#c7acf8"]];
      const total = Math.max(1, earnings, saving+assigned);
      bar.querySelector(".allocation-track").innerHTML = parts.map(([,value,hue]) =>
        `<i style="width:${Math.max(0,100*value/total)}%;background:${hue}"></i>`).join("");
      bar.querySelector(".allocation-key").innerHTML = parts.map(([label,value,hue]) =>
        `<b style="--hue:${hue}">${label} ${money(value)}</b>`).join("");
      put("balanceHint", left < 0 ? "Over income by " + money(-left) + ". Reduce limits or the savings target." :
        earnings > 0 ? (example ? "Sample only. " : "") + (100*saving/earnings).toFixed(1) + "% of take-home pay goes to savings. " +
          (left > 0 ? "The buffer covers unplanned expenses." : "Every dollar is assigned.") :
          "Enter income to preview your savings rate.");
    }
    compute();
    $("plan").oninput = () => {
      example = false;
      if ($("tryPlan")) $("tryPlan").hidden = true;
      dirty = true;
      compute();
    };
    $("add").oninput = () => (dirty = !!$("amount").value);
    $("plan").onsubmit = (e) => {
      e.preventDefault();
      commit(
        {
          type: "plan",
          month,
          income: amt("income"),
          goal: amt("goal"),
          limits: values(),
        },
        "Budget saved.",
      );
    };
    $("add").onsubmit = (e) => {
      e.preventDefault();
      commit(
        {
          type: "expense",
          id: crypto.randomUUID(),
          month,
          day: $("day").value,
          kind: $("kind").selectedIndex,
          amount: amt("amount"),
        },
        "Expense recorded.",
      );
    };
    $("clearMonth").onclick = () =>
      ask(
        "Delete " + monthText + "?",
        "Permanently remove the monthly plan and all its expenses.",
        "Delete Month",
        () => commit({ type: "clear", month }, "Month deleted."),
      );
    for (const el of document.querySelectorAll("[data-remove]"))
      el.onclick = () =>
        ask(
          "Remove expense?",
          "This will restore the amount to your remaining budget.",
          "Remove",
          () =>
            commit(
              { type: "remove", month, id: el.dataset.remove },
              "Expense removed.",
            ),
        );
    $("budgetCSV").onclick = () =>
      csv(month, [
        ["month", "type", "category", "date", "CAD"],
        [month, "income", "", "", plan.income / 100],
        [month, "target", "", "", plan.goal / 100],
        ...kinds.map((k, i) => [month, "limit", k, "", limits[i] / 100]),
        ...(plan.bills || []).map((b) => [
          month,
          "reserved",
          kinds[b.kind],
          b.day,
          b.amount / 100,
        ]),
        ...expenses.map((e) => [
          month,
          "expense",
          kinds[e.kind],
          e.day,
          e.amount / 100,
        ]),
      ]);
  }
  // Revalidate after returning from another device without overwriting a draft.
  document.addEventListener("visibilitychange", async () => {
    if (document.hidden || !signed || locked) return;
    const start = epoch,
      prior = revision;
    try {
      const result = await api();
      if (
        epoch !== start ||
        revision !== prior ||
        locked ||
        result.revision === prior
      )
        return;
      if (dirty || $("modal").open || $("qty")?.value) {
        status(
          "Your account changed on another device. Refresh before continuing.",
        );
        return;
      }
      revision = result.revision;
      state = result.state;
      failed = false;
      render("Loaded the latest account changes.");
    } catch (e) {
      if (epoch === start && e.status === 401) logout();
    }
  });
  window.addEventListener("hashchange", route);
  window.addEventListener("beforeunload", (e) => {
    if (dirty) {
      e.preventDefault();
      e.returnValue = true;
    }
  });
  window.addEventListener("pageshow", (e) => {
    if (e.persisted && signed) session(true);
  });
  route();
  return { session };
}
