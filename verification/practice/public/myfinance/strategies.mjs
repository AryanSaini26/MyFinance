import { attachRange } from "../terminal/range-measure.mjs";
// Each decision at close i can fill only at close i+1. Fees apply on both sides.
export const rules = {
  trend: [
    "Trend filter",
    "Hold above the prior 20-day mean. Move to cash below it.",
    20,
    "var(--rule-trend)",
  ],
  range: [
    "Range breakout",
    "Enter above the prior 20-day high. Exit below the prior 10-day low.",
    20,
    "var(--rule-range)",
  ],
  dip: [
    "Dip recovery",
    "Enter 4% below the prior 14-day mean. Exit at its mean.",
    14,
    "var(--rule-dip)",
  ],
  slow: [
    "Slow trend",
    "Hold above the prior 60-day mean. Move to cash below it.",
    60,
    "var(--rule-slow)",
  ],
  pulse: [
    "Weekly momentum",
    "Hold when the close beats the price seven days earlier.",
    7,
    "var(--rule-pulse)",
  ],
  buffer: [
    "Trend with a buffer",
    "Enter 2% above the prior 30-day mean. Exit 2% below it.",
    30,
    "var(--rule-buffer)",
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
    (other.length ? line(other, "var(--mf-tertiary)", 1.5) : "") +
    line(a, color, 2) +
    "</svg>"
  );
}
// Both curves start with the same capital before fees, including on day zero.
export function underwater(series) {
  let peak = 10000;
  return series.map(value => {
    peak = Math.max(peak, value);
    return value / peak - 1;
  });
}

export function sensitivity(prices, id, days, bps, mode) {
  const dates = mode === "dates";
  return (dates ? [0, 7, 14, 21] : [0, 5, 15, 30]).map(n => {
    const offset = dates ? n : 0;
    const cost = dates ? bps : n;
    const input = prices.slice(0, prices.length - offset);
    const r = simulate(input, id, days, cost);
    const hold = r.bench.at(-1);
    return {offset, cost, rule: r.value, hold, gap: r.value - hold};
  });
}

export function dailyCSV(rows, run, sym, bps) {
  const dates = rows.slice(-run.equity.length);
  const fills = new Map(run.log.map(o => [rows[o.i].d, o]));
  const dips = underwater(run.equity), base = underwater(run.bench);
  const fields = ["date_utc,symbol,rule,cost_bps,close_usd,rule_usd,hold_usd,rule_drawdown_pct,hold_drawdown_pct,action,rule_fee_usd"];
  for (const [i, row] of dates.entries()) {
    const o = fills.get(row.d);
    fields.push([row.d, sym, run.id, bps, row.p, run.equity[i].toFixed(2),
      run.bench[i].toFixed(2), (100*dips[i]).toFixed(4), (100*base[i]).toFixed(4),
      o ? (o.held ? "buy" : "sell") : "", (o?.cost || 0).toFixed(4)].join(","));
  }
  return fields.join("\r\n") + "\r\n";
}

const calendar = new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",year:"numeric",timeZone:"UTC"});
const dateLabel = row => calendar.format(new Date(row.d));
const lead = gap => Math.abs(gap) < 0.005 ? "Even with holding" :
  usd(Math.abs(gap)) + (gap > 0 ? " ahead of holding" : " behind holding");
const chooser = (id, label, options) => `<div class="view-switch" role="group" id="${id}" aria-label="${label}">${options.map((text,i)=>`<button type="button" aria-pressed="${i===0}">${text}</button>`).join("")}</div>`;

function bindChoice(panel, key, select) {
  const buttons = panel.querySelectorAll("#" + key + " button");
  buttons.forEach((button,i) => {
    button.onclick = () => {
      buttons.forEach(b => b.setAttribute("aria-pressed", String(b === button)));
      select(i);
    };
  });
  select(0);
}

const link = (s, id, n, bps) => "#strategies/" + [s, id, n, bps].join("/");
export function strategyChoices(ticker) {
  const subject = /^[A-Z]{1,8}$/.test(ticker) ? ticker : "this symbol";
  return `<div class="strategy-choices">
    <p class="caption">Strategy tests support BTC and ETH on Kraken. Choose a market to leave ${subject}.</p>
    <div class="toggle"><a href="#strategies/BTC">Test BTC</a><a href="#strategies/ETH">Test ETH</a></div>
  </div>`;
}
export async function explore(panel, hash) {
  const [, ticker, key, h, c] = hash.slice(1).split("/");
  const sym = ticker?.toUpperCase() || "BTC";
  if (!["BTC", "ETH"].includes(sym)) {
    panel.innerHTML = strategyChoices(sym);
    return;
  }
  const id = Object.hasOwn(rules, key) ? key : "trend",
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
        ? "Rule stays invested"
        : "Rule stays in cash"
      : r.held
        ? "Exit at next close"
        : "Entry at next close";
  panel.innerHTML = `<div class="tools">${group(["BTC", "ETH"], sym, (s) => link(s, id, days, bps))}${group([30, 60, 120], days, (n) => link(sym, id, n, bps), "D")}
 <label>Cost per trade<select id="friction" name="friction">${[0, 5, 15, 30].map((b) => '<option value="' + b + '" ' + (b === bps ? "selected" : "") + ">" + b + " bps</option>").join("")}</select></label></div>
 <div class="lab" style="--hue:${color}"><div class="race">
 <div class="lab-head"><small>${sym} / USD · Kraken · ${days} days</small><button type="button" id="dailyExport">Export CSV</button></div>
 <h2>${name}</h2>
 <p class="outcome"><strong>${lead(r.value-alt)}</strong> after costs on $10,000.</p>
 <div class="lab-head"><div class="legends"><span><i></i> Rule <b></b></span><span><i></i> Hold <b></b></span></div>
 ${chooser("metric","Chart values",["Value","Drawdown"])}</div>
 <div class="curves"></div>
 <input type="range" aria-label="Compare daily values" name="day" id="scrub" min="0" max="${days}" value="${days}">
 <output id="inspectDay" for="scrub"></output>
 </div><section class="rule"><small>Simulated signal · ${dateLabel(last)}</small><h2>${next}</h2><p>${desc}</p>
 <div class="pair">Last close <b>${usd(last.p)}</b></div><div class="pair">Decision level <b>${usd(r.signal.level)}</b></div>
 <div class="pair">Worst drawdown <b>${pct(r.draw)}</b></div><div class="pair">Time invested <b>${Math.round((100*r.exposure)/days)}%</b></div>
 <div class="pair">Trading costs <b>${usd(r.paid)}</b></div>
 <a class="tradeLink" href="#markets/${sym}/1M">Open ${sym} paper desk →</a></section></div>
 <section class="sensitivity" style="--hue:${color}" aria-labelledby="sTitle">
 <div class="lab-head"><h2 id="sTitle">What changes the result?</h2>${chooser("sMode","Compare assumptions",["Dates","Fees"])}</div>
 <div class="scenario"><div><p id="sReading" role="status"></p><p id="sNote"></p>${r.log.length<4?'<p class="thin">Fewer than four fills. A single move can dominate this result.</p>':""}</div>
 <div id="sGrid"></div></div></section>
 <div class="line compare"><h2>Compare rules</h2><span>${wins} of 6 finished ahead of holding ${sym}</span></div>
 <div class="catalog">${all.map((x) => `<a style="--hue:${rules[x.id][3]}" href="${link(sym, x.id, days, bps)}" ${x === r ? 'aria-current="true"' : ""}><div class="line"><b>${rules[x.id][0]}</b><strong>${pct(x.value / 10000 - 1)}</strong></div>${mini(x.equity, rules[x.id][3], x.bench)}<div class="line"><span>${x.log.length} trades</span><span>${pct(x.draw)} drawdown</span></div></a>`).join("")}</div>
 <details><summary>Trade log · ${r.log.length} fills</summary>${r.log.map((o) => `<div class="row"><b>${o.held ? "Buy" : "Sell"}</b><span>${rows[o.i].d}</span><span>${usd(o.px)}</span><span>Cost ${usd(o.cost)}</span></div>`).join("") || "<p>No trades in this period.</p>"}</details>
 <details><summary>How this comparison works</summary><p>Each simulation starts with $10,000 in cash. A rule uses completed UTC closes through yesterday and trades at the next daily close. The benchmark buys at the first close. Both pay the selected cost on each trade and mark open positions at the last close. Gray tracks buy and hold. Drawdown measures the largest decline from a previous peak. Idle cash earns nothing. No taxes, borrowing, funding or intraday fills. Historical illustration only. No orders are placed.</p></details>`;
  panel.querySelector("#friction").onchange = (e) =>
    (location.hash = link(sym, id, days, e.target.value));
  const slider = panel.querySelector("#scrub"),
    plot = panel.querySelector(".curves");
  const dips = underwater(r.equity), holdDips = underwater(r.bench);
  let drawMode = false;
  function inspect() {
    const i = +slider.value;
    panel.querySelector(".guide").style.left = (i / days) * 100 + "%";
    const text = rows.at(-1 - days + i).d + " · Rule " +
      (drawMode ? pct(dips[i]) : usd(r.equity[i])) + " · Hold " +
      (drawMode ? pct(holdDips[i]) : usd(r.bench[i]));
    slider.setAttribute("aria-valuetext", text);
    panel.querySelector("#inspectDay").textContent = text;
  }
  bindChoice(panel,"metric",(choice)=>{
    drawMode = choice === 1;
    const first = drawMode ? dips : r.equity;
    const second = drawMode ? holdDips : r.bench;
    const label = drawMode ? pct : usd;
    // The legend describes the end of the displayed series. The slider
    // separately reads the paired values on any earlier day.
    const figures = panel.querySelectorAll(".legends b");
    figures[0].textContent = drawMode ? pct(first.at(-1)) : pct(r.value / 10000 - 1);
    figures[1].textContent = drawMode ? pct(second.at(-1)) : pct(alt / 10000 - 1);
    const caption = drawMode ?
      "Each line shows the drop from its own highest value so far. Zero marks a peak." :
      dateLabel(rows.at(-days-1)) + " – " + dateLabel(last) + " · Completed UTC closes";
    panel.querySelector(".outcome").innerHTML = drawMode ?
      "<strong>" + pct(r.draw) + " worst decline</strong> vs " + pct(Math.min(...holdDips)) + " for holding." :
      "<strong>" + lead(r.value-alt) + "</strong> after costs on $10,000.";
    slider.setAttribute("aria-label",drawMode ? "Compare drawdowns from peak" : "Compare daily values");
    plot.innerHTML = mini(first,color,second) + '<div class="guide"></div>' +
      '<span class="high">' + label(Math.max(...first,...second)) + '</span><span class="low">' +
      label(Math.min(...first,...second)) + '</span>';
    let note = panel.querySelector(".chart-caption");
    if (!note) {
      note = document.createElement("p");
      note.className = "chart-caption";
      panel.querySelector("#inspectDay").after(note);
    }
    note.textContent = caption;
    const lo = Math.min(...first,...second), span = Math.max(...first,...second) - lo || 1;
    plot.setAttribute("aria-label","Strategy range");
    attachRange(plot, {
      key:[sym,id,days,bps,choice].join("/"), values:r.equity, benchmark:r.bench, daily:true,
      times:rows.slice(-days-1).map(row=>Date.parse(row.d)), y:i=>145-136*(first[i]-lo)/span,
      cursor:()=>+slider.value, after:note, label:"Strategy value"
    });
    inspect();
  });
  bindChoice(panel,"sMode",choice=>{
    const dates = choice === 0, mode = dates ? "dates" : "fees";
    const scenarios = sensitivity(a,id,days,bps,mode);
    const count = scenarios.filter(x=>x.gap>=0.005).length;
    const abs = Math.max(0.01,...scenarios.map(x=>Math.abs(x.gap)));
    panel.querySelector("#sReading").textContent = "The rule finished ahead in " + count +
      (dates ? " of 4 windows." : " of 4 fee scenarios.");
    panel.querySelector("#sNote").textContent = dates ?
      "Each row moves the same " + days + "-day window back one week. These dates overlap, so the results are related." :
      "Same dates and signals. Both sides pay the selected fee on every fill. 10 basis points (bps) equals 0.1%.";
    panel.querySelector("#sGrid").innerHTML = `<table><thead><tr><th scope="col">${dates?"End date":"Fee"}</th><th scope="col">Rule</th><th scope="col">Hold</th><th scope="col">Gap (USD)</th></tr></thead><tbody>${scenarios.map(x=>{
      const current = !x.offset && x.cost === bps;
      const gap = Math.abs(x.gap)<0.005 ? 0 : x.gap;
      return `<tr ${current?'aria-current="true"':""}><th scope="row">${dates?dateLabel(rows.at(-1-x.offset)):x.cost+" bps"}</th><td>${pct(x.rule/10000-1)}</td><td>${pct(x.hold/10000-1)}</td>
        <td><span class="delta" aria-hidden="true"><i style="width:${50*Math.abs(gap)/abs}%;${gap<0?"right:50%;background:var(--loss)":"left:50%"}"></i></span>${gap>0?"+":""}${usd(gap)}</td></tr>`;
    }).join("")}</tbody></table>`;
  });
  panel.querySelector("#dailyExport").onclick = () => {
    const file = new Blob([dailyCSV(rows,r,sym,bps)], { type:"text/csv;charset=utf-8" });
    const download = document.createElement("a");
    download.href = URL.createObjectURL(file);
    download.download = ["MyFinance",sym,id,last.d,days+"d",bps+"bps"].join("-")+".csv";
    download.click();
    setTimeout(()=>URL.revokeObjectURL(download.href), 10000);
  };
  slider.oninput = inspect;
  plot.onpointermove = plot.onpointerdown = (e) => {
    const b = plot.getBoundingClientRect();
    slider.value = Math.round((days * (e.clientX - b.left)) / b.width);
    inspect();
  };
}
