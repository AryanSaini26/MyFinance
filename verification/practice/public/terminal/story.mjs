import { attachRange } from "./range-measure.mjs";
import {
  rules,
  sampleSeries,
  prepareStudy,
  validateSeries,
} from "./strategy.mjs";

const fixed = (n) =>
  n.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
const signed = (n) =>
  (n >= 0.005 ? "+" : "") + fixed(Math.abs(n) < 0.005 ? 0 : n);
const pct = (n) => signed(n) + "%";
const date = (d) =>
  new Date(d + "T12:00Z").toLocaleDateString("en-US", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
const path = (values, y, w = 1000) =>
  values
    .map(
      (v, k) =>
        (k ? "L" : "M") +
        ((w * k) / (values.length - 1)).toFixed(2) +
        " " +
        y(v).toFixed(2),
    )
    .join("");
const mini = (values) => {
  const lo = Math.min(...values),
    hi = Math.max(...values);
  return path(
    values,
    (v) => (hi === lo ? 18 : 33 - (30 * (v - lo)) / (hi - lo)),
    180,
  );
};
function save(blob, name) {
  const a = document.createElement("a");
  a.download = name;
  a.href = URL.createObjectURL(blob);
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 15000);
}

export function openStory(series, source = "Synthetic · 360 daily bars") {
  if (document.querySelector("#story")) return;
  const rows = validateSeries(series ?? sampleSeries());
  const run = prepareStudy(rows);
  const dialog = document.createElement("dialog");
  dialog.id = "story";
  dialog.className = "lens";
  dialog.setAttribute("aria-labelledby", "story-label");
  dialog.innerHTML = `<div class="st-wrap">
  <div class="st-head"><b id="story-label">MyFinance <span>/</span> Strategy replay</b>
  <div class="st-actions"><button id="st-export">Export run ↓</button><button id="st-print">Print report</button><button id="st-close" aria-label="Close strategy replay">Close ×</button></div></div>
  <div id="st-source"></div>
  <div class="st-cover">
    <div><h2 id="st-title"></h2><p id="st-conclusion" aria-live="polite"></p></div>
    <div id="st-spread"><svg viewBox="0 0 390 104" aria-hidden="true" id="st-echo"></svg><small>Gap to buy &amp; hold · above or below zero</small></div>
  </div>
  <div class="st-options">
  <div class="st-switch" role="group" aria-label="Study period">
  <button data-window="full">Full period</button><button data-window="early">First 70%</button><button data-window="late">Last 30%</button>
  </div>
  <label>Cost per switch <select id="st-cost" aria-label="Cost per switch"><option value="0">0 bps</option><option value="5" selected>5 bps</option><option value="20">20 bps</option><option value="50">50 bps</option></select></label>
  </div>
  <div class="st-rules" role="group" aria-label="Choose strategy"></div>
  <div id="st-rule"></div>
  <div class="st-chart-head">
   <div class="st-legend"><span id="st-current"></span><span id="st-benchmark"></span></div>
   <div class="st-switch" role="group" aria-label="Chart measure"><button data-chart="values">Growth</button><button data-chart="dips">Drawdown</button></div>
  </div>
  <div id="st-chart"></div>
  <div class="st-player"><button id="st-play">▶ Play</button>
   <input id="st-time" aria-label="Study date" type="range" min="0" step="1"><span id="st-date"></span>
  </div>
  <div id="st-caption"></div>
  <div class="st-scenes" role="group" aria-label="Jump to a moment"></div>
  <div class="st-section"><h3>Does the result hold up?</h3><p id="st-insight"></p>
  <div class="st-data" id="st-comparison" tabindex="0" role="region" aria-label="Cost and time comparisons"></div></div>
  <details><summary id="st-journal"></summary><div class="st-data" id="st-fills" tabindex="0" role="region" aria-label="Trades"></div></details>
  <details open><summary>How this was calculated</summary><p id="st-method"></p><p>These are hypothetical results. The same dates and costs apply to both lines. Cash earns zero. No borrowing, taxes, final sale or extra dividends. Adjusted inputs already reflect the provider’s adjustments. Gaps count as one interval. The last daily bar may still be open.</p></details>
  <div class="st-foot">Research only · Nothing is sent to your paper account.</div>
 </div>`;
  const get = (id) => dialog.querySelector("#st-" + id),
    all = (q) => Array.from(dialog.querySelectorAll(q));
  let rule = 0,
    period = "full",
    measure = "values",
    bps = 5,
    k = 0,
    data,
    hold,
    timer,
    x,
    y,
    comparisons;
  const status = (q, key, value) =>
    all(q).forEach((b) =>
      b.setAttribute("aria-pressed", String(b.dataset[key] === String(value))),
    );
  get("source").textContent = source;
  for (let i = 0; i < 3; i++) {
    const b = document.createElement("button");
    b.dataset.rule = i;
    b.innerHTML = `<span>${rules[i].name}</span><strong></strong><svg viewBox="0 0 180 36" preserveAspectRatio="none" aria-hidden="true"><path/></svg>`;
    dialog.querySelector(".st-rules").append(b);
  }
  function stop() {
    clearInterval(timer);
    timer = null;
    get("play").textContent = "▶ Play";
  }
  function frame(i) {
    k = Math.max(0, Math.min(data.values.length - 1, i));
    const when = date(data.dates[k]);
    const a = data[measure][k],
      b = hold[measure][k];
    const format = measure === "values" ? fixed : pct;
    get("time").value = k;
    get("time").setAttribute(
      "aria-valuetext",
      when +
        ", " +
        rules[rule].name +
        " " +
        format(a) +
        ", buy and hold " +
        format(b),
    );
    get("date").textContent = when;
    get("current").textContent = rules[rule].name + "  " + format(a);
    get("benchmark").textContent = "Buy & hold  " + format(b);
    const line = get("cursor");
    line.setAttribute("x1", x(k));
    line.setAttribute("x2", x(k));
    for (const [id, n] of [
      ["dot", a],
      ["ref", b],
    ]) {
      const el = get(id);
      el.setAttribute("cx", x(k));
      el.setAttribute("cy", y(n));
    }
    const event = data.events.find((e) => e.index === k);
    const spread = data.values[k] - hold.values[k];
    const relation =
      Math.abs(spread) < 0.005
        ? "Level with buy & hold"
        : fixed(Math.abs(spread)) +
          " pp " +
          (spread > 0 ? "ahead of" : "behind") +
          " buy & hold";
    const moment =
      k === data.trough && k > 0
        ? "Low point · " +
          fixed(-data.dips[k]) +
          "% below the " +
          date(data.dates[data.peak]) +
          " peak"
        : k === data.recovery
          ? "Back to the " +
            date(data.dates[data.peak]) +
            " peak after " +
            (k - data.trough) +
            " bars"
          : event
            ? (event.side === "Enter" ? "Invested" : "Moved to cash") +
              " on the " +
              date(event.signal) +
              " signal"
            : k === 0
              ? "Start · Both at 100"
              : data.dips[k] < -0.005
                ? fixed(-data.dips[k]) + "% below peak"
                : "At peak";
    get("caption").textContent = moment + " · " + relation;
    all("[data-step]").forEach((b) =>
      b.setAttribute("aria-pressed", String(+b.dataset.step === k)),
    );
  }
  function paint() {
    const a = data[measure],
      b = hold[measure];
    const lo = Math.min(...a, ...b),
      hi = Math.max(...a, ...b);
    const spread = hi - lo || 1;
    x = (i) => (i * 1000) / (a.length - 1);
    y = (v) => (hi === lo ? 123 : 229 - ((v - lo) * 212) / spread);
    const line = path(a, y),
      base = measure === "dips" ? 17 : 244;
    const axis = hi === lo ? [hi] : [hi, lo + spread / 2, lo];
    const axisValue = (v) =>
      Math.abs(v) >= 10000
        ? Intl.NumberFormat("en", {
            notation: "compact",
            maximumFractionDigits: 1,
          }).format(v)
        : v.toFixed(1);
    const labels = axis
      .map(
        (v) =>
          `<span style="top:${(100 * y(v)) / 246}%">${axisValue(v)}${measure === "dips" ? "%" : ""}</span>`,
      )
      .join("");
    const svg = `<svg viewBox="0 0 1000 246" preserveAspectRatio="none" aria-hidden="true">
 <defs><linearGradient id="st-fill" x2="0" y2="1"><stop stop-color="currentColor" stop-opacity=".21"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs>
 ${axis.map((v) => `<path d="M0 ${y(v)}H1000" stroke="var(--line)" vector-effect="non-scaling-stroke"/>`).join("")}
 <path d="${line} L1000 ${base} L0 ${base} Z" fill="url(#st-fill)"/>
 <path d="${path(b, y)}" class="st-base"/>
 <path d="${line}" class="st-line"/>
 <line id="st-cursor" y1="0" y2="246" stroke="var(--mut)" stroke-dasharray="4 4"/>
 <circle id="st-ref" r="4" fill="var(--mut)"/><circle id="st-dot" r="5" fill="currentColor"/>
 </svg>`;
    get("chart").innerHTML = svg + labels;
    attachRange(get("chart"), {
      key:[rule,bps,measure].join("/"), values:data.values, benchmark:hold.values, daily:true,
      times:data.dates.map(t=>Date.parse(t)), x, y:i=>y(a[i]), cursor:()=>k, label:"Strategy index"
    });
    get("time").max = a.length - 1;
    frame(k);
  }
  function jump(i) {
    stop();
    frame(i);
  }
  function chapter(name, detail, i) {
    const b = document.createElement("button");
    b.dataset.step = i;
    const lead = document.createElement("span"),
      value = document.createElement("b"),
      stamp = document.createElement("small");
    lead.textContent = name;
    value.textContent = detail;
    stamp.textContent = date(data.dates[i]);
    b.append(lead, value, stamp);
    b.onclick = () => jump(i);
    dialog.querySelector(".st-scenes").append(b);
  }
  function recap() {
    dialog.querySelector(".st-scenes").replaceChildren();
    const first = data.events[0],
      last = data.values.length - 1;
    chapter(
      first ? "First entry" : "Start",
      first ? "Signal " + date(first.signal).replace(/, .*/, "") : "No entry",
      first?.index ?? 0,
    );
    chapter("Worst decline", pct(data.dips[data.trough]), data.trough);
    chapter(
      "Recovery",
      !data.trough
        ? "No decline"
        : data.recovery < 0
          ? "Still below peak"
          : data.recovery - data.trough + " bars later",
      data.recovery < 0 ? last : data.recovery,
    );
    chapter("Finish", pct(data.change), last);
  }
  function analyze() {
    const stress = Math.max(bps * 2, 10);
    comparisons = [
      ["Current window", data, hold, bps],
      [
        "Higher costs",
        run(rule, stress, period),
        run(3, stress, period),
        stress,
      ],
      ...["early", "late"].map((w) => [
        w === "early" ? "First 70%" : "Last 30%",
        run(rule, bps, w),
        run(3, bps, w),
        bps,
      ]),
    ];
    get("comparison").innerHTML =
      `<table><thead><tr><th>Scenario</th><th>Cost</th><th>${rules[rule].name}</th><th>Hold</th><th>Gap</th><th>Worst drop</th></tr></thead><tbody>${comparisons.map(([label, r, h, c]) => `<tr><td>${label}</td><td>${c} bps</td><td>${pct(r.change)}</td><td>${pct(h.change)}</td><td>${signed(r.change - h.change)} pp</td><td>${pct(r.dips[r.trough])}</td></tr>`).join("")}</tbody></table>`;
    const gap = ([, a, b]) => a.change - b.change;
    const last = gap(comparisons[3]),
      cost = gap(comparisons[1]);
    get("insight").textContent =
      `At ${stress} bps per switch the gap is ${signed(cost)} percentage points. In the last 30% at ${bps} bps it is ${signed(last)} points. Each split restarts in cash. The first 21 closes warm up the rule. These are visible slices of the same series, not independent validation.`;
    get("journal").textContent =
      "Signal and execution log · " + data.events.length + " switches";
    get("fills").replaceChildren();
    if (get("journal").parentElement.open) journal();
  }
  function journal() {
    if (get("fills").childElementCount) return;
    // Dates have been restricted to ISO calendar dates. Nothing here is user markup.
    get("fills").innerHTML = data.events.length
      ? `<table><thead><tr><th>Signal</th><th>Next close</th><th>Action</th><th>Cost in points</th><th>Index</th></tr></thead><tbody>${data.events.map((t) => `<tr><td>${t.signal}</td><td>${t.fill}</td><td>${t.side}</td><td>${t.drag.toFixed(4)}</td><td>${fixed(t.level)}</td></tr>`).join("")}</tbody></table>`
      : "<p>No switches during this period.</p>";
  }
  function refresh() {
    stop();
    const runs = rules.map((_, i) => run(i, bps, period));
    data = runs[rule];
    hold = runs[3];
    k = data.values.length - 1;
    const difference = data.change - hold.change;
    get("title").textContent =
      rules[rule].name + " returned " + pct(data.change) + ".";
    get("conclusion").textContent =
      `Buy & hold returned ${pct(hold.change)}. ${Math.abs(difference) < 0.005 ? "They finished level." : rules[rule].name + (difference > 0 ? " led by " : " trailed by ") + fixed(Math.abs(difference)) + " percentage points."}`;
    const gap = data.values.map((v, i) => v - hold.values[i]);
    const extent = Math.max(0.001, ...gap.map(Math.abs));
    const count = Math.min(52, gap.length);
    const width = 390 / count;
    get("echo").innerHTML =
      '<path d="M0 52H390"/>' +
      Array.from({ length: count }, (_, i) => {
        const value = gap[Math.round((i * (gap.length - 1)) / (count - 1))];
        const h = (48 * Math.abs(value)) / extent;
        return `<rect x="${i * width + 1}" width="${width - 2}" y="${value < 0 ? 52 : 52 - h}" height="${h}" rx="1.5" fill="${value < 0 ? "var(--lag)" : "var(--st)"}"/>`;
      }).join("");
    all("[data-rule]").forEach((b, i) => {
      b.querySelector("strong").textContent = pct(runs[i].change);
      b.querySelector("path").setAttribute("d", mini(runs[i].values));
    });
    status("[data-rule]", "rule", rule);
    status("[data-window]", "window", period);
    status("[data-chart]", "chart", measure);
    get("rule").textContent =
      rules[rule].text +
      " Otherwise hold cash. Signals take effect one close later.";
    get("method").textContent =
      `${rows.length} observations, ${data.dates[0]} to ${data.dates.at(-1)} for this chart. Both indices start at 100 after a 21-close warm-up. A signal at close t changes fractional exposure at the next available close. The previous position earns the intervening return. Each entry or exit costs ${bps / 100}% of equity. The strategy was invested for ${data.exposed} of ${k} intervals. This is a closing-price study, separate from next-open fills in the whole-share lab.`;
    recap();
    paint();
    analyze();
  }
  function fail() {
    stop();
    get("title").textContent = "Study unavailable";
    get("conclusion").textContent =
      "Check the price adjustments or select a shorter interval in Investor view.";
    all(
      ".st-options,.st-rules,#st-rule,.st-chart-head,#st-chart,.range-measure,.st-player,#st-caption,.st-scenes,.st-section,details,#st-export,#st-print",
    ).forEach((n) => (n.hidden = true));
  }
  function update() {
    try {
      refresh();
    } catch {
      fail();
    }
  }
  all("[data-rule]").forEach(
    (b) =>
      (b.onclick = () => {
        rule = +b.dataset.rule;
        update();
      }),
  );
  all("[data-window]").forEach(
    (b) =>
      (b.onclick = () => {
        period = b.dataset.window;
        update();
      }),
  );
  all("[data-chart]").forEach(
    (b) =>
      (b.onclick = () => {
        stop();
        measure = b.dataset.chart;
        status("[data-chart]", "chart", measure);
        paint();
      }),
  );
  get("journal").parentElement.ontoggle = (e) => {
    if (e.currentTarget.open) journal();
  };
  get("cost").onchange = (e) => {
    bps = Number(e.target.value);
    update();
  };
  get("time").oninput = (e) => jump(+e.target.value);
  get("chart").onclick = (e) => {
    const rect = get("chart").querySelector("svg").getBoundingClientRect();
    jump(
      Math.round(
        ((e.clientX - rect.left) / rect.width) * (data.values.length - 1),
      ),
    );
  };
  get("play").onclick = () => {
    if (timer) return stop();
    if (k === data.values.length - 1) frame(0);
    get("play").textContent = "Ⅱ Pause";
    const milestones = [
      ...new Set(
        [
          data.events[0]?.index,
          data.trough,
          data.recovery,
          data.values.length - 1,
        ].filter((i) => i > 0),
      ),
    ].sort((a, b) => a - b);
    let rest = 0;
    timer = setInterval(() => {
      if (rest > 0) {
        rest--;
        return;
      }
      const next = Math.min(
        milestones.find((i) => i > k) ?? data.values.length - 1,
        k + Math.ceil((data.values.length - 1) / 240),
      );
      if (milestones.includes(next)) rest = 34;
      frame(next);
      if (next === data.values.length - 1) stop();
    }, 60);
  };
  get("export").onclick = () =>
    save(
      new Blob(
        [
          JSON.stringify({
            version: "next-close-index-v1",
            source,
            rule: rules[rule],
            period,
            bps,
            rows,
            strategy: data,
            hold,
            scenarios: comparisons.map(([label, a, b, cost]) => ({
              label,
              cost,
              change: a.change,
              benchmark: b.change,
            })),
          }),
        ],
        { type: "application/json" },
      ),
      "MyFinance-study.json",
    );
  get("print").onclick = () => {
    stop();
    frame(data.values.length - 1);
    get("method").parentElement.open = true;
    window.print();
  };
  get("close").onclick = () => dialog.close();
  document.addEventListener("visibilitychange", stop);
  dialog.onclose = () => {
    stop();
    document.removeEventListener("visibilitychange", stop);
    dialog.remove();
  };
  document.body.append(dialog);
  update();
  dialog.showModal();
  get("close").focus({ preventScroll: true });
}
