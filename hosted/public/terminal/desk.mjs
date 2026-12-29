import { attachRange, detachRange } from "./range-measure.mjs";
import { showMap, practice, launchStudy } from "./lens.mjs";
import { install } from "./investor.mjs";
import { equity } from "./returns.mjs";
import { session, sampleEnd } from "./session.mjs";
import {
  account,
  totals,
  reduce,
  freeShares,
  buyingPower,
  reserved,
  expire,
} from "./engine.mjs";
document.documentElement.classList.toggle("embedded-terminal", window.self !== window.top);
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
const names = { AAPL:"Apple", NVDA:"NVIDIA", MSFT:"Microsoft", AMZN:"Amazon", JPM:"JPMorgan Chase", XOM:"Exxon Mobil", GOOG:"Alphabet", TSLA:"Tesla" };
const midpoint = (price) => Number.isInteger(price) ? cash(price) : "$" + (price / 100).toFixed(3);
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
const initialCount = tickers.length;
let authHeaders = null;
let s = tickers[0],
  side = "buy",
  tab = all("[data-tab]").find(b=>b.dataset.tab===new URLSearchParams(location.search).get("panel"))?.dataset.tab || "Positions",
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
const params = {
  span: 70,
  line: false,
  avg: true,
  markers: true,
  pins: [],
  expand: false,
  sort: "list",
  period: "5",
  width: "53",
  light: false,
};
try {
  Object.assign(
    params,
    JSON.parse(localStorage.getItem("mf.desk.preferences")),
  );
} catch {}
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
  chartKey = "";
  cursorBar = null;
  history = {};
  frame = 0;
  for (const e of events.slice(0, cursor)) apply(e);
}
function switchBook() {
  tickers.length = initialCount;
  sectors.length = initialCount;
  if (!live) {
    tickers.length = initialCount;
    sectors.length = initialCount;
    authHeaders = null;
    if (!tickers.includes(s)) s = tickers[0];
  }
  paused = live;
  $("fee").value = 0;
  $("slip").value = 0;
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
  if (live && saved?.id === key()) {
    state = saved;
    // Upgrade pre-reservation accounts in queue order without changing prior fills.
    let available = buyingPower(state);
    for (const o of state.orders)
      if (o.status === "open" && o.side === "buy" && !o.unitHold) {
        const basis =
          o.kind === "market"
            ? state.quotes[o.symbol]?.ask
            : o.kind === "stop-limit"
              ? o.limit
              : o.trigger;
        const hold =
          basis +
          (o.fee || 0) +
          (["market", "stop"].includes(o.kind) ? o.slip || 0 : 0);
        if (hold > 0 && hold * o.left <= available) {
          o.unitHold = hold;
          available -= hold * o.left;
        } else {
          o.status = "cancelled";
          o.reason = "funding gap";
        }
      }
    state.alerts ??= [];
    state.alertSeq ??= 0;
    for (const name of new Set([
      ...state.orders.filter((x) => x.status === "open").map((x) => x.symbol),
      ...Object.keys(state.positions).filter((k) => state.positions[k].qty),
      ...state.alerts
        .filter((x) => x.status === "watching")
        .map((x) => x.symbol),
      ...(state.subscriptions || []),
    ]))
      if (equity(name) && !tickers.includes(name) && tickers.length < 30) {
        tickers.push(name);
        sectors.push("Custom");
      }
  }
  if (!tickers.includes(s)) s = tickers[0];
  if (live) stop?.sync?.();
  $("guard").checked = false;
  $("kind").value = "market";
  $("tif").value = "gtc";
  if (!live && !events.length) {
    for (let j = 0; j < 320; j++) tick(false);
    persist();
  }
  note(
    live
      ? "Waiting for fresh quotes."
      : "Synthetic session · Click the chart to draft an order or set an alert.",
  );
  select(s);
}
function record(q) {
  const armed = state.alerts.filter(
    (x) => x.status === "watching" && x.symbol === q.symbol,
  );
  if (!reduce(state, { type: "quote", q })) return false;
  for (const x of armed)
    if (x.status === "triggered")
      note("Alert · " + q.symbol + " bid reached " + cash(q.bid));
  const h = (history[q.symbol] ??= []);
  h.push(q);
  if (h.length > 1500) h.shift();
  return true;
}
function apply(e) {
  if (e.type !== "tick") {
    reduce(state, e.type === "order" && !e.policy ? { ...e, legacy: true } : e);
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
  if (e.type === "order") e.policy = 2;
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
for (const button of all("[data-jump]")) {
  button.addEventListener("click",()=>{
    const dest=document.querySelector("section."+button.dataset.jump);
    dest.focus({preventScroll:true});
    dest.scrollIntoView({block:"start"});
  });
}
function chooseTab(t) {
  tab = t;
  const url=new URL(location.href);
  if(t==="Positions") url.searchParams.delete("panel");
  else url.searchParams.set("panel",t);
  if (url.href!==location.href) window.history.replaceState(window.history.state,"",url);
  draw();
}
function select(symbol) {
  if (s !== symbol) {
    $("guard").checked = false;
    cursorBar = null;
    $("kind").value = "market";
    $("tif").value = "gtc";
  }
  s = symbol;
  const q = state.quotes[s];
  $("price").value = q
    ? ((side === "buy" ? q.ask : q.bid) / 100).toFixed(2)
    : "";
  $("bound").value = $("price").value;
  draw();
}
function ready() {
  if (!live && frame >= 1800) return false;
  return (
    !conflict &&
    !!state.quotes[s] &&
    (!live ||
      (feed === "IEX" && fresh[s] && Date.now() - state.quotes[s].time < 15000))
  );
}
function cents(id) {
  return Math.round(100 * Number($(id).value));
}
function estimate() {
  const q = state.quotes[s],
    kind = $("kind").value;
  return kind === "stop-limit"
    ? cents("bound")
    : kind === "market"
      ? side === "buy"
        ? q?.ask
        : q?.bid
      : cents("price");
}
function ticket() {
  const qty = Number($("qty").value),
    kind = $("kind").value;
  $("ticketSymbol").textContent = s + "  /  USD";
  $("trigger").hidden = kind === "market";
  $("trigger").firstChild.nodeValue = kind.startsWith("stop")
    ? "Stop price"
    : "Limit price";
  $("price").required = kind !== "market";
  $("price").disabled = kind === "market";
  $("limitRow").hidden = kind !== "stop-limit";
  $("bound").required = kind === "stop-limit";
  $("bound").disabled = kind !== "stop-limit";
  if (kind.startsWith("stop") && $("tif").value === "ioc")
    $("tif").value = "gtc";
  $("tif").querySelector('[value="ioc"]').disabled = kind.startsWith("stop");
  $("guard").parentElement.hidden = side !== "buy";
  const protectedBuy = side === "buy" && $("guard").checked;
  $("exits").hidden = !protectedBuy;
  for (const k of ["target", "loss"]) {
    $(k).disabled = !protectedBuy;
    $(k).required = protectedBuy;
  }
  $("buy").setAttribute("aria-pressed", side === "buy");
  $("sell").setAttribute("aria-pressed", side === "sell");
  $("place").className = "primary " + side;
  const price = estimate(),
    amount = qty * price,
    free = freeShares(state, s);
  const cost =
    +$("fee").value +
    (["market", "stop"].includes(kind) ? +$("slip").value : 0);
  $("costTotal").textContent = cost ? "up to " + cash(cost * qty) : "";
  const issue =
    !live && frame >= 1800
      ? "Session complete · Reset or rewind"
      : live && $("tif").value === "day" && !session(Date.now()).open
        ? "DAY requires core hours · " + session(Date.now()).text
        : !ready()
          ? "Waiting for a fresh quote"
          : !Number.isSafeInteger(qty) || qty <= 0 || qty > 100000
            ? "Enter 1–100,000 whole shares"
            : !price
              ? "Enter an order price"
              : side === "buy" && amount + qty * cost > buyingPower(state)
                ? "Exceeds available cash"
                : side === "sell" && qty > free
                  ? "Exceeds available shares"
                  : protectedBuy &&
                      !(
                        cents("target") > price &&
                        cents("loss") < price &&
                        cents("loss") > 0
                      )
                    ? "Check target and stop levels"
                    : "";
  $("place").disabled = !!issue;
  // Replacing the pressed text node during a quote refresh can cancel a WebKit click.
  const action = (side === "buy" ? "Buy " : "Sell ") + qty + " " + s;
  if ($("place").textContent !== action) $("place").textContent = action;
  const row = (k, v) => "<div><span>" + k + "</span><b>" + v + "</b></div>";
  $("estimate").innerHTML =
    row("Est. value", price ? cash(amount) : "—") +
    row(
      side === "buy" ? "Cash available" : "Available to sell",
      side === "buy" ? cash(buyingPower(state)) : free + " shares",
    ) +
    (side === "buy" && reserved(state)
      ? row("Reserved", cash(reserved(state)))
      : "") +
    (protectedBuy && price
      ? row(
          "To stop / target",
          cash((price - cents("loss")) * qty) +
            " / " +
            cash((cents("target") - price) * qty),
        )
      : "");
  $("hint").textContent =
    issue ||
    ($("tif").value === "ioc"
      ? "Next quote only · Remainder expires"
      : "Simulated fill at next eligible quote");
  $("hint").classList.toggle("warn", !!issue);
}
$("guard").onchange = () => {
  const p = estimate();
  if (p > 0) {
    $("target").value = ((p * 1.02) / 100).toFixed(2);
    $("loss").value = ((p * 0.99) / 100).toFixed(2);
  }
  ticket();
};
$("max").onclick = () => {
  $("qty").value = Math.min(
    100000,
    side === "sell"
      ? freeShares(state, s)
      : Math.floor(
          buyingPower(state) /
            ((estimate() || Infinity) +
              Number($("fee").value) +
              (["market", "stop"].includes($("kind").value)
                ? Number($("slip").value)
                : 0)),
        ),
  );
  ticket();
};
function level(price) {
  if (!ready()) {
    note("Select a fresh quote to set a price.");
    return;
  }
  $("levelTitle").textContent = s + " · Price actions";
  $("levelPrice").value = (price / 100).toFixed(2);
  $("levelPrice").oninput();
  $("level").showModal();
}
$("levelPrice").oninput = () => {
  const q = state.quotes[s];
  if (!q) return;
  const at = cents("levelPrice");
  $("direction").textContent =
    at === q.bid
      ? "Choose a price away from the current bid."
      : "Alert once when bid reaches " +
        cash(at) +
        " or " +
        (at > q.bid ? "higher" : "lower") +
        ". Active book only.";
};
$("levelForm").onsubmit = (e) => {
  e.preventDefault();
  if (!ready() || cents("levelPrice") === state.quotes[s].bid) {
    $("direction").textContent =
      "Wait for a fresh quote and choose a price away from the bid.";
    return;
  }
  $("level").close();
  transact({ type: "alert", symbol: s, at: cents("levelPrice") });
};
$("alarm").onclick = () => level((state.quotes[s]?.bid || 0) + 10);
$("cancelAll").onclick = () => {
  if (
    confirm(
      "Cancel all remaining orders for this book, including linked exits?",
    )
  )
    transact({ type: "cancelAll" });
};
$("sort").onchange = () => {
  params.sort = $("sort").value;
  savePrefs();
  draw();
};
$("pin").onclick = () => {
  params.pins = params.pins.includes(s)
    ? params.pins.filter((x) => x !== s)
    : params.pins.concat(s);
  savePrefs();
  draw();
};
for (const k of [
  "avg",
  "markers",
  "line",
  "candles",
  "expand",
  "plus",
  "minus",
]) {
  $(k).onclick = () => {
    if (k === "line" || k === "candles") params.line = k === "line";
    else if (k === "plus" || k === "minus")
      params.span = Math.max(
        16,
        Math.min(175, params.span + (k === "plus" ? -18 : 18)),
      );
    else params[k] = !params[k];
    cursorBar = null;
    savePrefs();
    draw();
  };
}
$("account-toggle").onclick = () => {
  const toggle = $("account-toggle");
  const open = toggle.getAttribute("aria-expanded") !== "true";
  toggle.setAttribute("aria-expanded", String(open));
  toggle.textContent = open ? "Summary ↑" : "Summary ↓";
};
for (const button of all("[data-bars]")) {
  button.onclick = () => {
    params.span = Number(button.dataset.bars);
    cursorBar = null;
    savePrefs();
    draw();
  };
}
function savePrefs() {
  params.light = document.body.classList.contains("light");
  params.period = $("period").value;
  params.width = $("width").value;
  try {
    localStorage.setItem("mf.desk.preferences", JSON.stringify(params));
  } catch {}
}
function applyPrefs() {
  for (const button of all("[data-bars]"))
    button.setAttribute("aria-pressed", Number(button.dataset.bars) === params.span);
  document.body.classList.toggle("focus", params.expand);
  $("expand").textContent = params.expand ? "Exit focus" : "Focus";
  $("candles").setAttribute("aria-pressed", !params.line);
  for (const k of ["avg", "markers", "line", "expand"])
    $(k).setAttribute("aria-pressed", !!params[k]);
  $("pin").textContent = params.pins.includes(s) ? "★" : "☆";
  $("pin").setAttribute("aria-pressed", params.pins.includes(s));
  $("pin").setAttribute(
    "aria-label",
    params.pins.includes(s) ? "Unpin symbol" : "Pin symbol",
  );
  $("alarm").disabled = !ready();
}
let editing;
$("modifyForm").onsubmit = (e) => {
  e.preventDefault();
  const { id, left, book, symbol, original } = editing;
  $("modify").close();
  if (
    book !== key() ||
    s !== symbol ||
    !ready() ||
    state.orders.find((o) => o.id === id) !== original
  )
    return note("Quote or account changed. Review the order again.");
  transact({
    type: "replace",
    id,
    left,
    qty: +$("newQty").value,
    trigger: cents("newLimit"),
    time: live ? Date.now() : state.quotes[s].time,
  });
};
$("noEdit").onclick = () => $("modify").close();
function transact(e) {
  if (live && expire(state, Date.now())) persist();
  if (conflict) return;
  try {
    if (live) {
      reduce(state, e);
      persist();
    } else append(e);
    if (e.type === "alert" || e.type === "dismiss") {
      note(
        e.type === "alert"
          ? "Bid alert saved for this book."
          : "Alert dismissed.",
      );
      chooseTab("Alerts");
      return;
    }
    if (e.type === "cancelAll") {
      note("Open orders cancelled.");
      chooseTab("Orders");
      return;
    }
    note(
      e.type === "cancel"
        ? "Remainder and any linked exit cancelled."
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
      fee: +$("fee").value,
      slip: +$("slip").value,
      trigger: cents("price"),
      limit: cents("bound"),
      tif: $("tif").value,
      expires:
        $("tif").value === "day"
          ? live
            ? session(Date.now()).expires
            : sampleEnd
          : 0,
      exits:
        side === "buy" && $("guard").checked
          ? { stop: cents("loss"), target: cents("target") }
          : null,
    },
  });
};
for (const id of ["buy", "sell"])
  $(id).onclick = () => {
    side = id;
    select(s);
  };
for (const id of [
  "kind",
  "price",
  "qty",
  "bound",
  "target",
  "loss",
  "tif",
  "fee",
  "slip",
])
  $(id).oninput = ticket;
let chartKey = "",
  cursorBar = null,
  view;
function chart(h) {
  const step = +$("period").value,
    el = $("chart");
  const kw = [
    s,
    key(),
    h.length,
    h.at(-1)?.key,
    state.seq,
    state.fills.length,
    step,
    params.span,
    params.line,
    params.avg,
    params.markers,
    Math.floor(el.clientWidth),
    state.orders.at(-1)?.status,
  ].join("/");
  if (chartKey === kw) return;
  chartKey = kw;
  const bars = [];
  const seconds = step < 0 ? -step * 1000 : 0;
  for (let i = 0; i < h.length; i++) {
    const q = h[i],
      v = (q.bid + q.ask) / 2;
    const bucket = seconds
      ? Math.floor(q.time / seconds)
      : Math.floor(i / step);
    if (bars.at(-1)?.bucket !== bucket)
      bars.push({
        bucket,
        o: v,
        c: v,
        hi: v,
        lo: v,
        size: 0,
        t: q.time,
        end: q.time,
      });
    const b = bars.at(-1);
    b.hi = Math.max(b.hi, v);
    b.lo = Math.min(b.lo, v);
    b.c = v;
    b.size += q.bids + q.asks;
    b.end = q.time;
  }
  const b = bars.slice(-params.span),
    last = b.at(-1);
  const W = Math.max(335, el.clientWidth || 640),
    H = Math.min(440, Math.max(265, Math.round(W * 0.48))),
    w = W - 78,
    base = H - 82;
  el.setAttribute("viewBox", "0 0 " + W + " " + H);
  if (!last) {
    el.innerHTML =
      '<text x="18" y="50" fill="var(--mut)">Awaiting a fresh quote</text>';
    $("ohlc").textContent = "No ticks yet";
    $("bar-range").textContent = "No range";
    $("change").textContent = "—";
    $("change").className = "";
    detachRange(el);
    view = null;
    return;
  }
  const move = 100 * (last.c / b[0].o - 1);
  $("change").textContent = pct(move) + " · " + b.length + (b.length === 1 ? " bar" : " bars");
  $("change").className = tone(move);
  $("change").title = "First visible open to latest close at the quote midpoint";
  $("bar-range").textContent = "Low " + midpoint(Math.min(...b.map(x => x.lo))) + "   High " + midpoint(Math.max(...b.map(x => x.hi)));
  let sum = 0;
  bars.forEach((bar, i) => {
    sum += bar.c;
    if (i >= 20) sum -= bars[i - 20].c;
    if (i >= 19 && params.avg) bar.ma = sum / 20;
  });
  const min = Math.min(...b.map((x) => Math.min(x.lo, x.ma ?? Infinity))),
    max = Math.max(...b.map((x) => Math.max(x.hi, x.ma ?? 0))),
    pad = Math.max(2, (max - min) * 0.1);
  const lo = min - pad,
    hi = max + pad,
    y = (v) => 12 + ((base - 12) * (hi - v)) / (hi - lo),
    dx = w / Math.max(8, b.length),
    x = (i) => 10 + (i + 0.5) * dx,
    volMax = Math.max(...b.map((x) => x.size));
  let svg = "";
  const path = (d, color, attr = "") =>
    '<path d="' + d + '" stroke="' + color + '" fill="none" ' + attr + "/>";
  const label = (x, y, v, c = "var(--mut)") =>
    '<text x="' + x + '" y="' + y + '" fill="' + c + '">' + v + "</text>";
  for (let i = 0; i <= 4; i++) {
    const p = hi - ((hi - lo) * i) / 4;
    svg += path("M10 " + y(p) + "h" + w, "var(--line)");
    if (Math.abs(y(p) - y(last.c)) > 15)
      svg += label(w + 18, y(p) + 4, (p / 100).toFixed(2));
  }
  const fills = params.markers
    ? state.fills.slice(-400).filter((f) => f.symbol === s)
    : [];
  b.forEach((bar, i) => {
    const { o, c, size, t } = bar,
      X = x(i),
      width = Math.max(1, dx * 0.69),
      color = "var(--" + tone(c - o) + ")";
    if (!params.line)
      svg +=
        path("M" + X + " " + y(bar.hi) + "V" + y(bar.lo), color) +
        '<rect fill="' +
        color +
        '" x="' +
        (X - width / 2) +
        '" width="' +
        width +
        '" y="' +
        y(Math.max(o, c)) +
        '" height="' +
        Math.max(1.25, Math.abs(y(c) - y(o))) +
        '"/>';
    const height = (42 * size) / volMax;
    svg +=
      '<rect fill="' +
      color +
      '" opacity=".42" x="' +
      (X - width / 2) +
      '" width="' +
      width +
      '" y="' +
      (H - 27 - height) +
      '" height="' +
      height +
      '"/>';
    if (i % Math.ceil(b.length / (W < 520 ? 3 : 5)) === 0)
      svg += label(Math.min(w - 40, X), H - 7, time(t));
    const mark = fills.find((f) => f.time >= t && f.time <= bar.end);
    if (mark)
      svg += label(
        X - 3,
        mark.side === "buy" ? y(bar.lo) + 14 : y(bar.hi) - 5,
        mark.side === "buy" ? "▲" : "▼",
        mark.side === "buy" ? "var(--up)" : "var(--down)",
      );
  });
  const curve = (field) =>
    b
      .map((bar, i) =>
        bar[field] !== undefined ? x(i) + " " + y(bar[field]) : "",
      )
      .filter(Boolean)
      .join(" L");
  if (params.line)
    svg += path("M" + curve("c"), "var(--accent)", 'stroke-width="1.9"');
  if (last.ma !== undefined)
    svg += path("M" + curve("ma"), "var(--orange)", 'stroke-width="1.45"');
  const hue = "var(--" + tone(last.c - last.o) + ")";
  svg +=
    path(
      "M10 " + y(last.c) + "h" + w,
      hue,
      'stroke-dasharray="3 4" opacity=".75"',
    ) +
    '<rect x="' +
    (w + 10) +
    '" width="67" y="' +
    (y(last.c) - 10) +
    '" height="20" rx="3" fill="' +
    hue +
    '"/>' +
    label(w + 16, y(last.c) + 4, (last.c / 100).toFixed(2), "var(--bg)");
  el.innerHTML =
    '<g font-size="11" font-variant-numeric="tabular-nums">' +
    svg +
    '<g id="cross"></g></g>';
  view = { b, x, y, w, H, dx, hi, lo, base, label, path };
  inspect(cursorBar);
  attachRange(el, {
    key:[s,key(),step].join("/"), values:b.map(t=>t.c/100), times:b.map(t=>t.end),
    x, y:i=>y(b[i].c), cursor:()=>cursorBar ?? b.length-1, label:"Midpoint"
  });
}
function inspect(i, py) {
  if (!view) return;
  const { b, x, y, w, H, base, hi, lo, path, label } = view;
  cursorBar = i === null ? null : Math.max(0, Math.min(b.length - 1, i));
  const bar = b[cursorBar ?? b.length - 1];
  const Y = Math.max(12, Math.min(base, py ?? y(bar.c)));
  view.level = Math.max(
    1,
    Math.round(hi - ((Y - 12) / (base - 12)) * (hi - lo)),
  );
  $("cross").innerHTML =
    cursorBar === null
      ? ""
      : path(
          "M" + x(cursorBar) + " 6V" + (H - 24) + "M10 " + Y + "h" + w,
          "var(--mut)",
          'stroke-dasharray="4 4"',
        ) +
        '<rect x="' +
        (w + 10) +
        '" width="67" y="' +
        (Y - 10) +
        '" height="20" rx="3" fill="var(--text)"/>' +
        label(w + 16, Y + 4, (view.level / 100).toFixed(2), "var(--bg)");
  $("ohlc").textContent =
    (cursorBar === null ? "" : time(bar.t) +
      (bar.end !== bar.t ? " – " + time(bar.end) : "") + " · ") +
    ["o", "hi", "lo", "c"]
      .map((k) => k[0].toUpperCase() + " " + (bar[k] / 100).toFixed(2))
      .join("   ") +
    (bar.ma ? "   SMA " + (bar.ma / 100).toFixed(2) : "") +
    (live ? "   Vol " + (vol[s] || 0).toLocaleString() : "");
}
const plot = $("chart");
function pointer(e) {
  if (!view) return;
  const point = new DOMPoint(e.clientX, e.clientY).matrixTransform(
    plot.getScreenCTM().inverse(),
  );
  inspect(Math.floor((point.x - 10) / view.dx), point.y);
}
plot.onpointermove = pointer;
plot.onpointerleave = () => inspect(null);
plot.onclick = (e) => {
  if (view) {
    pointer(e);
    level(view.level);
  }
};
plot.onkeydown = (e) => {
  if (!view) return;
  if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
    e.preventDefault();
    e.stopPropagation();
    inspect(
      (cursorBar ?? view.b.length - 1) + (e.key === "ArrowLeft" ? -1 : 1),
    );
  }
  if (e.key === "Enter") {
    e.preventDefault();
    level(view.level);
  }
  if (e.key === "Escape") inspect(null);
};
function table() {
  const a = state,
    rows = [],
    fields = {
      Positions: "Ticker|Shares|Avg cost|Bid|Value|Open P&L|Realized|Action",
      Alerts: "Ticker|Condition|Threshold|Status|Observed bid|Time UTC|Action",
      Quotes: "Time UTC|Ticker|Bid size|Bid|Ask|Ask size|Spread",
      Performance:
        "Book|Starting cash|Net equity|Return|Realized|Unrealized|Fills|Fees|Slippage",
      Orders: "Order|Symbol|Side|Type|Price|Filled|Status|Action",
      Fills: "Time UTC|Symbol|Side|Shares|Price|Value|Fees|Slippage",
      Research: "Symbol|Sector|EPS|P/E|Cap ($B)|Source",
      Earnings: "Symbol|Earnings date|Source",
    };
  if (tab === "Positions")
    for (const [name, p] of Object.entries(a.positions)) {
      const bid = a.quotes[name].bid;
      if (!p.qty) continue;
      rows.push([
        '<button data-name="' + name + '">' + name + "</button>",
        p.qty,
        p.qty ? cash(p.cost / p.qty) : "—",
        cash(bid),
        cash(p.qty * bid),
        cash(p.qty * bid - p.cost),
        cash(p.realized),
        freeShares(a, name)
          ? '<button data-closepos="' + name + '">Sell available</button>'
          : "Reserved",
      ]);
    }
  if (tab === "Orders")
    for (const o of [
      ...a.orders.filter((o) => o.status === "open").reverse(),
      ...a.orders
        .filter((o) => o.status !== "open")
        .slice(-100)
        .reverse(),
    ])
      rows.push([
        o.id,
        o.symbol,
        o.side,
        o.kind +
          (o.peer
            ? " · OCO #" + o.parent
            : o.tif === "ioc"
              ? " · IOC"
              : o.tif === "day"
                ? " · DAY"
                : ""),
        o.kind === "market"
          ? "—"
          : cash(o.trigger) +
            (o.kind === "stop-limit" ? " / " + cash(o.limit) : ""),
        o.qty - o.left - (o.reduced || 0) + " / " + (o.qty - (o.reduced || 0)),
        o.status === "open"
          ? o.left < o.qty - (o.reduced || 0)
            ? "partial"
            : o.armed
              ? "triggered"
              : "open"
          : o.status +
            (o.replacedBy ? " → #" + o.replacedBy : "") +
            (o.reason ? " · " + o.reason : ""),
        o.status === "open"
          ? (o.kind === "limit" && !o.peer
              ? '<button data-edit="' + o.id + '">Edit</button> '
              : "") +
            '<button data-cancel="' +
            o.id +
            '">Cancel</button>'
          : "—",
      ]);
  if (tab === "Alerts")
    for (const x of a.alerts.slice().reverse()) {
      if (x.status === "dismissed") continue;
      rows.push([
        x.symbol,
        x.above ? "Bid ≥" : "Bid ≤",
        cash(x.at),
        x.status,
        x.price ? cash(x.price) : "—",
        x.time ? time(x.time) : "—",
        '<button data-dismiss="' + x.id + '">Dismiss</button>',
      ]);
    }
  if (tab === "Quotes")
    for (const q of (history[s] || []).slice(-35).reverse())
      rows.push([
        time(q.time),
        q.symbol,
        q.bids,
        cash(q.bid),
        cash(q.ask),
        q.asks,
        cash(q.ask - q.bid),
      ]);
  if (tab === "Performance") {
    const m = totals(a);
    rows.push([
      $("book").value,
      cash(a.opening),
      cash(m.equity),
      pct(100 * (m.equity / a.opening - 1)),
      cash(a.realized),
      cash(m.open),
      a.fills.length,
      cash(a.fills.reduce((v, f) => v + (f.fee || 0), 0)),
      cash(a.fills.reduce((v, f) => v + (f.slippage || 0), 0)),
    ]);
  }
  $("cancelAll").hidden =
    tab !== "Orders" || !a.orders.some((o) => o.status === "open");
  $("save").disabled = !a.fills.length;
  if (tab === "Fills")
    for (const f of a.fills.slice(-100).reverse())
      rows.push([
        time(f.time),
        f.symbol,
        f.side,
        f.qty,
        cash(f.price),
        cash(f.qty * f.price),
        cash(f.fee || 0),
        cash(f.slippage || 0),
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
  const empty = {
    Positions:
      "No open positions. Place a paper order or try the reconnect drill.",
    Orders: "Orders for this book will appear here.",
    Fills: "No executions yet.",
    Quotes: "Waiting for quotes for " + s + ".",
    Alerts: "Choose + Alert or click the chart to watch a bid price.",
  };
  for (const b of all("[data-tab]")) {
    const active=tab===b.dataset.tab;
    b.classList.toggle("chosen", active);
    b.setAttribute("aria-pressed",String(active));
  }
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
      (!rows.length
        ? "<p>" + (empty[tab] || "No local data loaded.") + "</p>"
        : "") +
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
  if (live && !conflict && expire(state, Date.now())) persist();
  applyPrefs();
  const a = state,
    t = totals(a),
    q = a.quotes[s],
    h = history[s] || [];
  const pnl = t.equity - a.opening;
  const positions = Object.values(a.positions).filter((p) => p.qty).length;
  const open = a.orders.filter((o) => o.status === "open").length;
  const summary =
    pnl === 0 ? "Flat" : (pnl > 0 ? "Up " : "Down ") + cash(Math.abs(pnl));
  $("account-line").textContent =
    summary +
    " since opening · " +
    positions +
    " position" +
    (positions === 1 ? "" : "s") +
    " · " +
    open +
    " pending";
  $("account-line").className = pnl ? tone(pnl) : "";
  $("rewind-end").hidden = live || frame < 1800 || conflict;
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
        (i > 2 && v ? tone(v) : "") +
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
    .sort((a, b) =>
      params.sort === "move"
        ? b.d - a.d
        : params.sort === "name"
          ? a.n.localeCompare(b.n)
          : Number(params.pins.includes(b.n)) -
            Number(params.pins.includes(a.n)),
    );
  const shown = movers.filter(
    (m) => params.sort !== "pins" || params.pins.includes(m.n),
  );
  // Patch quotes in place. Replacing a button between pointerdown and
  // pointerup can swallow a click and leave the old order symbol active.
  const list = $("watch");
  const rows = new Map(
    Array.from(list.children, (button) => [button.dataset.name, button]),
  );
  const focused = list.contains(document.activeElement)
    ? document.activeElement
    : null;
  const holdOrder = list.querySelector("button:active") && shown.length === rows.size;
  shown.forEach(({ n, p, d }, i) => {
    let button = rows.get(n);
    if (!button) {
      button = document.createElement("button");
      button.type = "button";
      button.dataset.name = n;
      button.innerHTML =
        '<strong></strong><svg aria-hidden="true" viewBox="0 0 42 22">' +
        '<polyline fill="none" stroke="currentColor" stroke-width="1.4"/>' +
        "</svg><span></span><span></span>";
    }
    rows.delete(n);
    if (list.children[i] !== button && (!holdOrder || !button.isConnected))
      list.insertBefore(button, list.children[i] || null);
    button.classList.toggle("chosen", n === s);
    const [label, graph, price, change] = button.children;
    const stale = live && (!fresh[n] || !p || Date.now() - p.time > 15000);
    const values = (history[n] || []).slice(-42).map((q) => q.bid);
    const min = Math.min(...values);
    const span = Math.max(1, Math.max(...values) - min);
    const trace = values
      .map((v, j) => j + "," + (20 - (18 * (v - min)) / span).toFixed(1))
      .join(" ");
    label.textContent = (params.pins.includes(n) ? "★ " : "") + n;
    graph.setAttribute("class", tone(d));
    graph.firstElementChild.setAttribute("points", trace);
    price.textContent = p ? (p.bid / 100).toFixed(2) : "—";
    change.className = tone(d);
    change.textContent = stale ? "stale" : pct(d);
  });
  for (const removed of rows.values()) removed.remove();
  if (!shown.length) {
    const empty = document.createElement("p");
    empty.textContent = "Pin a ticker using the star beside its name.";
    list.replaceChildren(empty);
  }
  if (focused?.isConnected && focused !== document.activeElement)
    focused.focus({ preventScroll: true });
  // Keep sector buttons stable as quotes arrive, including keyboard focus.
  const heat = $("heat");
  const groups = [...new Set(sectors)];
  if (heat.children.length !== groups.length)
    heat.replaceChildren(...groups.map(() => document.createElement("button")));
  groups.forEach((sector, i) => {
    const b = heat.children[i];
    const group = movers.filter(
      (m) =>
        sectors[m.i] === sector &&
        history[m.n]?.length > 1 &&
        (!live || (fresh[m.n] && m.p && Date.now() - m.p.time <= 15000)),
    );
    const d = group.length
      ? group.reduce((n, r) => n + r.d, 0) / group.length
      : 0;
    b.disabled = !group.length;
    b.textContent = sector + " " + (group.length ? pct(d) : "—");
    b.className = d ? tone(d) : "";
    const index = group.findIndex((m) => m.n === s);
    const next = group[(index + 1) % group.length]?.n;
    b.dataset.name = next || "";
    b.title = next
      ? "Mean bid move over up to 1,500 quotes · Open " + next
      : "Waiting for quotes";
  });
  $("instrument").textContent = s + "  " + (q ? midpoint((q.bid + q.ask) / 2) : "—");
  $("company").textContent = (names[s] || s) + " · Midpoint (USD)";
  $("spread").textContent = q ? "Spread " + cash(q.ask - q.bid) : "Waiting for quotes";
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
      (live
        ? (ready() ? "Fresh" : "Stale") + " · " + session(Date.now()).text
        : "Sample")
    : "Waiting";
  $("feed").textContent = live ? feed : paused ? "REPLAY PAUSED" : "SYNTHETIC";
  if ($("connect"))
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
    setTimeout(
      () =>
        requestAnimationFrame(() => {
          pending = false;
          draw();
        }),
      80,
    );
  }
}
function advance() {
  if (conflict || live) return;
  if (cursor < events.length) {
    apply(events[cursor++]);
  } else tick();
  if (state.fills.length === 2 && events[cursor - 2]?.repeat)
    note(
      "Recovered. " +
        state.positions[state.fills[0].symbol].qty +
        " shares booked across 2 fills. Rewind to inspect.",
    );
  draw();
}
$("strategy-view").onclick = () => launchStudy($("strategy-view"));
$("map-view").onclick = () =>
  showMap({
    tickers,
    history,
    live,
    select,
    ready: (n) => fresh[n] && !conflict,
  });
$("practice-view").onclick = () => practice();
$("rewind-end").onclick = () => {
  if (live || conflict || frame < 1800) return;
  let steps = 0;
  while (cursor > 0 && steps < 60)
    if (events[--cursor].type === "tick") steps++;
  build();
  paused = false;
  note("Replaying recorded events. Placing an order replaces later events.");
  draw();
};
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
$("width").oninput = (e) => {
  document.documentElement.style.setProperty("--chart", e.target.value + "%");
  savePrefs();
  repaint();
};
$("period").onchange = () => {
  cursorBar = null;
  savePrefs();
  draw();
};
$("theme").onclick = () => {
  $("theme").textContent = document.body.classList.toggle("light")
    ? "Dark"
    : "Light";
  savePrefs();
};
$("search").onclick = () => {
  $("picker").showModal();
  $("filter").value = "";
  $("filter").focus();
  $("filter").oninput();
};
const commands = {
  GP: "Chart",
  DES: "Research",
  ORD: "Orders",
  POS: "Positions",
  AL: "Alerts",
  TAPE: "Quotes",
  PL: "Performance",
  ERN: "Earnings",
};
$("filter").oninput = () => {
  const query = $("filter").value.trim().toUpperCase(),
    words = query.split(/\s+/);
  const cmd = commands[words.at(-1)],
    sym = words.length > 1 ? words[0] : s;
  $("matches").innerHTML =
    (cmd && tickers.includes(sym)
      ? '<button data-name="' +
        sym +
        '" data-view="' +
        cmd +
        '">' +
        sym +
        " · " +
        cmd +
        "</button>"
      : "") +
      tickers
        .map((n, i) =>
          (n + " " + sectors[i]).toUpperCase().includes(query)
            ? '<button data-name="' +
              n +
              '">' +
              n +
              " · " +
              sectors[i] +
              "</button>"
            : "",
        )
        .join("") || "<p>No match. Try a ticker or a command above.</p>";
};
document.onclick = (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.hasAttribute("data-close")) b.closest("dialog").close();
  if (b.dataset.name && tickers.includes(b.dataset.name)) {
    $("picker").close();
    select(b.dataset.name);
  }
  if (b.dataset.view) {
    if (b.dataset.view === "Chart") plot.focus();
    else {
      chooseTab(b.dataset.view);
      $("grid").scrollIntoView({ block: "nearest" });
    }
  }
  if (b.dataset.stage) {
    params.expand = false;
    savePrefs();
    if (!$("levelPrice").reportValidity()) return;
    $("level").close();
    side = b.dataset.stage;
    select(s);
    $("kind").value = "limit";
    $("price").value = $("levelPrice").value;
    ticket();
    $("price").focus();
  }
  if (b.dataset.lot) {
    $("qty").value = b.dataset.lot;
    ticket();
  }
  if (b.dataset.dismiss) transact({ type: "dismiss", id: +b.dataset.dismiss });
  if (b.dataset.closepos) {
    params.expand = false;
    savePrefs();
    side = "sell";
    select(b.dataset.closepos);
    $("kind").value = "market";
    $("max").click();
    $("qty").focus();
  }
  if (b.dataset.tab) chooseTab(b.dataset.tab);
  if (b.dataset.edit) {
    const o = state.orders.find((x) => x.id === +b.dataset.edit);
    if (o?.status !== "open") return;
    select(o.symbol);
    if (!ready()) return note("Wait for a fresh quote to edit this order.");
    editing = { id: o.id, left: o.left, book: key(), symbol: s, original: o };
    $("editName").textContent = "Replace #" + o.id + " · " + o.side + " " + s;
    $("newQty").value = o.left;
    $("newLimit").value = (o.trigger / 100).toFixed(2);
    $("modify").showModal();
  }
  if (b.dataset.cancel) transact({ type: "cancel", id: +b.dataset.cancel });
};
document.onkeydown = (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === "Enter" && e.target === $("filter")) {
    e.preventDefault();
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
  if (e.key === "Escape" && params.expand) $("expand").click();
  if (e.key === "ArrowRight" && !live) $("step").click();
  if (e.key.toLowerCase() === "b") $("buy").click();
  if (e.key.toLowerCase() === "s") $("sell").click();
};
$("save").onclick = () => {
  const csv = [
    "symbol,UTC,side,shares,price_cents,fee_cents,slippage_cents",
    ...state.fills.map((f) =>
      [
        f.symbol,
        new Date(f.time).toISOString(),
        f.side,
        f.qty,
        f.price,
        f.fee || 0,
        f.slippage || 0,
      ].join(","),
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
    stop = undefined;
    live = true;
    switchBook();
    authHeaders = { "APCA-API-KEY-ID": key, "APCA-API-SECRET-KEY": secret };
    stop = stream(
      key,
      secret,
      tickers,
      (q) => {
        if (conflict) return;
        if (q.invalid) {
          delete fresh[q.symbol];
          repaint();
          return;
        }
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
        const open = state.orders.some(
          (o) => o.symbol === q.symbol && o.status === "open",
        );
        const status = open
          ? state.orders
              .filter((o) => o.symbol === q.symbol && o.status === "open")
              .map((o) => [o.id, o.armed])
          : [];
        const watched = state.alerts.filter(
          (x) => x.symbol === q.symbol && x.status === "watching",
        );
        if (!record(q)) return;
        if (state.quotes[q.symbol]?.key === q.key) fresh[q.symbol] = true;
        if (
          prev !== state.fills.length ||
          watched.some((x) => x.status === "triggered") ||
          status.some(([id, armed]) => {
            const o = state.orders.find((x) => x.id === id);
            return o.status !== "open" || o.armed !== armed;
          })
        )
          persist();
        repaint();
      },
      (msg) => {
        if (msg !== "IEX" || feed !== "IEX") fresh = {};
        feed = msg;
        if (msg.startsWith("Stream error")) authHeaders = null;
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
  else if (!paused && !document.querySelector(".lens[open]")) advance();
}, 1000);
$("period").value = params.period;
$("sort").value = params.sort;
$("width").value = params.width;
document.documentElement.style.setProperty("--chart", $("width").value + "%");
if (params.light) $("theme").click();
switchBook();
if (
  location.hash === "#strategy" ||
  (!location.hash &&
    new URLSearchParams(location.search).get("view") === "strategy")
)
  $("strategy-view").click();
if (
  location.hash === "#practice" ||
  (!location.hash &&
    new URLSearchParams(location.search).get("view") === "practice")
)
  practice();
if (
  location.hash === "#map" ||
  (!location.hash && new URLSearchParams(location.search).get("view") === "map")
)
  $("map-view").click();

install({
  auth: () => (live && feed === "IEX" && !conflict ? authHeaders : null),
  current: () => s,
  desk: () => ({
    book: (live ? "iex" : "demo") + $("book").selectedIndex,
    rows: state.fills.map((x) => ({ ...x })),
  }),
  privateDesk: true,
  add: (name) => {
    if (!equity(name) || !live || conflict || feed !== "IEX") return false;
    if (!tickers.includes(name)) {
      if (tickers.length >= 30) return false;
      tickers.push(name);
      sectors.push("Custom");
      stop.subscribe(name);
    }
    state.subscriptions = tickers.slice(initialCount);
    persist();
    select(name);
    return true;
  },
});

if (location.hash === "#investor") {
  $("iv-open").click();
  const lesson = new URLSearchParams(location.search).get("lesson");
  if (lesson === "depth") $("iv-tape").click();
  else if (lesson === "tsx") {
    $("iv-name").value = "RY.TO";
    $("iv-search").requestSubmit();
  } else if (lesson === "dividend") {
    $("iv-example").click();
    $("iv-adjust").click();
  }
}

const sessionMenu=document.querySelector(".session-menu");
if (sessionMenu){
 document.addEventListener("click", e=>{
   if(!sessionMenu.contains(e.target)||e.target.closest("button"))sessionMenu.open=false;
 });
 sessionMenu.addEventListener("keydown",e=>{
   if(e.key==="Escape" && sessionMenu.open){
    sessionMenu.open=false;
    sessionMenu.querySelector("summary").focus();
   }
 });
 sessionMenu.addEventListener("focusout",event=>{
   if(event.relatedTarget && !sessionMenu.contains(event.relatedTarget))sessionMenu.open=false;
 });
}
