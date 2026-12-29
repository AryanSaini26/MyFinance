import { resultsPanel } from "./workspace.mjs";
import { orderRows } from "./review.mjs";

export function historyPanel(p, { state, filter, horizon, names, money, marketRoute,
    strategyRoute, reviewTrades, $, csv, ask, commit, studyOpen }) {
    const result = reviewTrades(p.rows, state.orders || [], filter, horizon);
    const rows = result.fills.slice().reverse();
    $("panel").innerHTML = `
      <div id="fillStudy"></div>
      <div class="history-bar">
        <label>Asset<select id="filter" name="filter"><option value="">All assets</option>
        ${Object.keys(names)
          .map((s) => "<option>" + s + "</option>")
          .join("")}</select></label>
        <label>Period<select id="horizon" name="horizon"><option value="0">All time</option>
        ${[7, 30, 90].map((n) => '<option value="' + n + '">Last ' + n + " days</option>").join("")}</select></label>
        <div class="exports"><button id="tradeCSV">Export fills</button><button id="orderCSV">Export orders</button></div>
      </div>
      ${resultsPanel(result, money)}
      <div id="resting" hidden></div>
      <div class="line"><h2>Fills</h2><a href="${marketRoute}">${marketRoute.startsWith("#stocks") ? "Research stocks" : "Practice a trade"} →</a></div>
      <div id="trades" class="list"></div><button id="more" hidden>Show more</button>
      <p class="caption">Realized results use average cost including fees across all fills. Each sale counts once. Open positions are excluded. Times are local unless marked UTC.</p>
      <details class="scope"><summary>How the simulator works</summary>
        <p>Filters use rolling 24-hour periods. The fills export uses execution time. The orders export covers retained limit and stop orders by placement time, including cancellations. Market orders appear only in fills. Running cash includes other assets.</p>
        <p>Simulated orders require enough volume at the best observed price. The simulator cannot reproduce queue position, market impact or every price between checks. Performance here is hypothetical.</p>
      </details>
      <div class="line history-foot"><a href="#reconcile/exposure">Check a pending cancellation</a><a href="${strategyRoute(marketRoute)}">Explore strategies →</a><button data-write id="wipe">Reset portfolio</button></div>`;
    const study = $("fillStudy");
    import("./fill-study.mjs").then(({mountFillStudy}) => {
      if (!study.isConnected) return;
      const open = studyOpen;
      mountFillStudy(study, {open});
      if (open) study.scrollIntoView({block:"start"});
    }).catch(() => { study.textContent = "Sample order unavailable. Reload to retry."; });
    $("filter").value = filter;
    $("horizon").value = String(horizon);
    $("filter").onchange = $("horizon").onchange = () => {
      const period = Number($("horizon").value),
        symbol = $("filter").value;
      location.hash =
        "history" +
        (period || symbol ? "/" + (symbol || "all") : "") +
        (period ? "/" + period : "");
    };
    $("tradeCSV").disabled = !rows.length;
    $("orderCSV").disabled = !result.placed.length;
    $("orderCSV").onclick = () =>
      csv("orders", orderRows(result.placed.slice().reverse()));
    $("wipe").hidden = !p.rows.length && !state.orders?.length;
    if (!rows.length)
      $("trades").innerHTML =
        '<div class="empty">No fills in this view. <a href="#history">Show all history</a></div>';
    else {
      const root = $("trades"), more = $("more"), orders = state.orders || [];
      root.innerHTML = '<p role="status">Loading fills…</p>';
      import("./fill-receipt.mjs")
        .then(({ mountFills }) => {
          if (root.isConnected) mountFills(root, more, rows, orders, p.rows);
        })
        .catch(() => {
          if (root.isConnected)
            root.innerHTML = '<p role="status">Could not load fills. CSV export is still available.</p>';
        });
    }
    const utc = t => Number.isSafeInteger(t) && t > 0 && t <= 8.64e15 ? new Date(t).toISOString() : "";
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
          utc(r.at),
          r.symbol,
          r.side,
          r.units / 1e6,
          r.px / 1e6,
          r.fee / 100,
          r.cash / 100,
          r.pnl / 100,
          r.source,
          utc(r.quotedAt),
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
