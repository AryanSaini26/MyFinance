import { account, totals, reduce } from "./engine.mjs";
const $ = (id) => document.getElementById(id),
  all = (q) => [...document.querySelectorAll(q)],
  cash = (c) =>
    (c < 0 ? "−" : "") +
    "$" +
    (Math.abs(c) / 100).toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }),
  tone = (n) => (n < 0 ? "down" : "up"),
  pct = (v) => (v >= 0 ? "+" : "") + v.toFixed(2) + "%",
  time = (t) => new Date(t).toISOString().slice(11, 19);
const tickers = ["AAPL", "NVDA", "MSFT", "AMZN", "JPM", "XOM", "GOOG", "TSLA"],
  sectors = [
    "Tech",
    "Chips",
    "Tech",
    "Retail",
    "Banks",
    "Energy",
    "Media",
    "Auto",
  ],
  starts = [18600, 13950, 41500, 21200, 23200, 11450, 17500, 24100];
let s = tickers[0],
  side = "buy",
  tab = "Positions",
  live = false,
  stop,
  paused = false,
  state,
  events,
  cursor,
  frame,
  history,
  feed = "",
  fresh = {},
  stats = {},
  vol = {},
  trades = new Set(),
  pending = false,
  conflict = false;
const key = () =>
  "mf.terminal.1." + (live ? "iex" : "demo") + $("book").selectedIndex;
const note = (t) => ($("insight").textContent = t);
function persist() {
  if (conflict) return;
  try {
    localStorage.setItem(key(), JSON.stringify(live ? state : events));
  } catch {
    note("Storage unavailable. Keep this tab open.");
  }
}
window.addEventListener("storage", (e) => {
  if (e.key === key()) {
    conflict = true;
    paused = true;
    stop?.();
    note("Another tab changed this book. Reload before trading.");
    draw();
  }
});
function build() {
  state = account(key());
  history = {};
  frame = 0;
  for (const e of events.slice(0, cursor)) apply(e);
}
function switchBook() {
  paused = live;
  fresh = {};
  vol = {};
  trades.clear();
  conflict = false;
  let saved;
  try {
    saved = JSON.parse(localStorage.getItem(key()));
  } catch {}
  events = !live && Array.isArray(saved) ? saved : [];
  cursor = events.length;
  build();
  if (live && saved?.id === key()) state = saved;
  if (!live && !events.length) {
    for (let j = 0; j < 320; j++) tick(false);
    persist();
  }
  note(
    live
      ? "Waiting for fresh quotes."
      : "Synthetic prices · Choose a side, place an order and step forward.",
  );
  select(s);
}
function record(q) {
  if (!reduce(state, { type: "quote", q })) return;
  const h = (history[q.symbol] ??= []);
  h.push(q);
  if (h.length > 1500) h.shift();
}
function apply(e) {
  if (e.type !== "tick") {
    reduce(state, e);
    return;
  }
  frame++;
  tickers.forEach((symbol, i) => {
    const x = frame + i * 41;
    const mid =
      starts[i] +
      Math.round(
        72 * Math.sin(x * 0.108) +
          13 * Math.sin(x * 0.33) +
          9 * Math.sin(x * 17.83) +
          x * 0.63 * Math.cos(i * 2),
      );
    const stamp = Date.UTC(2026, 0, 5, 14, 30) + frame * 1000;
    const q = {
      symbol,
      time: stamp,
      key: String(stamp),
      bid: mid - 1,
      ask: mid + 1,
      bids: 2 + (x % 11),
      asks: frame === 321 ? 3 : 7 + (x % 10),
    };
    record(q);
    if (e.repeat) record(q);
  });
}
function append(e, save = true) {
  apply(e);
  events.length = cursor;
  events.push(e);
  cursor++;
  if (save) persist();
}
function tick(save = true) {
  if (live || conflict) return;
  if (frame >= 1800) {
    paused = true;
    note("Session complete. Replay the timeline or reset the book.");
    return;
  }
  append({ type: "tick" }, save);
}
function chooseTab(t) {
  tab = t;
  draw();
}
function select(symbol) {
  s = symbol;
  const q = state.quotes[s];
  $("price").value = q
    ? ((side === "buy" ? q.ask : q.bid) / 100).toFixed(2)
    : "";
  draw();
}
function ready() {
  return (
    !conflict &&
    !!state.quotes[s] &&
    (!live ||
      (feed === "IEX" && fresh[s] && Date.now() - state.quotes[s].time < 15000))
  );
}
function ticket() {
  const q = state.quotes[s],
    qty = Number($("qty").value),
    kind = $("kind").value;
  $("trigger").hidden = kind === "market";
  $("trigger").firstChild.nodeValue =
    kind === "stop" ? "Stop price" : "Limit price";
  $("price").required = kind !== "market";
  $("price").disabled = kind === "market";
  $("buy").setAttribute("aria-pressed", side === "buy");
  $("sell").setAttribute("aria-pressed", side === "sell");
  $("place").className = "primary " + side;
  $("place").disabled = !ready();
  $("place").textContent = (side === "buy" ? "Buy " : "Sell ") + qty + " " + s;
  $("estimate").textContent = q
    ? "Est. " +
      cash(
        qty *
          (kind === "market"
            ? side === "buy"
              ? q.ask
              : q.bid
            : Math.round(100 * Number($("price").value))),
      )
    : "Awaiting quote";
  $("hint").textContent =
    live && !ready()
      ? "Paused · waiting for a fresh IEX quote"
      : "Next fresh quote · Good until cancelled";
}
function transact(e) {
  if (conflict) return;
  try {
    if (live) {
      reduce(state, e);
      persist();
    } else append(e);
    note(
      e.type === "cancel"
        ? "Remainder cancelled."
        : paused && !live
          ? "Accepted. Press Step to process the next quote."
          : "Accepted for the next quote.",
    );
    chooseTab("Orders");
  } catch (err) {
    note(err.message);
  }
}
$("ticket").onsubmit = (e) => {
  e.preventDefault();
  if (!ready()) return;
  transact({
    type: "order",
    time: live ? Date.now() : state.quotes[s].time,
    ticket: {
      symbol: s,
      side,
      qty: Number($("qty").value),
      kind: $("kind").value,
      trigger: Math.round(100 * Number($("price").value)),
    },
  });
};
for (const id of ["buy", "sell"])
  $(id).onclick = () => {
    side = id;
    select(s);
  };
for (const id of ["kind", "price", "qty"]) $(id).oninput = ticket;
function chart(h) {
  const step = Number($("period").value),
    bars = [];
  for (let i = 0; i < h.length; i += step) {
    const rows = h.slice(i, i + step),
      v = rows.map((q) => (q.bid + q.ask) / 2);
    bars.push({
      o: v[0],
      c: v.at(-1),
      hi: Math.max(...v),
      lo: Math.min(...v),
      size: rows.reduce((a, q) => a + q.bids + q.asks, 0),
      t: rows[0].time,
    });
  }
  const b = bars.slice(-70),
    last = b.at(-1);
  $("chart").setAttribute(
    "viewBox",
    innerWidth < 660 ? "0 0 460 336" : "0 0 720 336",
  );
  const w = innerWidth < 660 ? 382 : 640;
  if (!last) {
    $("chart").innerHTML =
      '<text x="20" y="160" fill="var(--mut)">Waiting for fresh quotes</text>';
    $("ohlc").textContent = "No ticks yet";
    return;
  }
  const lo = Math.min(...b.map((x) => x.lo)) - 2,
    hi = Math.max(...b.map((x) => x.hi)) + 2,
    max = Math.max(...b.map((x) => x.size)),
    y = (v) => 18 + (220 * (hi - v)) / (hi - lo),
    dx = w / Math.max(15, b.length);
  let svg = "";
  for (let i = 0; i <= 4; i++) {
    const p = hi - (i * (hi - lo)) / 4;
    svg +=
      '<path d="M8 ' +
      y(p) +
      "h" +
      w +
      '" stroke="var(--line)"/><text x="' +
      (w + 13) +
      '" y="' +
      (y(p) + 4) +
      '">' +
      cash(p) +
      "</text>";
  }
  b.forEach(({ o, c, hi, lo, size, t }, i) => {
    const x = 8 + (i + 0.5) * dx,
      color = "var(--" + tone(c - o) + ")",
      width = Math.max(2, dx * 0.68);
    svg +=
      '<g fill="' +
      color +
      '"><title>' +
      time(t) +
      " UTC · " +
      cash(c) +
      '</title><path stroke="' +
      color +
      '" d="M' +
      x +
      " " +
      y(hi) +
      "V" +
      y(lo) +
      '"/><rect x="' +
      (x - width / 2) +
      '" width="' +
      width +
      '" y="' +
      y(Math.max(o, c)) +
      '" height="' +
      Math.max(1.5, Math.abs(y(c) - y(o))) +
      '"/><rect x="' +
      (x - width / 2) +
      '" width="' +
      width +
      '" y="' +
      (300 - (46 * size) / max) +
      '" height="' +
      (46 * size) / max +
      '" opacity=".46"/></g>';
    if (i % Math.ceil(b.length / 4) === 0)
      svg +=
        '<text x="' + Math.min(w - 53, x) + '" y="322">' + time(t) + "</text>";
  });
  $("chart").innerHTML =
    '<g fill="var(--mut)" font-family="monospace" font-size="12">' +
    svg +
    '<path d="M8 ' +
    y(last.c) +
    "h" +
    w +
    '" stroke="var(--accent)" stroke-dasharray="4 5"/></g>';
  $("ohlc").textContent =
    "O " +
    cash(last.o) +
    "   H " +
    cash(last.hi) +
    "   L " +
    cash(last.lo) +
    "   C " +
    cash(last.c) +
    " · " +
    (live ? "Volume " + (vol[s] || 0).toLocaleString() : "Size " + last.size);
}
function table() {
  const a = state,
    rows = [],
    fields = {
      Positions: "Ticker|Shares|Avg cost|Bid|Value|Open P&L|Realized",
      Orders: "Order|Symbol|Side|Type|Price|Filled|Status|Action",
      Fills: "Time UTC|Symbol|Side|Shares|Price|Value",
      Research: "Symbol|Sector|EPS|P/E|Cap ($B)|Source",
      Earnings: "Symbol|Earnings date|Source",
    };
  if (tab === "Positions")
    for (const [name, p] of Object.entries(a.positions)) {
      const bid = a.quotes[name].bid;
      rows.push([
        name,
        p.qty,
        p.qty ? cash(p.cost / p.qty) : "—",
        cash(bid),
        cash(p.qty * bid),
        cash(p.qty * bid - p.cost),
        cash(p.realized),
      ]);
    }
  if (tab === "Orders")
    for (const o of a.orders.slice(-100).reverse())
      rows.push([
        o.id,
        o.symbol,
        o.side,
        o.kind,
        o.kind === "market" ? "—" : cash(o.trigger),
        o.qty - o.left + " / " + o.qty,
        o.status === "open" && o.left < o.qty ? "partial" : o.status,
        o.status === "open"
          ? '<button data-cancel="' + o.id + '">Cancel</button>'
          : "—",
      ]);
  if (tab === "Fills")
    for (const f of a.fills.slice(-100).reverse())
      rows.push([
        time(f.time),
        f.symbol,
        f.side,
        f.qty,
        cash(f.price),
        cash(f.qty * f.price),
      ]);
  if (tab === "Research" || tab === "Earnings")
    tickers.forEach((name, i) => {
      const [eps, cap, date] = live
          ? stats[name] || []
          : [6 + i * 0.82, 1660 + i * 55, "2026-02-" + (12 + i)],
        source = live ? "Local CSV" : "Synthetic";
      if (!eps && eps !== 0) return;
      rows.push(
        tab === "Research"
          ? [
              name,
              sectors[i],
              eps.toFixed(2),
              eps > 0 && a.quotes[name]
                ? (a.quotes[name].bid / 100 / eps).toFixed(1)
                : "—",
              cap,
              source,
            ]
          : [name, date, source],
      );
    });
  if (tab === "Earnings") rows.sort((a, b) => a[1].localeCompare(b[1]));
  for (const b of all("[data-tab]"))
    b.classList.toggle("chosen", tab === b.dataset.tab);
  const grid = $("grid"),
    html =
      "<table><thead><tr>" +
      fields[tab]
        .split("|")
        .map((f) => "<th>" + f + "</th>")
        .join("") +
      "</tr></thead><tbody>" +
      rows
        .map(
          (r) => "<tr>" + r.map((v) => "<td>" + v + "</td>").join("") + "</tr>",
        )
        .join("") +
      "</tbody></table>" +
      (!rows.length ? "<p>No " + tab.toLowerCase() + " yet.</p>" : "") +
      (live && ["Research", "Earnings"].includes(tab)
        ? '<p>Import symbol, EPS, cap in billions, earnings date <input aria-label="Fundamentals CSV" type="file" accept=".csv" id="csv"></p>'
        : "");
  if (grid.dataset.html !== html) {
    grid.innerHTML = html;
    grid.dataset.html = html;
  }
}
$("grid").onchange = async (e) => {
  const file = e.target.files?.[0];
  if (!file || file.size > 50000) return;
  const incoming = {};
  for (const line of (await file.text()).trim().split(/\r?\n/)) {
    const [name, eps, cap, date] = line.split(",");
    if (
      tickers.includes(name) &&
      eps &&
      cap &&
      Number.isFinite(+eps) &&
      Number.isFinite(+cap) &&
      /^\d{4}-\d{2}-\d{2}$/.test(date) &&
      Number.isFinite(Date.parse(date))
    )
      incoming[name] = [+eps, +cap, date];
  }
  stats = incoming;
  note(Object.keys(stats).length + " research rows imported");
  table();
};
function draw() {
  const a = state,
    t = totals(a),
    q = a.quotes[s],
    h = history[s] || [];
  $("metrics").innerHTML = [
    ["Net equity", t.equity],
    ["Cash", a.cash],
    ["Market value", t.exposure],
    ["Open P&L", t.open],
    ["Realized P&L", a.realized],
  ]
    .map(
      ([k, v], i) =>
        "<div><small>" +
        k +
        '</small><b class="' +
        (i > 2 ? tone(v) : "") +
        '">' +
        cash(v) +
        "</b></div>",
    )
    .join("");
  const movers = tickers
    .map((n, i) => {
      const p = a.quotes[n],
        start = history[n]?.[0]?.bid;
      return { n, i, p, d: p && start ? 100 * (p.bid / start - 1) : 0 };
    })
    .sort((a, b) => b.d - a.d);
  $("watch").innerHTML = movers
    .map(
      ({ n, p, d }) =>
        '<button data-name="' +
        n +
        '" class="' +
        (n === s ? "chosen" : "") +
        '"><strong>' +
        n +
        "</strong><span>" +
        (p ? cash(p.bid) : "—") +
        '</span><span class="' +
        tone(d) +
        '">' +
        (live && (!fresh[n] || Date.now() - p.time > 15000)
          ? "stale"
          : pct(d)) +
        "</span></button>",
    )
    .join("");
  $("heat").innerHTML = [...new Set(sectors)]
    .map((sector) => {
      const group = movers.filter((m) => sectors[m.i] === sector),
        d = group.reduce((n, r) => n + r.d, 0) / group.length;
      return (
        '<button data-name="' +
        group[0].n +
        '" class="' +
        tone(d) +
        '">' +
        sector +
        " " +
        pct(d) +
        "</button>"
      );
    })
    .join("");
  $("instrument").textContent = s + "  " + (q ? cash(q.bid) : "—");
  const d = movers.find((m) => m.n === s).d;
  $("change").textContent = pct(d);
  $("change").className = tone(d);
  $("depth").textContent = q
    ? "Bid " +
      cash(q.bid) +
      " × " +
      q.bids +
      "  /  Ask " +
      cash(q.ask) +
      " × " +
      q.asks
    : "No book";
  $("clock").textContent = q
    ? time(q.time) +
      " UTC · " +
      (live ? (ready() ? "Fresh" : "Stale") : "Sample")
    : "Waiting";
  $("feed").textContent = live ? feed : paused ? "REPLAY PAUSED" : "SYNTHETIC";
  $("connect").textContent = live ? "Disconnect" : "Connect IEX";
  $("pause").textContent = paused ? "Play" : "Pause";
  for (const id of ["pause", "step", "drill", "replay"]) $(id).hidden = live;
  $("timeline").max = events.length;
  $("timeline").value = cursor;
  $("index").textContent = cursor + " / " + events.length;
  chart(h);
  ticket();
  table();
}
function repaint() {
  if (!pending) {
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      draw();
    });
  }
}
function advance() {
  if (conflict || live) return;
  if (cursor < events.length) {
    apply(events[cursor++]);
  } else tick();
  if (state.fills.length === 2 && events.some((e) => e.repeat))
    note(
      "Recovered. " +
        state.positions[state.fills[0].symbol].qty +
        " shares booked across 2 fills. Rewind to inspect.",
    );
  draw();
}
$("timeline").oninput = (e) => {
  paused = true;
  cursor = Number(e.target.value);
  build();
  note("Historical state. A new order here replaces later events.");
  draw();
};
$("step").onclick = () => {
  paused = true;
  advance();
};
$("pause").onclick = () => {
  paused = !paused;
  draw();
};
$("book").onchange = switchBook;
$("reset").onclick = () => {
  if (confirm("Clear this local paper account?")) {
    localStorage.removeItem(key());
    switchBook();
  }
};
$("drill").onclick = () => {
  if (
    events.some((e) => e.type === "order") &&
    !confirm("Replace this replay with a fresh reconnect drill?")
  )
    return;
  if (conflict) return;
  events = [];
  cursor = 0;
  build();
  paused = true;
  for (let j = 0; j < 320; j++) tick(false);
  append({
    type: "order",
    time: state.quotes[s].time,
    ticket: { symbol: s, side: "buy", kind: "market", qty: 10 },
  });
  append({ type: "tick", repeat: true });
  note(
    "3 of 10 filled. Reconnect repeated the same quote. The ledger ignored it. Step to resume.",
  );
  chooseTab("Fills");
};
$("help").onclick = () => $("guide").showModal();
$("width").oninput = (e) =>
  document.documentElement.style.setProperty("--chart", e.target.value + "%");
$("period").onchange = draw;
$("theme").onclick = () => {
  $("theme").textContent = document.body.classList.toggle("light")
    ? "Dark"
    : "Light";
};
$("search").onclick = () => {
  $("picker").showModal();
  $("filter").value = "";
  $("filter").focus();
  $("filter").oninput();
};
$("filter").oninput = () => {
  $("matches").innerHTML = tickers
    .map((n, i) =>
      (n + " " + sectors[i])
        .toUpperCase()
        .includes($("filter").value.toUpperCase())
        ? '<button data-name="' +
          n +
          '">' +
          n +
          " · " +
          sectors[i] +
          "</button>"
        : "",
    )
    .join("");
};
document.onclick = (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.hasAttribute("data-close")) b.closest("dialog").close();
  if (b.dataset.name) {
    $("picker").close();
    select(b.dataset.name);
  }
  if (b.dataset.tab) chooseTab(b.dataset.tab);
  if (b.dataset.cancel) transact({ type: "cancel", id: +b.dataset.cancel });
};
document.onkeydown = (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === "Enter" && e.target === $("filter")) {
    $("matches").querySelector("button")?.click();
    return;
  }
  if (
    /INPUT|SELECT/.test(e.target.tagName) ||
    document.querySelector("dialog[open]")
  )
    return;
  if (e.key === "/") {
    e.preventDefault();
    $("search").click();
  }
  if (e.key === "ArrowRight" && !live) $("step").click();
  if (e.key.toLowerCase() === "b") $("buy").click();
  if (e.key.toLowerCase() === "s") $("sell").click();
};
$("save").onclick = () => {
  const csv = [
    "symbol,UTC,side,shares,price_cents",
    ...state.fills.map((f) =>
      [f.symbol, new Date(f.time).toISOString(), f.side, f.qty, f.price].join(
        ",",
      ),
    ),
  ].join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  a.download = "paper-fills.csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 500);
};
// PRIVATE START
$("connect").onclick = () => {
  if (!live) {
    $("connection").showModal();
    return;
  }
  stop?.();
  live = false;
  switchBook();
};
$("connection").onclose = () => $("login").reset();
$("login").onsubmit = async (e) => {
  e.preventDefault();
  const key = $("key").value,
    secret = $("secret").value;
  $("login").reset();
  $("connection").close();
  try {
    const { stream } = await import("./feed.mjs");
    stop?.();
    live = true;
    switchBook();
    stop = stream(
      key,
      secret,
      tickers,
      (q) => {
        if (conflict) return;
        if (q.trade) {
          const id = q.symbol + ":" + q.id;
          if (!trades.has(id)) {
            trades.add(id);
            vol[q.symbol] = (vol[q.symbol] || 0) + q.volume;
            if (trades.size > 50000)
              trades.delete(trades.values().next().value);
          }
          return;
        }
        const prev = state.fills.length;
        record(q);
        if (state.quotes[q.symbol]?.key === q.key) fresh[q.symbol] = true;
        if (prev !== state.fills.length) persist();
        repaint();
      },
      (msg) => {
        feed = msg;
        fresh = {};
        note(
          msg === "IEX"
            ? "IEX only · Local fills at the next quote."
            : "Stream paused · " + msg,
        );
        draw();
      },
    );
  } catch {
    live = false;
    switchBook();
    note("Stream unavailable. Check paper credentials and network.");
  }
};
window.addEventListener("pagehide", () => stop?.());
// PRIVATE END
window.addEventListener("resize", repaint);
setInterval(() => {
  if (live) draw();
  else if (!paused) advance();
}, 1000);
switchBook();
