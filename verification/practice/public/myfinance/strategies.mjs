// Each decision at close i can fill only at close i+1. Fees apply on both sides.
export const rules = {
  trend: [
    "Trend filter",
    "Hold above the prior 20-day mean. Move to cash below it.",
    20,
    "#77e9c4",
  ],
  range: [
    "Range breakout",
    "Enter above the prior 20-day high. Exit below the prior 10-day low.",
    20,
    "#b4a1ff",
  ],
  dip: [
    "Dip recovery",
    "Enter 4% below the prior 14-day mean. Exit at its mean.",
    14,
    "#ffc87c",
  ],
  slow: [
    "Slow trend",
    "Hold above the prior 60-day mean. Move to cash below it.",
    60,
    "#72c5ff",
  ],
  pulse: [
    "Weekly momentum",
    "Hold when the close beats the price seven days earlier.",
    7,
    "#fe98b6",
  ],
  buffer: [
    "Trend with a buffer",
    "Enter 2% above the prior 30-day mean. Exit 2% below it.",
    30,
    "#c8f477",
  ],
};
function decide(a, i, id, held) {
  const n = rules[id][2],
    past = a.slice(i - n, i),
    avg = past.reduce((x, y) => x + y) / n;
  let level = avg,
    up = true;
  if (id === "range")
    level = held ? Math.min(...past.slice(-10)) : Math.max(...past);
  if (id === "pulse") level = past[0];
  if (id === "dip") {
    level = held ? avg : avg * 0.96;
    up = false;
  }
  if (id === "buffer") level *= held ? 0.98 : 1.02;
  const next = up ? a[i] > level : a[i] < level;
  return { next, level, up };
}
export function simulate(a, id, days = 120, bps = 5) {
  if (
    !Object.hasOwn(rules, id) ||
    a.length < days + 62 ||
    !a.every((p) => Number.isFinite(p) && p > 0) ||
    ![30, 60, 120].includes(days) ||
    ![0, 5, 15, 30].includes(bps)
  )
    throw Error("Insufficient data");
  const start = a.length - days - 1,
    equity = [],
    bench = [],
    log = [];
  let held = false,
    value = 10000,
    high = value,
    draw = 0,
    paid = 0,
    exposure = 0;
  for (let i = start; i < a.length; i++) {
    if (held) {
      value *= a[i] / a[i - 1];
      exposure++;
    }
    const { next } = decide(a, i - 1, id, held);
    if (held !== next) {
      const cost = (value * bps) / 10000;
      value -= cost;
      paid += cost;
      held = next;
      log.push({ i, held, px: a[i], cost });
    }
    equity.push(value);
    bench.push((10000 * (1 - bps / 10000) * a[i]) / a[start]);
    high = Math.max(value, high);
    draw = Math.min(draw, value / high - 1);
  }
  return {
    id,
    equity,
    bench,
    draw,
    value,
    paid,
    log,
    exposure,
    held,
    signal: decide(a, a.length - 1, id, held),
  };
}
const pct = (x) => (x > 0 ? "+" : "") + (x * 100).toFixed(2) + "%";
const money = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});
const usd = (x) => money.format(x);
export function mini(a, color, other = []) {
  const lo = Math.min(...a, ...other),
    hi = Math.max(...a, ...other),
    span = hi - lo || 1;
  const d = (list) =>
    list
      .map(
        (p, i) =>
          (i ? "L" : "M") +
          ((600 * i) / (a.length - 1)).toFixed(1) +
          " " +
          (145 - (136 * (p - lo)) / span).toFixed(1),
      )
      .join("");
  const line = (v, c, w) =>
    '<path d="' +
    d(v) +
    '" stroke="' +
    c +
    '" stroke-width="' +
    w +
    '" vector-effect="non-scaling-stroke" stroke-linejoin="round" fill="none"/>';
  return (
    '<svg aria-hidden="true" viewBox="0 0 600 154" preserveAspectRatio="none">' +
    (other.length ? line(other, "#8998b4", 1.5) : "") +
    line(a, color, 2) +
    "</svg>"
  );
}
const link = (s, id, n, bps) => "#strategies/" + [s, id, n, bps].join("/");
export async function explore(panel, hash) {
  const [, ticker, key, h, c] = hash.slice(1).split("/");
  const sym = ticker === "ETH" ? "ETH" : "BTC",
    id = Object.hasOwn(rules, key) ? key : "trend",
    days = [30, 60, 120].includes(+h) ? +h : 120,
    bps = [0, 5, 15, 30].includes(+c) ? +c : 5;
  panel.innerHTML = '<p role="status">Loading completed daily prices…</p>';
  let rows;
  try {
    const res = await fetch("/api/closes/" + sym, {
      credentials: "omit",
      signal: AbortSignal.timeout(10000),
    });
    const data = await res.json();
    rows = data.rows;
    if (
      !res.ok ||
      data.symbol !== sym ||
      rows.length !== 204 ||
      rows.some(
        ({ d, p }, i) =>
          !/^\d{4}-\d{2}-\d{2}$/.test(d) ||
          Date.parse(d) !==
            (Math.floor(Date.now() / 86400000) - 204 + i) * 86400000 ||
          !Number.isFinite(p) ||
          p <= 0,
      )
    )
      throw Error();
  } catch {
    if (panel.isConnected) {
      panel.innerHTML =
        '<div class="empty" role="status">Complete Kraken history is unavailable. <button id="redo">Retry</button> or <a href="#replay">try a sample replay</a>.</div>';
      panel.querySelector("button").onclick = () => explore(panel, hash);
    }
    return;
  }
  if (!panel.isConnected) return;
  const a = rows.map((r) => r.p),
    all = Object.keys(rules).map((k) => simulate(a, k, days, bps)),
    r = all.find((x) => x.id === id),
    [name, desc, , color] = rules[id];
  const alt = r.bench.at(-1),
    last = rows.at(-1),
    wins = all.filter((x) => x.value > alt).length;
  const group = (arr, selected, fn, label = "") =>
    '<div class="toggle">' +
    arr
      .map(
        (v) =>
          "<a " +
          (selected === v ? 'aria-current="true"' : "") +
          ' href="' +
          fn(v) +
          '">' +
          v +
          label +
          "</a>",
      )
      .join("") +
    "</div>";
  const next =
    r.signal.next === r.held
      ? r.held
        ? "Stay invested"
        : "Stay in cash"
      : r.held
        ? "Exit at next close"
        : "Enter at next close";
  panel.innerHTML = `<div class="tools">${group(["BTC", "ETH"], sym, (s) => link(s, id, days, bps))}${group([30, 60, 120], days, (n) => link(sym, id, n, bps), "D")}
 <label>Cost per trade<select id="friction" name="friction">${[0, 5, 15, 30].map((b) => '<option value="' + b + '" ' + (b === bps ? "selected" : "") + ">" + b + " bps</option>").join("")}</select></label></div>
 <div class="lab" style="--hue:${color}"><div class="race">
 <small>${sym} / USD · Kraken · ${days} days</small><h2>${name}</h2>
 <div class="legends"><b>${usd(r.value)} <i>${pct(r.value / 10000 - 1)}</i></b><span>Hold ${usd(alt)}</span></div>
 <div class="curves">${mini(r.equity, color, r.bench)}<div class="guide"></div></div>
 <input type="range" aria-label="Compare daily values" name="day" id="scrub" min="0" max="${days}" value="${days}">
 <output id="inspectDay" for="scrub"></output>
 </div><section class="rule"><small>Rule at the last close</small><h2>${next}</h2><p>${desc}</p>
 <div class="pair">Last close <b>${usd(last.p)}</b></div><div class="pair">Decision level <b>${usd(r.signal.level)}</b></div>
 <div class="pair">Max drawdown <b>${pct(r.draw)}</b></div><div class="pair">Time invested <b>${Math.round((100 * r.exposure) / days)}%</b></div>
 <div class="pair">Trading costs <b>${usd(r.paid)}</b></div>
 <a class="tradeLink" href="#markets/${sym}/1M">Open ${sym} paper desk →</a></section></div>
 <div class="line compare"><h2>Compare rules</h2><span>${wins} of 6 finished ahead of holding ${sym}</span></div>
 <div class="catalog">${all.map((x) => `<a style="--hue:${rules[x.id][3]}" href="${link(sym, x.id, days, bps)}" ${x === r ? 'aria-current="true"' : ""}><div class="line"><b>${rules[x.id][0]}</b><strong>${pct(x.value / 10000 - 1)}</strong></div>${mini(x.equity, rules[x.id][3], x.bench)}<div class="line"><span>${x.log.length} trades</span><span>${pct(x.draw)} drawdown</span></div></a>`).join("")}</div>
 <details><summary>Trade log · ${r.log.length} fills</summary>${r.log.map((o) => `<div class="row"><b>${o.held ? "Buy" : "Sell"}</b><span>${rows[o.i].d}</span><span>${usd(o.px)}</span><span>Cost ${usd(o.cost)}</span></div>`).join("") || "<p>No trades in this period.</p>"}</details>
 <details><summary>How this comparison works</summary><p>Each simulation starts with $10,000 in cash. A rule uses completed UTC closes through yesterday and trades at the next daily close. The benchmark buys at the first close. Both pay the selected cost on each trade and mark open positions at the last close. Gray tracks buy and hold. Drawdown measures the largest decline from a previous peak. Idle cash earns nothing. No taxes, borrowing, funding or intraday fills. Historical illustration only. No orders are placed.</p></details>`;
  panel.querySelector("#friction").onchange = (e) =>
    (location.hash = link(sym, id, days, e.target.value));
  const slider = panel.querySelector("#scrub"),
    plot = panel.querySelector(".curves");
  function inspect() {
    const i = +slider.value;
    panel.querySelector(".guide").style.left = (i / days) * 100 + "%";
    const text =
      rows.at(-1 - days + i).d +
      " · Rule " +
      usd(r.equity[i]) +
      " · Hold " +
      usd(r.bench[i]);
    slider.setAttribute("aria-valuetext", text);
    panel.querySelector("#inspectDay").textContent = text;
  }
  slider.oninput = inspect;
  inspect();
  plot.onpointermove = plot.onpointerdown = (e) => {
    const b = plot.getBoundingClientRect();
    slider.value = Math.round((days * (e.clientX - b.left)) / b.width);
    inspect();
  };
}
