import {showReplay} from "./receipt.mjs";
import { listings } from "./universe.mjs";
import { attachIex } from "./iex.mjs?v=30";
import { stocks, isStock } from "./ledger.mjs";
import { open, styles } from "./orders.mjs";
export const $ = (id) => document.getElementById(id);
export function switcher(s) {
  return (
    '<div class="switches"><a href="#markets" ' +
    (!isStock(s) ? 'aria-current="true"' : "") +
    '>Crypto</a><a href="#stocks/' +
    (isStock(s) ? s : "AAPL") +
    '">US stocks</a><a href="#markets/' +
    (isStock(s) ? s : "AAPL") +
    '/1D" ' +
    (isStock(s) ? 'aria-current="true"' : "") +
    ">Equity perps</a></div>"
  );
}
export function stockPanel(s) {
  const dark = true;
  const [exchange, name] = listings[s];
  const link =
    "https://www.tradingview.com/symbols/" + exchange + "-" + s + "/";
  $("panel").innerHTML =
    '<div class="switches"><a href="#markets">Crypto</a><a href="#stocks/' +
    s +
    '" aria-current="true">US stocks</a><a href="#markets/' +
    (isStock(s) ? s : "AAPL") +
    '/1D">Equity perps</a></div><section class="sheet"><div class="lookup"><label>Find a stock or ETF<input type="search" name="ticker" id="lookup" placeholder="Symbol or company…" autocomplete="off" spellcheck="false"></label><label>US listings<select name="listing" id="listing"></select></label></div><div class="line"><h2>' +
    name +
    " · " +
    s +
    '</h2><a href="' +
    link +
    '" target="_blank" rel="noopener noreferrer">Open on TradingView ↗</a></div><p class="caption">US shares · USD · The public feed can be delayed by 15 minutes. Check the chart for session and data delay. Prices may differ from the primary exchange.</p><div id="widget"></div><p class="caption">Stock charts are for research. The paper desk uses a separate equity perpetual contract that can trade outside US hours. Its price can differ from the share price.</p>' +
    (isStock(s)
      ? '<a class="proceed" href="#markets/' +
        s +
        '/1D">Practice with ' +
        s +
        " perpetual prices →</a>"
      : "") +
    "</section>";
  const picker = $("listing"),
    search = $("lookup");
  function filter() {
    const results = Object.entries(listings).filter(([sym, [, n]]) =>
      (sym + " " + n).toLowerCase().includes(search.value.trim().toLowerCase()),
    );
    picker.replaceChildren(
      ...results.map(
        ([sym, [, n]]) => new Option(sym + " · " + n, sym, false, sym === s),
      ),
    );
    if (!results.length) picker.add(new Option("No matches", ""));
    else if (search.value)
      picker.insertBefore(
        new Option("Choose a match…", "", true, true),
        picker.firstChild,
      );
    picker.disabled = !results.length;
  }
  filter();
  search.oninput = filter;
  picker.onchange = () => {
    if (picker.value) location.hash = "#stocks/" + picker.value;
  };
  search.onkeydown = (e) => {
    if (e.key === "Enter" && picker.options[1])
      location.hash = "#stocks/" + picker.options[1].value;
  };
  const frame = document.createElement("iframe");
  frame.title = s + " stock chart from TradingView";
  frame.referrerPolicy = "strict-origin-when-cross-origin";
  frame.sandbox =
    "allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox";
  const conf = {
    autosize: true,
    symbol: exchange + ":" + s,
    interval: "15",
    timezone: "America/New_York",
    theme: dark ? "dark" : "light",
    style: "1",
    locale: "en",
    allow_symbol_change: false,
    hide_side_toolbar: true,
    save_image: false,
    calendar: false,
    withdateranges: true,
  };
  frame.src =
    "https://www.tradingview-widget.com/embed-widget/advanced-chart/?locale=en#" +
    encodeURIComponent(
      JSON.stringify({
        ...conf,
        width: "100%",
        height: "100%",
        utm_source: "aryansaini.dev",
        utm_medium: "widget_new",
        utm_campaign: "advanced-chart",
      }),
    );
  $("widget").insertAdjacentHTML(
    "afterend",
    '<a class="proceed" target="_blank" rel="noopener noreferrer" href="' +
      link +
      '">' +
      s +
      " stock chart by TradingView ↗</a>",
  );
  $("widget").append(frame);
  attachIex(s);
}
export function classicPanel() {
  $("panel").innerHTML =
    '<div class="line"><p>Open <b>Account</b> inside the terminal to save or restore Practice A and B. Synthetic trades stay separate from the live paper balance.</p><a href="/terminal/">Full screen ↗</a></div><iframe class="classic-view" src="/terminal/" title="Classic paper trading terminal"></iframe>';
}
export async function statusPanel() {
  const panel = $("panel"),
    view = document.createElement("section");
  view.className = "sheet";
  view.textContent = "Checking service health…";
  panel.append(view);
  try {
    const r = await fetch("/api/practice-health", {
      cache: "no-store",
      credentials: "omit",
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) throw Error();
    const { routes, at, watch, replayOK, revision, coverage, diagnostics = [] } = await r.json();
    const probes = routes.filter((t) => t.route.startsWith("smoke_"));
    const total = probes.reduce((sum, t) => sum + t.requests, 0);
    const errors = probes.reduce((sum, t) => sum + t.errors, 0);
    const recent = ["smoke_books", "smoke_markets", "smoke_history"].every(
      key => probes.some(t => t.route === key && t.latest >= Math.floor(at / 900000) - 1),
    );
    const monitor = total
      ? `${((total - errors) * 100 / total).toFixed(2)}% of monitored requests avoided server errors (${total - errors} of ${total}). ${recent ? "All three routes sampled in the last two intervals." : "Recent coverage incomplete."}`
      : "Waiting for monitor requests.";
    const build = /^[0-9a-f]{40}$/.test(revision)
      ? ` · <a href="https://github.com/AryanSaini26/MyFinance/commit/${revision}">Practice source ${revision.slice(0, 8)}</a>`
      : "";
    view.innerHTML =
      '<div class="line"><h2>Storage reachable</h2><button id="probe">Refresh status</button></div><p class="caption">Rolling day · Updated ' +
      new Date(at).toLocaleString() +
      build + "</p><p>" +
      monitor +
      (Number.isInteger(coverage) ? ` ${coverage}/96 quarter-hours sampled across all three routes.` : "") +
      (diagnostics.length ? "</p><p>Provider signals · " + diagnostics
        .filter(d => /^[a-z_]+$/.test(d.route) && /^[a-z]+$/.test(d.outcome) && /^[a-z]+$/.test(d.cause) && Number.isInteger(d.count))
        .map(d => `${d.route} ${d.outcome} (${d.cause}) × ${d.count}`).join(" · ") : "") +
      " · Budget retry test · " +
      (replayOK === true ? "1 entry after 2 imports" : replayOK === false ? "Check failed" : "No result") +
      "</p><p>Background checks · " +
      watch.status +
      " · " +
      (watch.beat
        ? new Date(watch.beat).toLocaleString()
        : "Waiting for the first check") +
      " · " +
      (watch.waiting ?? 0) +
      " accounts due · Oldest wait " +
      Math.ceil((watch.oldestMs ?? 0) / 60000) +
      " min" +
      (watch.incident
        ? " · Incident since " + new Date(watch.incident).toLocaleString()
        : watch.recovered
          ? " · Recovered " + new Date(watch.recovered).toLocaleString()
          : "") +
      "</p>" +
      [
        "books",
        "markets",
        "history",
        "account",
        "smoke_books",
        "smoke_markets",
        "smoke_history",
      ]
        .map((key, i) => {
          const t = routes.find((r) => r.route === key);
          return (
            '<div class="row"><b>' +
            [
              "Order book snapshots",
              "Market series",
              "Daily history",
              "Account & sync",
              "Monitor · Order book",
              "Monitor · Charts",
              "Monitor · Daily history",
            ][i] +
            "</b>" +
            (t
              ? "<span>" +
                t.requests.toLocaleString() +
                (t.requests === 1 ? " request<br>" : " requests<br>") + t.errors + (t.errors === 1 ? " server error" : " server errors") + "</span><span>" +
                t.meanMs + " ms avg<br>" + t.slow + " over 2s</span><span>" +
                (t.samples
                  ? "p95 " + (t.p95UpperMs ? "≤ " + t.p95UpperMs : "&gt; 10000") +
                    " ms<br>" + t.samples.toLocaleString() + (t.samples === 1 ? " sample" : " samples")
                  : "Waiting for p95 samples") + "</span>"
              : "<span>No requests yet</span>") +
            "</div>"
          );
        })
        .join("") +
      '<p class="caption">API p95 shows the upper edge of a latency bucket. Monitor percentages cover sampled requests in 15-minute intervals. They do not measure continuous uptime. The retry test uses an isolated example budget. Empty periods have no samples. Counts exclude direct WebSocket and TradingView traffic. Client validation and expired sign-ins are excluded from the server error count.</p>';
    if (view.isConnected) showReplay(view);
    if (view.isConnected)
      $("probe").onclick = () => {
        view.remove();
        statusPanel();
      };
  } catch {
    view.textContent = "Status unavailable. Reload to retry.";
  }
}
export function pendingOrders(
  state,
  { units, price, ask, commit },
  history = false,
) {
  const box = $("resting"),
    list = (state.orders || [])
      .filter((o) => history || open(o))
      .slice()
      .reverse();
  if (!list.length) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  box.innerHTML =
    '<div class="line"><h2>' +
    (history ? "Order activity" : "Open orders") +
    '</h2><span id="orderHealth" role="status">Checking prices…</span></div>' +
    list
      .map(
        (o) =>
          '<div class="row"><div><b>' +
          o.side.toUpperCase() +
          " · " +
          o.symbol +
          "</b><p>" +
          styles[o.kind] +
          " · " +
          units(o.units) +
          " units</p></div><div>" +
          (o.stop ? "Stop " + price(o.stop) : "") +
          (o.limit ? "<p>Limit " + price(o.limit) + "</p>" : "") +
          "</div><div>" +
          o.status +
          "<p>" +
          o.source +
          '</p><p data-decision="' +
          o.id +
          '">' +
          (o.reason || (open(o) ? "Waiting for a check" : "")) +
          "</p></div>" +
          (open(o)
            ? '<button data-write data-drop="' +
              o.id +
              '">Cancel order</button>'
            : "<span>" + new Date(o.created).toLocaleDateString() + "</span>") +
          "</div>",
      )
      .join("") +
    '<p class="caption">Orders expire after 24 hours. Signed-in orders also get periodic background checks. Guests need Markets or History open. Gaps between checks can miss crossings. Stops use the next observed quote and can slip. The first eligible full order uses the displayed size. A larger order waits when only a smaller one fits. Rechecking the same observation never adds size.</p>';
  if (!list.some(open)) $("orderHealth").hidden = true;
  for (const b of box.querySelectorAll("[data-drop]"))
    b.onclick = () =>
      ask(
        "Cancel order?",
        "Release the reserved balance or units.",
        "Cancel order",
        () =>
          commit({ type: "cancel", id: b.dataset.drop }, "Order cancelled."),
      );
}
