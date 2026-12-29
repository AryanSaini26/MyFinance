import {
  performanceData,
  historyMap,
  needed,
  keyOf,
  periods,
  windowFor,
} from "./returns.mjs";
import { fresh, gross } from "./ledger.mjs";
import { free } from "./orders.mjs";
const fmt = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});
const money = (c) => (c === null ? "—" : fmt.format(c / 100));
// Derive all three figures from the same ledger snapshot as the order ticket.
export function paperFunds(id, funds) {
  const { cash, reserved, total, pending } = funds;
  const orders = pending === 1 ? "1 open order" : pending + " open orders";
  const row = (name, amount) =>
    `<div class="return-row"><span>${name}</span><strong>${money(amount)}</strong></div>`;
  return `<div class="paper-funds" id="${id}" role="group" aria-label="Paper cash in USD">
    ${row("Cash · USD", total)}
    ${row(pending ? `<a href="#history">Reserved · ${orders}</a>` : "Reserved", reserved)}
    ${row("Available", cash)}
  </div>`;
}
const pct = (n) =>
  n === null
    ? "—"
    : (100 * n).toFixed(Math.abs(n) > 0 && Math.abs(n) < 0.0001 ? 4 : 2) + "%";
const day = (t) =>
  new Date(t).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
  });
const get = async (item, period, signal) => {
  const path =
    "/api/markets/" +
    item.symbol +
    "/" +
    period +
    "?venue=" +
    encodeURIComponent(item.source);
  const r = await fetch(path, {
    credentials: "omit",
    signal: AbortSignal.any([signal, AbortSignal.timeout(9500)]),
  });
  if (!r.ok) throw Error();
  return r.json();
};
function chart(data) {
  const rows = data.points,
    values = rows
      .flatMap((row) => [row.value, row.benchmark])
      .filter((v) => v != null);
  const lo = Math.min(...values),
    hi = Math.max(...values);
  if (!values.length) return "<p>Waiting for the matching market prices.</p>";
  const sx = (t) =>
    12 + ((t - rows[0].t) / Math.max(1, rows.at(-1).t - rows[0].t)) * 716;
  const sy = (n) => (hi === lo ? 104 : 186 - (164 * (n - lo)) / (hi - lo));
  function trace(field) {
    let next = "M",
      line = "";
    for (const p of rows) {
      if (p[field] == null) {
        next = "M";
        continue;
      }
      line += next + sx(p.t).toFixed(1) + " " + sy(p[field]).toFixed(1);
      next = "L";
    }
    return line;
  }
  const point = rows.at(-1);
  return `<svg viewBox="0 0 740 206" preserveAspectRatio="none" class="flow-graph" aria-hidden="true">
    ${[22, 63, 104, 145, 186].map((y) => `<path d="M12 ${y}H728" stroke="var(--line)" stroke-dasharray="4 5"/>`).join("")}
    <path id="returnCursor" d="" stroke="var(--sub)" stroke-dasharray="2 4"/><path d="${trace("benchmark")}" fill="none" stroke="var(--compare)" vector-effect="non-scaling-stroke" stroke-width="2" stroke-dasharray="6 4"/>
    <path d="${trace("value")}" fill="none" stroke="var(--accent)" vector-effect="non-scaling-stroke" stroke-width="2.5"/>
    ${point.value !== null ? `<circle cx="${sx(point.t)}" cy="${sy(point.value)}" fill="var(--accent)" r="5"/>` : ""}</svg>
    <div class="flow-axis"><span>${day(rows[0].t)}</span><span>${day(point.t)}</span></div>`;
}
export function performanceView(root, { state, rows, period, commit, dirty, marketRoute = "#markets" }) {
  const funds = free(state);
  const balances = paperFunds("performanceCash", funds);
  if (!rows.length) {
    root.innerHTML = `<section class="start-invest"><div class="practice-balance"><span>Paper buying power · USD</span>
    <h2>${money(funds.cash)} <span>ready to invest</span></h2>
    ${balances}</div><div class="practice-next"><h3>${funds.pending ? "Your open orders" : "Try your first paper trade"}</h3>
    <p>No completed trades. ${funds.pending
      ? "Open buy orders reserve cash for the purchase and its fee. Review or cancel them in Trade history."
      : "After your first paper buy, compare your results with buying and holding that asset, including fees."}</p>
    <a class="cta" href="${marketRoute}">${marketRoute.startsWith("#stocks") ? "Research stocks" : "Practise a trade"}</a> <a href="#replay">Replay six decisions</a> <a href="#reconcile/exposure">Check open exposure</a> · <a href="#reconcile/fills">Review partial fills</a></div></section>`;
    return () => {};
  }
  root.innerHTML = `<section class="flow-wrap perf-grid"><div class="flow-main">
    <div class="flow-top"><h2>Account value</h2><div class="seg">${Object.keys(
      periods,
    )
      .map(
        (p) =>
          `<a href="#performance/all/${p}" ${period === p ? 'aria-current="true"' : ""}>${p}</a>`,
      )
      .join("")}</div></div>
    <div id="accountPlot"><p>Checking each instrument…</p></div>
    <label class="srlabel" for="point">Inspect a data point</label><input id="point" name="point" type="range" min="0" step="1" max="0" value="0" disabled>
    <p class="flow-note" id="pointLabel"></p></div><div class="flow-side"><h3>All time · USD</h3>${balances}<div id="returns"></div></div></section>
    <p class="flow-note" id="returnNote" role="status"></p>
    <details class="dates-editor"><summary>How to read these returns</summary><p>The account starts with US$10,000. The comparison invests the same starting value in your first asset at the first fill price, or at the opening sample for a shorter window. Both include a 0.05% entry fee. Your trades also include sale fees. Cash earns no interest.</p>
    <p>Closed candles mark earlier positions every ${period === "1D" ? "15 minutes" : period === "1W" ? "hour" : "4 hours"}. A month spans 30 days. Current estimates use the bid on the original market, before selling fees. A quote from a different venue cannot substitute. Drawdown uses sampled account peaks. No funding, tax, deposits or dividends. The chart omits missing prices.</p></details>
    <p class="flow-note"><a href="#reconcile/exposure">Check open exposure</a> · <a href="#reconcile/fills">Review partial fills</a> · <a href="#reconcile/portfolio">Explain a portfolio change</a></p>
    <div class="line jp-title"><h2>Decision journal</h2><a href="#history">All orders & fills</a></div>
    <div id="journalEntry"></div>`;
  const el = (id) => root.querySelector("#" + id);
  let index = rows.length - 1;
  function journal() {
    const f = rows[index];
    el("journalEntry").innerHTML = `<section class="jr">
      <div><label>Decision<select id="pick" name="decision"></select></label>
      <p id="originalReason"></p><p class="flow-note">${f.source} · ${f.units / 1e6} units at ${fmt.format(f.px / 1e6)} · ${money(f.fee)} fee</p>
      <p id="counterfactual"></p></div>
      <form id="journalForm"><label>What did you learn?<input id="reflection" name="reflection" autocomplete="off" maxlength="160" placeholder="What would change your mind?…" /></label>
      <div class="line"><button class="primary" data-write>Save reflection</button><span role="status" class="flow-note" id="noteStatus"></span></div></form></section>`;
    for (let i = rows.length - 1; i >= 0; i--) {
      const r = rows[i];
      el("pick").add(
        new Option(day(r.at) + " · " + r.side + " " + r.symbol, i),
      );
    }
    el("pick").value = String(index);
    el("pick").onchange = (e) => {
      index = Number(e.target.value);
      journal();
    };
    el("originalReason").textContent =
      f.thesis || "No reason recorded at entry.";
    el("reflection").value = f.note || "";
    el("reflection").oninput = () => {
      const changed = el("reflection").value !== (f.note || "");
      dirty(changed);
      el("pick").disabled = changed;
      el("noteStatus").textContent = changed ? "Unsaved" : "";
    };
    el("journalForm").onsubmit = (e) => {
      e.preventDefault();
      commit(
        { type: "note", id: f.id, note: el("reflection").value },
        "Journal saved.",
      );
    };
    compare();
  }
  function compare() {
    const f = rows[index],
      q = books.get(keyOf(f)),
      buy = f.side === "buy";
    const difference = fresh(q)
      ? (buy ? 1 : -1) * (gross(f.units, q.bid) - f.amount) - f.fee
      : null;
    el("counterfactual").textContent =
      difference === null
        ? "Waiting for the original market."
        : (buy
            ? "Holding this purchase vs keeping cash"
            : "Selling then vs holding until now") +
          " · " +
          money(difference) +
          " at the latest bid, before any future sale fee. Other trades excluded.";
  }
  const books = new Map(),
    history = new Map(),
    controller = new AbortController();
  const { signal } = controller;
  let busy = false,
    until = 0;
  journal();
  const stat = (k, v) =>
    `<div class="return-row"><span>${k}</span><strong>${v}</strong></div>`;
  function paint() {
    const r = performanceData(state.fills, period, history, books);
    el("accountPlot").innerHTML =
      `<strong class="net-value">${money(r.equity)}</strong>
      <div class="legend-bar"><span>Portfolio ${pct(r.change)}</span><span>Buy &amp; hold ${rows[0].symbol} ${pct(r.benchmark)}</span></div>${chart(r)}`;
    el("returns").innerHTML =
      stat("Realized", money(r.realized)) +
      stat("Unrealized", money(r.unrealized)) +
      stat("Fees paid", money(r.fees)) +
      stat("Total gain / loss", money(r.net)) +
      stat("Drawdown · " + period, pct(r.drawdown));
    el("returnNote").textContent =
      r.equity === null
        ? "Valuation paused. Waiting for a fresh bid for every position."
        : !r.complete
          ? "History incomplete. Drawdown paused until the missing prices return."
          : r.benchmark === null
            ? "Benchmark waiting for its original market."
            : "Positions marked at the bid · Before exit fees · Updated " +
              day(Date.now());
    const slider = el("point");
    const end = slider.value === slider.max;
    slider.max = String(r.points.length - 1);
    slider.disabled = false;
    if (end) slider.value = slider.max;
    slider.oninput = () => {
      const p = r.points[+slider.value];
      const x =
        12 +
        (716 * (p.t - r.points[0].t)) /
          Math.max(1, r.points.at(-1).t - r.points[0].t);
      el("returnCursor")?.setAttribute("d", "M" + x + " 14V195");
      const label =
        day(p.t) +
        " · Portfolio " +
        money(p.value) +
        " · Hold " +
        money(p.benchmark);
      el("pointLabel").textContent = label;
      slider.setAttribute("aria-valuetext", label);
    };
    slider.oninput();
    compare();
    const graph = el("accountPlot").querySelector("svg");
    if (graph)
      graph.onclick = (event) => {
        const box = graph.getBoundingClientRect();
        const fraction =
          (((event.clientX - box.left) * 740) / box.width - 12) / 716;
        const start = r.points[0].t,
          needle = start + fraction * (r.points.at(-1).t - start);
        slider.value = r.points.reduce(
          (k, p, i) =>
            Math.abs(p.t - needle) < Math.abs(r.points[k].t - needle) ? i : k,
          0,
        );
        slider.oninput();
      };
  }
  async function refresh() {
    if (signal.aborted || busy || document.hidden) return;
    busy = true;
    const t = Date.now(),
      items = needed(rows, period, t);
    if (until <= t) {
      history.clear();
      until = windowFor(period, t).end + periods[period][0];
    }
    const tasks = [];
    for (const item of items) {
      if (!history.get(keyOf(item)))
        tasks.push(async () => {
          const v = await get(item, period, signal);
          history.set(keyOf(item), historyMap(v, item.source, period, t));
        });
    }
    const selected = rows[index];
    if (!items.some((i) => keyOf(i) === keyOf(selected))) items.push(selected);
    for (const item of items)
      tasks.unshift(async () => {
        const q = await get(item, "book", signal);
        if (
          keyOf(q) === keyOf(item) &&
          Number.isSafeInteger(q.bid) &&
          q.bid > 0
        )
          books.set(keyOf(item), q);
      });
    const run = async () => {
      while (tasks.length && !signal.aborted) {
        try {
          await tasks.shift()();
        } catch {}
      }
    };
    await Promise.all(Array.from({ length: 5 }, run));
    busy = false;
    if (!signal.aborted) paint();
  }
  const timer = setInterval(refresh, 8000);
  const age = setInterval(() => {
    if (books.size && [...books.values()].some((q) => !fresh(q))) {
      for (const [key, q] of books) if (!fresh(q)) books.delete(key);
      paint();
    }
  }, 1000);
  refresh();
  return () => {
    clearInterval(timer);
    clearInterval(age);
    controller.abort();
  };
}
