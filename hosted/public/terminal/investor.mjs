import { holdingsView } from "./holdings.mjs";
import {
  periods,
  equity,
  cryptoPair,
  metal,
  cleanBars,
  csv,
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
      currency: "USD",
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
function lineChart(data, compare) {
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
}
export function install({ auth, current, add, privateDesk }) {
  const dialog = document.createElement("dialog");
  dialog.id = "iv-panel";
  dialog.setAttribute("aria-labelledby", "iv-title");
  dialog.innerHTML = `<div class="iv-head"><div><small>MyFinance &nbsp; / &nbsp; Markets</small><h2 id="iv-title">Investor view</h2></div><button id="iv-close">Back to desk ×</button></div>
 <form id="iv-search"><input autocomplete="off" id="iv-name" aria-label="Ticker or company" placeholder="Ticker or company" list="iv-list" required/><datalist id="iv-list"></datalist><button class="iv-go">Look up</button><button type="button" id="iv-refresh" aria-label="Refresh market data">↻</button></form>
 <div id="iv-quick"></div><div id="iv-help"></div>
 <div class="iv-columns"><div><div class="iv-head"><h3 id="iv-symbol"></h3><button id="iv-add" hidden>Open on paper desk →</button></div>
 <div id="iv-price"></div><div id="iv-source"></div><p role="status" id="iv-msg"></p>
 <div id="iv-body" hidden><div id="iv-periods"></div><div id="iv-read"></div>
 <svg id="iv-plot" tabindex="0" role="img" aria-label="Price return. Use left and right arrows to inspect daily values." viewBox="0 0 760 228" preserveAspectRatio="none"></svg>
 <div class="iv-head"><small id="iv-start"></small><small id="iv-end"></small></div>
 <div class="iv-head"><span id="iv-delta"></span><label>Compare <select id="iv-compare" aria-label="Compare with"></select></label></div>
 <small id="iv-compareNote"></small><p>Price change in USD, excluding distributions. Daily bars can include an unfinished session. Missing periods show a dash.</p>
 </div>
 <details><summary>Use your own history</summary><p>Import USD closing prices with the header date,close and rows like 2025-01-02,100.50. Up to 10,000 days. This file stays in memory.</p><input type="file" accept=".csv" id="iv-csv" aria-label="Import daily prices"/></details></div>
 <div><section id="iv-lab"><h3>Monthly investing</h3><label>Contribution · USD<input id="iv-pay" type="number" min="1" max="1000000" step="1" value="250"/></label><div id="iv-model"></div>
 <details><summary>How the comparison works</summary><p>Buy fractional units at the first observed close in each month, starting with the selected period. Compare with investing all deposits on day one. Assumes that cash was available upfront. Drawdown measures the largest drop from a prior high in the asset price. No interest, fees, taxes or distributions. A historical exercise, not a forecast.</p></details></section>
 <section><h3>Market news</h3><div id="iv-news"></div></section></div></div>`;
  document.body.append(dialog);
  const holdings = holdingsView(load);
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
    const entries = directory.length
      ? directory
      : quick.map((s) => ({ s, label: label[s] || s }));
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
              : "US equities and ticker news require the private workspace."),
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
  async function history(s, signal) {
    const raw = await request(
      base + pathOf(s),
      signal,
      cryptoPair(s) ? null : auth(),
    );
    if (raw.next_page_token)
      throw Error("History incomplete. Import a complete CSV.");
    return cleanBars(cryptoPair(s) ? raw.bars?.[s] : raw.bars);
  }
  async function news(s, signal) {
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
    lineChart(data, paired);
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
      const rows = await history(id, signal);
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
    chosen = s;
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
          directory.find((x) => x.s === s)?.label ||
          (local ? "Imported prices" : "US equity")),
    );
    $("body").hidden = $("lab").hidden = $("add").hidden = true;
    set("price", "");
    set("source", "");
    set("msg", "Loading prices…");
    set("compareNote", "");
    set("news", "Checking headlines…");
    helper();
    choices();
    void news(s, signal);
    clock = setInterval(() => {
      if (!document.hidden && !loading) {
        void news(s, signal);
        if (metal(s)) void spot(s, signal);
      }
    }, 60000);
    try {
      if (metal(s)) {
        await spot(s, signal);
        return;
      }
      if (!local && !cryptoPair(s) && !auth())
        throw Error(
          "Equity history requires a connected private desk. Import a CSV or choose Bitcoin.",
        );
      const rows = local || (await history(s, signal));
      if (signal.aborted) return;
      points = rows;
      set("price", usd(points.at(-1).p));
      set("msg", "");
      set(
        "source",
        (local
          ? "Local CSV"
          : cryptoPair(s)
            ? "Alpaca crypto · USD"
            : "Alpaca IEX · split adjusted") +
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
    const match = directory.filter((x) => x.label.toUpperCase() === s);
    if (match.length === 1) s = match[0].s;
    if (s === "CSV" || (!equity(s) && !cryptoPair(s))) {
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
      const data = csv(await file.text());
      if (!signal.aborted) void load("CSV", data);
    } catch (err) {
      if (!signal.aborted) set("help", err.message);
    }
  };
  $("quick").replaceChildren(
    ...[
      ...pairs,
      ...metals,
      ...(privateDesk ? ["GLD", "SLV", "SPY", "QQQ"] : []),
    ].map((s) => {
      const b = el("button", metal(s) ? label[s] : s);
      b.onclick = () => load(s);
      return b;
    }),
  );
  $("add").onclick = () => {
    if (add(chosen)) dialog.close();
    else
      set("msg", "The desk can monitor 30 symbols. Choose an existing symbol.");
  };
  $("close").onclick = () => dialog.close();
  dialog.onclose = () => {
    holdings.clear();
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
