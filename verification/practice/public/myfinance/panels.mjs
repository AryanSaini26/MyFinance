import { listings } from "./universe.mjs";
import { names, stocks, isStock } from "./ledger.mjs";
import { open, styles } from "./orders.mjs";
export const $ = (id) => document.getElementById(id);
export function switcher(s, period) {
  const equity = isStock(s);
  const stock = equity ? s : "AAPL";
  const crypto = equity ? "BTC" : s;
  return `<div class="switches">
    <a href="#markets/${crypto}/${period}" ${equity ? "" : 'aria-current="true"'}>Crypto</a>
    <a href="#stocks/${stock}">US stocks</a>
    <a href="#markets/${stock}/${period}" ${equity ? 'aria-current="true"' : ""}>Equity perps</a>
  </div>`;
}
export function unavailableMarket(s, period, shares) {
  const listing = Object.hasOwn(listings, s);
  const desk = Object.hasOwn(names, s);
  const alternative = listing
    ? `<a class="cta" href="#stocks/${s}">Research ${s} shares</a>`
    : desk ? `<a class="cta" href="#markets/${s}/${period}">Open the ${s} paper desk</a>` : "";
  const choices = stock => Object.keys(names).filter(t => isStock(t) === stock)
    .map(t => `<a href="#markets/${t}/${period}">${t}</a>`).join("");
  $("panel").innerHTML = `<section class="sheet" id="unavailableMarket">
    <h2>${shares ? "US listing" : "Paper contract"} unavailable</h2>
    <p role="status"></p>${alternative}
    <div class="contract-choices"><h3>Choose a paper market</h3>
      <div class="toggle">${choices(false)}</div>
      <div class="toggle">${choices(true)}</div>
    </div>
    <a href="#stocks">Browse US stocks and ETFs →</a>
  </section>`;
  $("unavailableMarket").querySelector("p").textContent =
    (s === "UNAVAILABLE" ? "This symbol" : s) + " is not available " +
    (shares ? "in the US listings." : "for paper trading.");
}
export function stockPanel(s) {
  const dark = true;
  const [exchange, name] = listings[s];
  const contracts = isStock(s)
    ? `<a href="#markets/${s}/1D">Equity perps</a></div>`
    : `<button type="button" id="chooseContract" aria-expanded="false" aria-controls="contracts">Equity perps</button></div>
       <div class="contract-choices" id="contracts" hidden>
         <p class="caption">There’s no ${s} perpetual on this desk. Choose a paper contract or stay on the ${s} chart.</p>
         <div class="toggle">${Object.keys(stocks).map(ticker =>
           `<a href="#markets/${ticker}/1D">${ticker}</a>`).join("")}</div>
       </div>`;
  const link =
    "https://www.tradingview.com/symbols/" + exchange + "-" + s + "/";
  $("panel").innerHTML =
    '<div class="switches"><a href="#markets">Crypto</a><a href="#stocks/' +
    s +
    '" aria-current="true">US stocks</a>' + contracts +
    '<section class="sheet"><div class="lookup"><label>Find a stock or ETF<input type="search" name="ticker" id="lookup" placeholder="Symbol or company…" autocomplete="off" spellcheck="false"></label><label>US listings<select name="listing" id="listing"></select></label></div><div class="line"><h2>' +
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
  const chooser = $("chooseContract");
  if (chooser) chooser.onclick = () => {
    const options = $("contracts");
    options.hidden = !options.hidden;
    chooser.setAttribute("aria-expanded", String(!options.hidden));
  };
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
    if (e.key === "Enter" && search.value.trim() && picker.options[1]?.value)
      location.hash = "#stocks/" + picker.options[1].value;
  };
  const frame = document.createElement("iframe");
  frame.title = s + " stock chart from TradingView";
  frame.referrerPolicy = "strict-origin-when-cross-origin";
  frame.sandbox =
    "allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox";
  const applyFrameTheme = () => {
    const isDark = document.documentElement.dataset.theme !== "light";
    const conf = {
      autosize: true,
      symbol: exchange + ":" + s,
      interval: "15",
      timezone: "America/New_York",
      theme: isDark ? "dark" : "light",
      backgroundColor: isDark ? "rgba(15, 20, 27, 1)" : "rgba(255, 255, 255, 1)",
      gridColor: isDark ? "rgba(255, 255, 255, 0.06)" : "rgba(15, 23, 42, 0.06)",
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
  };
  applyFrameTheme();
  const onTheme = () => {
    if (!frame.isConnected) {
      window.removeEventListener("mf-themechange", onTheme);
      return;
    }
    applyFrameTheme();
  };
  window.addEventListener("mf-themechange", onTheme);
  $("widget").insertAdjacentHTML(
    "afterend",
    '<a class="proceed" target="_blank" rel="noopener noreferrer" href="' +
      link +
      '">' +
      s +
      " stock chart by TradingView ↗</a>",
  );
  $("widget").append(frame);
  import("./iex.mjs").then(({attachIex})=>{
    if (frame.isConnected) attachIex(s);
  }).catch(()=>{
    if (frame.isConnected) frame.parentElement.insertAdjacentHTML("afterend","<p>Optional IEX tools unavailable.</p>");
  });
}
export function classicPanel() {
  $("panel").innerHTML =
    '<div class="line"><p>Open <b>Account</b> inside the terminal to save or restore Practice A and B. Synthetic trades stay separate from the live paper balance.</p><a href="/terminal/" target="_blank" rel="noopener">Full screen ↗</a></div><iframe class="classic-view" src="/terminal/" title="Classic paper trading terminal"></iframe>';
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
          (o.units === 1000000 ? " unit</p>" : " units</p>") +
          (open(o) ? '<p class="order-reserve">Reserved ' +
            (o.side === "buy" ? "US$" + (o.reserve / 100).toLocaleString("en-US", {
              minimumFractionDigits: 2, maximumFractionDigits: 2,
            }) : units(o.units) + " " + o.symbol) + "</p>" : "") +
          "</div><div>" +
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
    '<details class="order-guide"><summary>When orders fill and expire</summary><p class="caption">Orders expire after 24 hours. Signed-in orders also get periodic background checks. Guests need Markets or History open. Gaps between checks can miss crossings. Stops use the next observed quote and can slip. The first eligible full order uses the displayed size. A larger order waits when only a smaller one fits. Rechecking the same observation never adds size.</p></details>';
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
