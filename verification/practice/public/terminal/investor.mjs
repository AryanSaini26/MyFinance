import { attachRange } from "./range-measure.mjs";
import { riskView } from "./lens.mjs";
import { mountHistory } from "./history.mjs";
import {
  canada,
  isCanadian,
  chart,
  importSeries,
  canadianBars,
  stream,
} from "./markets.mjs";
let currency = "USD";
import { holdingsView } from "./holdings.mjs";
import {
  periods,
  equity,
  cryptoPair,
  metal,
  cleanBars,
  windowOf,
  change,
  intersect,
  simulate,
  headlines,
  assets,
  pathOf,
  request,
} from "./returns.mjs";
const $ = (id) => document.getElementById("iv-" + id),
  set = (id, value) => {
    $(id).textContent = value;
  };
const usd = (x) =>
    x.toLocaleString("en-US", {
      style: "currency",
      currency,
      maximumFractionDigits: x < 1 && x > 0 ? 6 : 2,
    }),
  pct = (x) => (x > 0 ? "+" : "") + x.toFixed(2) + "%";
const base = "https://data.alpaca.markets/";
const pairs = ["BTC/USD", "ETH/USD", "SOL/USD"],
  metals = ["XAU", "XAG"];
const quick = [
  ...pairs,
  ...metals,
  "GLD",
  "SLV",
  "SPY",
  "QQQ",
  "VTI",
  "AAPL",
  "GOOG",
  "MSFT",
  "NVDA",
  "TSLA",
  "AMZN",
  "META",
  "AMD",
  "AVGO",
  "BRK.B",
  "JPM",
  "XOM",
  "COST",
  "NFLX",
  "SHOP",
  "COIN",
];
const label = {
  ...Object.fromEntries(canada.map((c) => [c.s, c.label])),
  XAU: "Gold spot",
  XAG: "Silver spot",
  GLD: "Gold trust shares",
  SLV: "Silver trust shares",
  "BTC/USD": "Bitcoin",
  "ETH/USD": "Ether",
  "SOL/USD": "Solana",
  SPY: "S&P 500 ETF",
  QQQ: "Nasdaq-100 ETF",
  VTI: "Total US market ETF",
};
const symbol = (x) =>
  ({
    BTC: "BTC/USD",
    ETH: "ETH/USD",
    SOL: "SOL/USD",
    GOLD: "XAU",
    SILVER: "XAG",
    BITCOIN: "BTC/USD",
  })[x.trim().toUpperCase()] || x.trim().toUpperCase();
function el(tag, txt, cls) {
  const x = document.createElement(tag);
  x.textContent = txt;
  if (cls) x.className = cls;
  return x;
}
function lineChart(data, compare, key) {
  const chart = $("plot"),
    left = data[0].p,
    b = data[0].b;
  const a = data.map((x) => 100 * (x.p / left - 1)),
    other = compare ? data.map((x) => 100 * (x.b / b - 1)) : [];
  const top = Math.max(...a, ...other, 0),
    bot = Math.min(...a, ...other, 0),
    diff = top - bot || 1;
  const y = (p) => 212 - ((p - bot) / diff) * 192,
    x = (i) => (i / (a.length - 1)) * 760;
  const path = (arr) =>
    arr
      .map((p, i) => (i ? "L" : "M") + x(i).toFixed(1) + " " + y(p).toFixed(1))
      .join("");
  const color = a.at(-1) >= 0 ? "var(--up)" : "var(--down)";
  chart.innerHTML =
    '<defs><linearGradient id="iv-shade" x1="0" x2="0" y1="0" y2="1"><stop stop-color="' +
    color +
    '" stop-opacity=".22"/><stop offset="1" stop-color="' +
    color +
    '" stop-opacity=".01"/></linearGradient></defs>' +
    [20, 68, 116, 164, 212]
      .map((k) => '<path d="M0 ' + k + 'H760" stroke="var(--line)"/>')
      .join("") +
    '<path d="M0 ' +
    y(0) +
    'H760" stroke="var(--mut)" stroke-dasharray="4 5"/><path d="' +
    path(a) +
    'L760 228H0Z" fill="url(#iv-shade)"/><path d="' +
    path(a) +
    '" fill="none" stroke="' +
    color +
    '" stroke-width="2.5"/>' +
    (compare
      ? '<path d="' +
        path(other) +
        '" fill="none" stroke="var(--accent)" stroke-width="2.2"/>'
      : "") +
    '<line id="iv-rule" y1="0" y2="228" stroke="var(--mut)" stroke-dasharray="3 3"/>';
  let index;
  function read(i) {
    index = Math.max(0, Math.min(i, data.length - 1));
    $("rule").setAttribute("x1", x(index));
    $("rule").setAttribute("x2", x(index));
    set(
      "read",
      data[index].d +
        "   ·   " +
        usd(data[index].p) +
        "   ·   " +
        pct(a[index]) +
        (compare ? "   /   " + compare + " " + pct(other[index]) : ""),
    );
  }
  chart.onpointermove = (e) => {
    const r = chart.getBoundingClientRect();
    read(Math.round(((e.clientX - r.left) / r.width) * (a.length - 1)));
  };
  chart.onpointerleave = () => read(a.length - 1);
  chart.onkeydown = (e) => {
    if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) {
      e.preventDefault();
      e.stopPropagation();
      read(
        e.key === "Home"
          ? 0
          : e.key === "End"
            ? a.length - 1
            : index + (e.key === "ArrowLeft" ? -1 : 1),
      );
    }
  };
  read(a.length - 1);
  attachRange(chart, {
    key, values:data.map(row=>row.p), times:data.map(row=>Date.parse(row.d)), daily:true,
    benchmark:compare ? data.map(row=>row.b) : null, x, y:i=>y(a[i]), cursor:()=>index
  });
}
export function install({ auth, current, add, privateDesk, desk }) {
  const dialog = document.createElement("dialog");
  dialog.id = "iv-panel";
  dialog.setAttribute("aria-labelledby", "iv-title");
  dialog.innerHTML = `<div class="iv-head"><div><small>MyFinance &nbsp; / &nbsp; Markets</small><h2 id="iv-title">Investor view</h2></div><button id="iv-close">Back to desk ×</button></div>
 <form id="iv-search"><input autocomplete="off" id="iv-name" aria-label="Ticker or company" placeholder="Ticker or company · RY.TO / TSXV .V" list="iv-list" required/><datalist id="iv-list"></datalist><button class="iv-go">Look up</button><button type="button" id="iv-refresh" aria-label="Refresh market data">↻</button></form>
 <div id="iv-quick"></div><div id="iv-help"></div>
<div id="iv-track" hidden><button id="iv-tape">Use live book</button><span id="iv-print"></span></div>
<div id="iv-ca" hidden><div id="iv-ca-chart"></div><details id="iv-personal"><summary>Personal Canadian data</summary><p>For CAD listings only. Search the Twelve Data catalogue or use your own <a target="_blank" rel="noreferrer" href="https://www.alphavantage.co/support/#api-key">Alpha Vantage key</a> to request up to 100 recent daily closes and cash dividends directly from the provider. Two requests per lookup. Coverage varies.</p>
<div class="iv-tools"><button id="iv-directory">Load Canadian listings</button><input autocomplete="off" type="password" id="iv-key" placeholder="Personal Alpha Vantage key" aria-label="Personal Alpha Vantage key"><button id="iv-fetch">Get daily prices</button></div><p id="iv-status" role="status"></p></details></div>
 <div class="iv-columns"><div><div class="iv-head"><h3 id="iv-symbol"></h3><button id="iv-add" hidden>Open on paper desk →</button></div>
 <div id="iv-price"></div><div id="iv-best" aria-live="off"></div><div id="iv-source"></div><p role="status" id="iv-msg"></p>
 <div id="iv-body" hidden><div class="iv-tools" id="iv-mode" hidden><button id="iv-raw" aria-pressed="true">Price</button><button id="iv-adjust" aria-pressed="false">Dividend adjusted</button><span id="iv-gap"></span></div><div id="iv-periods"></div><div id="iv-read"></div>
 <svg id="iv-plot" tabindex="0" role="img" aria-label="Price return. Use left and right arrows to inspect daily values." viewBox="0 0 760 228" preserveAspectRatio="none"></svg>
 <div class="iv-head"><small id="iv-start"></small><small id="iv-end"></small></div>
 <div class="iv-head"><span id="iv-delta"></span><label>Compare <select id="iv-compare" aria-label="Compare with"></select></label></div>
 <div id="iv-risk"></div><small id="iv-compareNote"></small><p><span id="iv-basis"></span> Daily bars can include an unfinished session. Missing periods show a dash.</p>
 </div>
 <details><summary>Use your own history</summary><p>Use date,close or add one column named dividend (cash per share on ex-date, zero otherwise) or adjusted_close. Use split-adjusted prices and consistent per-share dividends. Up to 10,000 days, kept in memory. The example is fictional.</p><div class="iv-tools"><select id="iv-currency" aria-label="File currency"><option>USD</option><option>CAD</option></select><button id="iv-example">Try dividend example</button></div><p></p><input type="file" accept=".csv" id="iv-csv" aria-label="Import daily prices"/></details></div>
 <div><section id="iv-lab"><h3>Monthly investing</h3><label>Contribution · <span id="iv-unit">USD</span><input id="iv-pay" type="number" min="1" max="1000000" step="1" value="250"/></label><div id="iv-model"></div>
 <details><summary>How the comparison works</summary><p>Buy fractional units at the first observed close in each month, starting with the selected period. Compare with investing all deposits on day one. Assumes that cash was available upfront. Drawdown measures the largest drop from a prior high in the asset price. Uses the selected return basis. Excludes fees, taxes and idle cash interest. A historical exercise, not a forecast.</p></details></section>
 <section><h3>Market news</h3><div id="iv-news"></div></section></div></div>`;
  document.body.append(dialog);
  const holdings = holdingsView(load),
    resetHistory = mountHistory(privateDesk, desk);
  let raw = [],
    total = [],
    useTotal = false,
    caListings = canada,
    tape,
    src = "";
  $("personal").hidden = !privateDesk;
  $("example").onclick = () =>
    load("CSV", {
      ...importSeries(
        "date,close,dividend\n2025-01-02,100,0\n2025-07-02,98,2\n2026-01-02,100,0",
      ),
      currency: "CAD",
      source: "Fictional dividend example",
    });
  function directoryEntries() {
    return [
      ...caListings,
      ...(directory.length
        ? [...directory, ...pairs.map((s) => ({ s, label: label[s] }))]
        : quick.map((s) => ({ s, label: label[s] || s }))),
    ];
  }
  $("directory").onclick = async () => {
    const sig = control.signal;
    set("status", "Checking Canadian listings…");
    const result = await Promise.allSettled(
      ["stocks?exchange=TSX", "stocks?exchange=TSXV", "etf?exchange=TSX"].map(
        (path) =>
          request("https://api.twelvedata.com/" + path + "&format=JSON", sig),
      ),
    );
    if (sig.aborted) return;
    const list = new Map(canada.map((x) => [x.s, x]));
    for (const r of result)
      if (r.status === "fulfilled" && Array.isArray(r.value?.data))
        for (const x of r.value.data) {
          if (
            x?.currency !== "CAD" ||
            !["TSX", "TSXV"].includes(x.exchange) ||
            typeof x.name !== "string"
          )
            continue;
          const s = x.symbol + (x.exchange === "TSX" ? ".TO" : ".V");
          if (isCanadian(s)) list.set(s, { s, label: x.name.slice(0, 110) });
        }
    caListings = [...list.values()];
    choices();
    set(
      "status",
      caListings.length === canada.length
        ? "Directory unavailable. Quick picks remain available."
        : caListings.length.toLocaleString() +
            " CAD listings · Search by name or ticker above.",
    );
  };
  $("fetch").onclick = async () => {
    const key = $("key").value.trim(),
      sig = control.signal,
      s = chosen;
    $("key").value = "";
    if (
      !privateDesk ||
      !isCanadian(s) ||
      /[-.]U[.](TO|V)$/.test(s) ||
      !/^[a-zA-Z0-9]{4,64}$/.test(key)
    ) {
      set("status", "Use a CAD listing and valid personal key.");
      return;
    }
    set("status", "Checking daily data and dividends…");
    $("fetch").disabled = true;
    try {
      const result = await canadianBars(s, key, sig);
      if (!sig.aborted)
        void load(s, {
          ...result,
          currency: "CAD",
          source:
            "Alpha Vantage · unadjusted closes · check for splits" +
            (result.total ? "" : " · dividends unavailable"),
        });
    } catch {
      if (!sig.aborted)
        set(
          "status",
          "Canadian data unavailable. Check your symbol, key and daily limit.",
        );
    } finally {
      $("fetch").disabled = false;
    }
  };
  $("tape").onclick = () => {
    if (tape) {
      tape.abort();
      tape = null;
      set("print", "");
      set("tape", "Use live book");
      return;
    }
    tape = new AbortController();
    set("tape", "Stop live book");
    tape.signal.addEventListener("abort", () => holdings.depth(false, null), {
      once: true,
    });
    stream(chosen, tape.signal, (t, b) => {
      set("print", t);
      holdings.depth(true, b);
    });
  };
  function basis(flag) {
    useTotal = flag;
    points = flag ? total : raw;
    $("raw").setAttribute("aria-pressed", String(!flag));
    $("adjust").setAttribute("aria-pressed", String(flag));
    comparison = [];
    $("compare").value = "";
    set("compareNote", "");
    render();
  }
  $("raw").onclick = () => basis(false);
  $("adjust").onclick = () => basis(true);

  let directory = [],
    points = [],
    comparison = [],
    chosen = "BTC/USD",
    period = "1Y",
    control,
    clock,
    loading = false,
    newsBusy = false,
    dirBusy = false;
  const choices = () => {
    const q = $("name").value.trim().toLowerCase();
    const entries = directoryEntries();
    $("list").replaceChildren(
      ...entries
        .filter(
          (x) =>
            !q ||
            x.s.toLowerCase().startsWith(q) ||
            x.label.toLowerCase().includes(q),
        )
        .slice(0, 35)
        .map((x) => {
          const o = el("option", x.label);
          o.value = x.s;
          return o;
        }),
    );
  };
  $("name").oninput = choices;
  $("name").onfocus = () => $("name").select();
  const helper = () =>
    set(
      "help",
      auth()
        ? directory.length
          ? directory.length.toLocaleString() +
            " active US listings searchable by name or ticker · IEX coverage varies."
          : "Enter an active US ticker. Directory loads when available."
        : "BTC, ETH, SOL and spot metals are available without a key. " +
            (privateDesk
              ? "Connect IEX on the desk for US stocks, ETFs and news."
              : "Stock charts are delayed. IEX and news require the private workspace."),
    );
  async function directoryLoad(signal) {
    if (!auth() || directory.length || dirBusy) return;
    dirBusy = true;
    try {
      const d = assets(
        await request(
          "https://paper-api.alpaca.markets/v2/assets?status=active&asset_class=us_equity",
          signal,
          auth(),
        ),
      );
      if (!signal.aborted) {
        directory = d;
        choices();
        helper();
      }
    } catch {
      if (!signal.aborted)
        set(
          "help",
          "Company directory unavailable. Enter a US ticker directly.",
        );
    } finally {
      dirBusy = false;
    }
  }
  async function history(s, signal, adjust = false) {
    const raw = await request(
      base +
        (adjust
          ? pathOf(s).replace("adjustment=split", "adjustment=all")
          : pathOf(s)),
      signal,
      cryptoPair(s) ? null : auth(),
    );
    if (raw.next_page_token)
      throw Error("History incomplete. Import a complete CSV.");
    return cleanBars(cryptoPair(s) ? raw.bars?.[s] : raw.bars);
  }
  async function news(s, signal) {
    if (isCanadian(s)) {
      set(
        "news",
        "For issuer filings, check SEDAR+. US ticker news stays separate.",
      );
      const a = el("a", "Open SEDAR+ ↗");
      a.href = "https://www.sedarplus.ca/";
      a.target = "_blank";
      a.rel = "noreferrer";
      $("news").append(a);
      return;
    }
    if (!auth() || s === "CSV" || metal(s)) {
      set(
        "news",
        metal(s)
          ? "For fund-specific news, select GLD or SLV."
          : s === "CSV"
            ? "No news attached to imported prices."
            : "Connect an eligible Alpaca paper account in the private terminal to read headlines.",
      );
      return;
    }
    if (newsBusy) return;
    newsBusy = true;
    const code = s.replace("/", "");
    try {
      const data = await request(
        base +
          "v1beta1/news?symbols=" +
          encodeURIComponent(code) +
          "&sort=desc&limit=10&start=" +
          new Date(Date.now() - 14 * 86400000).toISOString().slice(0, 10),
        signal,
        auth(),
      );
      if (signal.aborted) return;
      const rows = headlines(data, code);
      $("news").replaceChildren(
        el(
          "small",
          rows.length
            ? "Alpaca · checks every minute while visible"
            : "No matching articles in 14 days.",
        ),
      );
      for (const row of rows) {
        const a = el("a", row.title);
        a.href = row.href;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.append(
          el(
            "small",
            row.source +
              " · " +
              row.time.slice(0, 16).replace("T", " ") +
              " UTC",
          ),
        );
        $("news").append(a);
      }
    } catch {
      if (!signal.aborted)
        set("news", "Headlines unavailable. Check feed access or try later.");
    } finally {
      if (!signal.aborted) newsBusy = false;
    }
  }
  function render() {
    const compare = $("compare").value;
    const shown =
      compare && comparison.length ? intersect(points, comparison) : points;
    if (shown.length < 2) {
      set("compareNote", "No matching sessions.");
      $("compare").value = "";
      comparison = [];
      return render();
    }
    const paired = compare && comparison.length ? compare : "";
    if (!windowOf(shown, period))
      period = [...periods].reverse().find((k) => windowOf(shown, k)) || "All";
    const data = windowOf(shown, period) ?? shown;
    $("periods").replaceChildren(
      ...periods.map((k) => {
        const rows = windowOf(shown, k),
          btn = el("button", k);
        btn.setAttribute("aria-pressed", k === period);
        btn.disabled = !rows;
        btn.append(
          el(
            "span",
            rows ? pct(change(rows)) : "—",
            rows ? (change(rows) < 0 ? "down" : "up") : "",
          ),
        );
        btn.onclick = () => {
          period = k;
          render();
        };
        return btn;
      }),
    );
    lineChart(data, paired, [$("name").value,period,paired,data[0].d].join("/"));
    riskView(
      $("risk"),
      data,
      [
        $("symbol").textContent,
        src,
        currency,
        useTotal ? "adjusted" : "price",
        paired ? "common dates with " + paired : "",
      ]
        .filter(Boolean)
        .join(" · "),
    );
    set(
      "basis",
      useTotal
        ? "Adjusted change · " +
            currency +
            ". " +
            (src.startsWith("Alpaca")
              ? "Includes splits, dividends and spin-offs."
              : "Uses supplied adjusted closes or ex-date reinvestment at the close.") +
            " Historical adjusted values are not executable prices."
        : "Price change · " + currency + " excluding cash distributions.",
    );
    if (total.length) {
      const span = (series) =>
        series.filter((x) => x.d >= data[0].d && x.d <= data.at(-1).d);
      set(
        "gap",
        "Price " +
          pct(change(span(raw))) +
          " · Adjusted " +
          pct(change(span(total))),
      );
    }
    set("start", data[0].d);
    set("end", data.at(-1).d);
    set(
      "delta",
      period +
        "   " +
        pct(change(data)) +
        " · " +
        usd(data.at(-1).p - data[0].p),
    );
    if (paired)
      set(
        "compareNote",
        paired +
          " " +
          pct(100 * (data.at(-1).b / data[0].b - 1)) +
          " · " +
          data.length +
          " common dates. Both lines start at 0%.",
      );
    const model = () => {
      try {
        const r = simulate(data, Number($("pay").value));
        $("model").replaceChildren(
          ...[
            [
              String(r.cost / Number($("pay").value)) + " deposits",
              usd(r.cost),
            ],
            ["Ending value", usd(r.value)],
            ["Gain / loss", usd(r.gain)],
            ["All upfront", usd(r.lump)],
            ...(paired
              ? [
                  [
                    paired + " · same deposits",
                    usd(
                      simulate(
                        data.map((x) => ({ d: x.d, p: x.b })),
                        Number($("pay").value),
                      ).value,
                    ),
                  ],
                ]
              : []),
            ["Max drawdown", pct(r.drawdown)],
          ].map(([name, value]) => {
            const row = el("div", name);
            row.append(el("b", value));
            return row;
          }),
        );
        if (r.missing)
          $("model").append(
            el("small", r.missing + " months without data skipped."),
          );
      } catch (e) {
        set("model", e.message);
      }
    };
    $("pay").oninput = model;
    model();
    $("body").hidden = false;
    $("lab").hidden = false;
  }
  $("compare").onchange = async () => {
    const id = $("compare").value,
      signal = control.signal;
    comparison = [];
    set("compareNote", id ? "Loading comparison…" : "");
    render();
    if (!id) return;
    try {
      const rows = await history(id, signal, useTotal);
      if (signal.aborted || id !== $("compare").value) return;
      comparison = rows;
      render();
    } catch {
      if (signal.aborted || id !== $("compare").value) return;
      $("compare").value = "";
      set(
        "compareNote",
        "Comparison unavailable. Showing the selected asset alone.",
      );
      render();
    }
  };
  async function load(s, local) {
    control?.abort();
    control = new AbortController();
    const signal = control.signal;
    clearInterval(clock);
    tape?.abort();
    tape = null;
    set("tape", "Use live book");
    set("print", "");
    $("track").hidden = !cryptoPair(s);
    $("ca").hidden = !isCanadian(s);
    $("ca-chart").replaceChildren();
    set("status", "");
    $("key").value = "";
    $("mode").hidden = true;
    set("gap", "");
    raw = [];
    total = [];
    useTotal = false;
    currency = local?.currency || "USD";
    set("unit", currency);
    chosen = s;
    set("best", "");
    if (auth() && equity(s) && !isCanadian(s) && !metal(s) && !local) {
      let busy = false;
      async function poll() {
        const headers = auth();
        if (signal.aborted || document.hidden || busy) return;
        if (!headers) {
          set("best", "IEX disconnected");
          return;
        }
        busy = true;
        try {
          const data = await request(
            base + "v2/stocks/" + s + "/quotes/latest?feed=iex",
            signal,
            headers,
          );
          if (signal.aborted) return;
          const q = data.quote,
            t = Date.parse(q?.t);
          if (
            data.symbol !== s ||
            !Number.isFinite(t) ||
            t > Date.now() + 5000 ||
            !Number.isFinite(q.bp) ||
            !Number.isFinite(q.ap) ||
            q.bp <= 0 ||
            q.ap < q.bp
          )
            throw Error();
          set(
            "best",
            (Date.now() - t > 30000 ? "Stale · " : "") +
              "IEX bid " +
              usd(q.bp) +
              " / ask " +
              usd(q.ap) +
              " · " +
              new Date(t).toISOString().slice(0, 19).replace("T", " ") +
              " UTC · 10s checks",
          );
        } catch {
          if (!signal.aborted)
            set("best", "IEX quote unavailable. History is separate.");
        } finally {
          busy = false;
        }
      }
      const timer = setInterval(poll, 10000);
      signal.addEventListener("abort", () => clearInterval(timer), {
        once: true,
      });
      void poll();
    }
    holdings.start(s, signal);
    points = [];
    comparison = [];
    newsBusy = false;
    loading = true;
    $("name").value = s === "CSV" ? "" : s;
    set(
      "symbol",
      s +
        " · " +
        (label[s] ||
          directoryEntries().find((x) => x.s === s)?.label ||
          (isCanadian(s)
            ? "Canadian listing"
            : local
              ? "Imported prices"
              : "US equity")),
    );
    $("body").hidden = $("lab").hidden = $("add").hidden = true;
    set("price", "");
    set("source", "");
    set("msg", "Loading prices…");
    set("compareNote", "");
    set("news", "Checking headlines…");
    helper();
    set(
      "help",
      $("help").textContent + " Use .TO for Toronto or .V for Venture.",
    );
    choices();
    if (isCanadian(s)) {
      chart($("ca-chart"), s);
      set("source", "TradingView · delayed exchange data · chart only");
      set(
        "msg",
        "For a return calculation import daily history below." +
          (privateDesk ? " Personal daily data is also available above." : ""),
      );
    }
    void news(s, signal);
    clock = setInterval(() => {
      if (!document.hidden && !loading) {
        void news(s, signal);
        if (metal(s)) void spot(s, signal);
      }
    }, 60000);
    try {
      if (isCanadian(s) && !local) return;
      if (metal(s)) {
        await spot(s, signal);
        return;
      }
      if (!local && !cryptoPair(s) && !auth()) {
        $("ca").hidden = false;
        chart($("ca-chart"), s);
        set(
          "source",
          "TradingView · delayed display only · verify the exchange in the chart",
        );
        set(
          "msg",
          "The symbol picker inside this chart is independent of the paper desk. Import closing prices below to calculate returns.",
        );
        return;
      }
      const rows = local?.price || (await history(s, signal));
      let adjusted = local?.total;
      if (!local && !cryptoPair(s)) {
        try {
          adjusted = await history(s, signal, true);
        } catch {}
      }
      if (signal.aborted) return;
      if (s === "CSV") period = "All";
      raw = rows;
      points = raw;
      total =
        adjusted?.length === raw.length &&
        adjusted.every((x, i) => x.d === raw[i].d)
          ? adjusted
          : [];
      $("mode").hidden = !total.length;
      $("raw").setAttribute("aria-pressed", "true");
      $("adjust").setAttribute("aria-pressed", "false");
      src = local
        ? local.source || "Local CSV"
        : cryptoPair(s)
          ? "Alpaca crypto"
          : "Alpaca IEX";

      set("price", usd(points.at(-1).p));
      set("msg", "");
      set(
        "source",
        src +
          " · " +
          currency +
          (src === "Alpaca IEX"
            ? " · split adjusted" +
              (!total.length ? " · dividend history unavailable" : "")
            : "") +
          " · daily bar " +
          points.at(-1).d,
      );
      $("add").hidden = !auth() || !!local || cryptoPair(s);
      const options = local
        ? []
        : [
            ...pairs,
            ...(auth() ? ["SPY", "QQQ", "VTI", "GLD", "SLV"] : []),
          ].filter((x) => x !== s);
      $("compare").replaceChildren(
        ...["", ...options].map((x) => {
          const o = el("option", x || "Off");
          o.value = x;
          return o;
        }),
      );
      render();
    } catch (e) {
      if (!signal.aborted) {
        set(
          "msg",
          e.message === "Failed to fetch"
            ? "Could not reach the provider. Retry or import a CSV."
            : e.message,
        );
        set("model", "");
      }
    } finally {
      if (!signal.aborted) loading = false;
    }
  }
  async function spot(s, signal) {
    try {
      const x = await request("https://api.gold-api.com/price/" + s, signal);
      if (signal.aborted) return;
      if (
        x.symbol !== s ||
        x.currency !== "USD" ||
        !Number.isFinite(x.price) ||
        x.price <= 0 ||
        !Number.isFinite(Date.parse(x.updatedAt)) ||
        Date.parse(x.updatedAt) > Date.now() + 60000
      )
        throw Error();
      holdings.update(s, x);
      set("price", usd(x.price) + " / oz");
      set(
        "source",
        "Gold API · " +
          new Date(x.updatedAt).toISOString().slice(0, 19).replace("T", " ") +
          " UTC · checks every minute",
      );
      set(
        "msg",
        "Indicative spot snapshot. " +
          (s === "XAU" ? "GLD" : "SLV") +
          " is a separate fund with its own price history.",
      );
    } catch {
      if (!signal.aborted) {
        holdings.update(s, null);
        set("price", "—");
        set("source", "");
        set("msg", "Spot feed unavailable. Try refreshing.");
      }
    }
  }
  const submit = () => {
    let s = symbol($("name").value);
    const choices = directoryEntries();
    const match = choices.some((t) => t.s === s)
      ? []
      : choices.filter((x) => x.label.toUpperCase() === s);
    if (match.length === 1) s = match[0].s;
    if (s.startsWith("TSX:")) s = s.slice(4) + ".TO";
    if (s.startsWith("TSXV:")) s = s.slice(5) + ".V";
    if (s === "CSV" || (!equity(s) && !cryptoPair(s) && !isCanadian(s))) {
      set("help", "Select a company from the list or enter a valid ticker.");
      return;
    }
    void load(s);
  };
  $("search").onsubmit = (e) => {
    e.preventDefault();
    submit();
  };
  $("refresh").onclick = () => {
    if (chosen !== "CSV") void load(chosen);
    else set("help", "Import a new CSV to refresh local prices.");
  };
  $("csv").onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const signal = control.signal;
    e.target.value = "";
    try {
      if (file.size > 500000) throw Error("Limit 500 KB.");
      const data = {
        ...importSeries(await file.text()),
        currency: $("currency").value,
      };
      if (!signal.aborted) void load("CSV", data);
    } catch (err) {
      if (!signal.aborted) set("help", err.message);
    }
  };
  $("quick").replaceChildren(
    ...[...pairs, ...metals, "RY.TO", "SHOP.TO", "XEQT.TO", "SPY", "AAPL"].map(
      (s) => {
        const b = el("button", metal(s) ? label[s] : s);
        b.onclick = () => load(s);
        return b;
      },
    ),
  );
  $("add").onclick = () => {
    if (add(chosen)) dialog.close();
    else
      set("msg", "The desk can monitor 30 symbols. Choose an existing symbol.");
  };
  $("close").onclick = () => dialog.close();
  dialog.onclose = () => {
    holdings.clear();
    resetHistory();
    tape?.abort();
    $("ca-chart").replaceChildren();
    $("key").value = "";
    control?.abort();
    clearInterval(clock);
    $("news").replaceChildren();
    points = [];
    comparison = [];
  };
  $("open").onclick = () => {
    dialog.showModal();
    dialog.scrollTop = 0;
    void load(auth() ? current() : "BTC/USD");
    void directoryLoad(control.signal);
  };
}
