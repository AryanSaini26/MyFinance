import { chartHistory, closeSummary } from "./candles.mjs";
import { mini } from "./strategies.mjs";
import { names, isStock } from "./ledger.mjs";
const art = {
  BTC: [
    "#f79a24",
    '<text x="16" y="24" text-anchor="middle" fill="white" font-size="23" font-weight="700" transform="rotate(12 16 16)">₿</text>',
  ],
  ETH: [
    "#656cdc",
    '<path fill="#fff" d="M16 3 8 16l8 4 8-4zm0 19-8-4 8 11 8-11Z"/><path fill="#adb2ff" d="M16 3v17l8-4zm0 19v7l8-11Z"/>',
  ],
  SOL: [
    "#282b3e",
    '<path fill="#70efd4" d="M6 11h17l4-4H10zm0 3 4 4h17l-4-4Z"/><path fill="#ae96ff" d="M6 25h17l4-4H10Z"/>',
  ],
  LINK: [
    "#3d66eb",
    '<path d="M16 6 25 11V21L16 26 7 21V11Z" stroke="white" stroke-width="3" fill="none"/>',
  ],
  AVAX: ["#e85359", '<path d="m16 5 4 8-6 11H6zm6 11 5 8h-9z" fill="white"/>'],
  AAPL: ["#1f2937", '<text x="16" y="20.5" text-anchor="middle" fill="#f8fafc" font-size="11.5" font-weight="650" letter-spacing="-0.4">AA</text>'],
  NVDA: ["#15402b", '<text x="16" y="20.5" text-anchor="middle" fill="#6ee7b7" font-size="11.5" font-weight="650" letter-spacing="-0.4">NV</text>'],
  TSLA: ["#4a1d24", '<text x="16" y="20.5" text-anchor="middle" fill="#fda4af" font-size="11.5" font-weight="650" letter-spacing="-0.4">TS</text>'],
  AMZN: ["#3f2e17", '<text x="16" y="20.5" text-anchor="middle" fill="#fcd34d" font-size="11.5" font-weight="650" letter-spacing="-0.4">AM</text>'],
  MSFT: ["#1b304f", '<text x="16" y="20.5" text-anchor="middle" fill="#93c5fd" font-size="11.5" font-weight="650" letter-spacing="-0.4">MS</text>'],
};
export function coin(s) {
  const [color, path] = art[s] || [
    "#283244",
    '<text x="16" y="20.5" text-anchor="middle" fill="white" font-size="11.5" font-weight="650">' +
      s.slice(0, 2) +
      "</text>",
  ];
  return (
    '<svg class="coin" aria-hidden="true" viewBox="0 0 32 32"><circle cx="16" cy="16" r="16" fill="' +
    color +
    '"/>' +
    path +
    "</svg>"
  );
}
export function ribbons() {
  return (
    '<svg class="ribbons" viewBox="0 0 340 88" aria-hidden="true" preserveAspectRatio="none">' +
    Array.from(
      { length: 29 },
      (_, j) =>
        '<path fill="none" stroke-width="1.15" stroke="hsl(' +
        (165 + 3.8 * j) +
        ' 85% 73%)" d="M0 ' +
        (65 + j * 1.5) +
        " C82 " +
        (35 + j * 4) +
        " 90 " +
        (-65 + j * 5.8) +
        " 166 " +
        (32 + j * 1.74) +
        " S260 " +
        (66 - j * 5.8) +
        " 350 " +
        (11 + j * 3.5) +
        '"/>',
    ).join("") +
    "</svg>"
  );
}
export function assetLinks(symbols, symbol, period) {
  return symbols.map(s => `<a href="#markets/${s}/${period}"${s === symbol ? ' aria-current="true"' : ""}>
    ${coin(s)}<div><b>${s}</b><span>${isStock(s) ? "Perp" : names[s]}</span></div>
    <div class="spark" id="mini${s}"></div></a>`).join("");
}
export function drawTape(symbol, series) {
  const box = document.getElementById("mini" + symbol);
  if (!box) return;
  if (!series || series.symbol !== symbol) {
    box.textContent = "—";
    box.removeAttribute("title");
    return;
  }
  const prices = series.points.map((p) => p[1]);
  const { market, span, end, delayed, expires, percent, change } = closeSummary(series);
  const late = delayed || expires <= Date.now();
  const tone = late ? "var(--mf-tertiary)" : change >= 0 ? "var(--green)" : "var(--mf-loss)";
  const close = prices.at(-1).toLocaleString("en-US", {style:"currency",currency:"USD",maximumFractionDigits:prices.at(-1) < 100 ? 4 : 2});
  box.title = `${market} · ${span} to ${new Date(end).toLocaleString()} · Close ${close}`;
  box.innerHTML =
    (late ? "" : `<small>${close}</small>`) + mini(prices, tone) +
    `<em style="color:${tone}">${late ? "Delayed" : percent}</em>`;
  box.querySelector("em").setAttribute("aria-label", box.querySelector("em").textContent + " · " + box.title);
}
export function tape(symbol, period, venueFor) {
  const abort = new AbortController();
  let pending = false;
  async function refresh() {
    if (pending || document.hidden) return;
    pending = true;
    for (const box of document.querySelectorAll(".spark")) {
      const s = box.id.slice(4);
      if (s === symbol) continue;
      await new Promise((resolve) => setTimeout(resolve, 370));
      if (abort.signal.aborted || document.hidden) break;
      try {
        const data = await chartHistory(s, period, abort.signal, Date.now(), venueFor(s));
        if (!abort.signal.aborted) drawTape(s, data);
      } catch {
        if (!abort.signal.aborted) drawTape(s, null);
      }
    }
    pending = false;
  }
  refresh();
  const timer = setInterval(refresh, 60000);
  return () => {
    clearInterval(timer);
    abort.abort();
  };
}
export function visualize(series, mode) {
  const points = series.points,
    a = points.map((x) => x[1]),
    has = points.every((x) => x.length === 6);
  const candles = mode === "candles" && has;
  const lo = candles ? Math.min(...points.map((x) => x[4])) : Math.min(...a),
    hi = candles ? Math.max(...points.map((x) => x[3])) : Math.max(...a);
  const delta = a.at(-1) / a[0] - 1,
    tone = delta >= 0 ? "var(--green)" : "var(--mf-loss)";
  const y = (v) => 14 + (174 * (hi - v)) / (hi - lo || 1),
    w = 680 / points.length,
    x = (i) => w * (i + 0.5);
  const d = a
    .map((v, i) => (i ? "L" : "M") + x(i).toFixed(1) + " " + y(v).toFixed(1))
    .join("");
  const color = ([, p, o]) => (p >= o ? "var(--green)" : "var(--mf-loss)");
  const max = Math.max(...points.map((x) => x[5] || 0), 1);
  const vol = has
    ? points
        .map(
          (r, i) =>
            '<path stroke="' +
            color(r) +
            '" opacity=".38" stroke-width="' +
            w * 0.7 +
            '" d="M' +
            x(i) +
            " 235v-" +
            (35 * r[5]) / max +
            '"/>',
        )
        .join("")
    : "";
  const bars = candles
    ? points
        .map(
          (r, i) =>
            '<path stroke="' +
            color(r) +
            '" d="M' +
            x(i) +
            " " +
            y(r[3]) +
            "V" +
            y(r[4]) +
            '"/><rect fill="' +
            color(r) +
            '" x="' +
            (x(i) - 0.36 * w) +
            '" y="' +
            y(Math.max(r[1], r[2])) +
            '" width="' +
            0.72 * w +
            '" height="' +
            Math.max(1, Math.abs(y(r[1]) - y(r[2]))) +
            '"/>',
        )
        .join("")
    : "";
  const line =
    '<path d="' +
    d +
    ' V198H0Z" fill="url(#wash)"/><path d="' +
    d +
    '" fill="none" stroke="' +
    tone +
    '" stroke-width="2.1" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>';
  const ticks = [0, 0.25, 0.5, 0.75, 1];
  const digits = hi > 10000 ? 0 : 2;
  const fmt = (n) =>
    n.toLocaleString("en-US", {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
  document.getElementById("scale").innerHTML = ticks
    .map(
      (f) =>
        '<span style="top:' +
        (100 * (14 + 174 * f)) / 236 +
        '%">' +
        fmt(hi - f * (hi - lo)) +
        "</span>",
    )
    .join("");
  // Label the last completed close, keeping the live midpoint distinct.
  const scale = document.getElementById("scale");
  const lastY = 100 * y(a.at(-1)) / 236;
  for (const tick of scale.children)
    if (Math.abs(parseFloat(tick.style.top) - lastY) < 11) tick.hidden = true;
  scale.insertAdjacentHTML("beforeend", `<span class="last-close" title="Last completed close" style="top:${lastY}%;background:${tone}">${fmt(a.at(-1))}</span>`);
  document.getElementById("candles").disabled = !has;
  document
    .getElementById("candles")
    .setAttribute("aria-pressed", String(candles));
  document
    .getElementById("lineMode")
    .setAttribute("aria-pressed", String(!candles));
  document.getElementById("plot").innerHTML =
    '<svg viewBox="0 0 680 236" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="wash" x2="0" y2="1"><stop stop-color="' +
    tone +
    '" stop-opacity=".22"/><stop offset="1" stop-color="' +
    tone +
    '" stop-opacity="0"/></linearGradient></defs>' +
    ticks
      .map(
        (f) =>
          '<path d="M0 ' +
          (14 + 174 * f) +
          "H680 M" +
          f * 680 +
          ' 0V236" stroke="var(--chart-grid)" stroke-dasharray="3 4"/>',
      )
      .join("") +
    vol +
    (candles ? bars : line) +
    '<path d="M0 ' +
    y(a.at(-1)) +
    'H680" stroke="' +
    tone +
    '" opacity=".6" stroke-dasharray="4 4"/></svg>';
  return {x,y:i=>y(a[i])};
}
export async function incident() {
  const el = document.getElementById("incident");
  if (!el) return;
  const trading = () => /^#(markets|performance|history|classic)(?:[/?]|$)/.test(location.hash);
  if (!trading()) {
    el.hidden = true;
    return;
  }
  if (document.hidden) return;
  try {
    const res = await fetch("/api/practice-health", {
      cache: "no-store",
      credentials: "omit",
      signal: AbortSignal.timeout(8000),
    });
    const { watch } = await res.json();
    if (!res.ok || !watch) throw Error();
    if (!trading()) return;
    const issue = ["delayed", "degraded"].includes(watch.status);
    el.hidden = !issue;
    el.textContent = issue
      ? "Background checks " +
        watch.status +
        " · Paper orders may be delayed. View service health →"
      : "";
  } catch {
    if (!trading()) return;
    el.hidden = false;
    el.textContent = "Service monitor unavailable · Check status →";
  }
}
