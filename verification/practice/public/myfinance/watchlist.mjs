// A watchlist never requests a book. Alerts consume only the open market's feed.
import { names, isStock, fresh } from "./ledger.mjs";
import { marketName } from "./candles.mjs";
import { coin, assetLinks } from "./studio.mjs?v=40";
import { DAY, retention, targetPrice, observe, crossed, encodeWatch, decodeWatch } from "./watch-rules.mjs";

const icon = d => `<svg viewBox="0 0 24 24" aria-hidden="true" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d="${d}"/></svg>`;
const star = icon("m12 2.8 3 6 6.6 1-4.8 4.6 1.1 6.6-5.9-3.1L6.1 21l1.1-6.6-4.8-4.6 6.6-1z");
const bell = icon("M18 9a6 6 0 0 0-12 0c0 5-2 6-2 8h16c0-2-2-3-2-8M10 20a2.5 2.5 0 0 0 4 0");
const close = icon("M6 6l12 12M6 18 18 6");
const $ = id => document.getElementById(id);
const dollars = new Intl.NumberFormat("en-US", {style: "currency", currency: "USD", maximumFractionDigits: 7});
const price = value => dollars.format(value / 1e6);
const date = ms => new Date(ms).toLocaleString(undefined, {month: "short", day: "numeric", hour: "numeric", minute: "2-digit"});
const empty = () => ({pins: new Set(), watching: false, alerts: [], until: 0, message: ""});

export function watchlist(state, symbol, period, refresh, initial, { signed, scope }) {
  const owner = signed ? (typeof scope === "string" && /^[a-f0-9]{64}$/.test(scope) ? scope : "") : "guest";
  const key = owner && "myfinance.watch.v1." + owner;
  if (state.owner !== owner) Object.assign(state, empty(), {owner});
  let last = null, reset = false, destroyed = false, storageWarning = "", lastRaw, noticeTimer;
  const strip = $("instruments");
  strip.dataset.key = initial.join("-");
  strip.insertAdjacentHTML("afterend", `<p id="watchNote" hidden></p>
    <div id="watchNotice" hidden>${bell}<span role="status"></span><button aria-label="Dismiss market notice">${close}</button></div>`);
  const note = $("watchNote"), notice = $("watchNotice");
  const controls = $("watchControls"), pin = $("pinAsset");
  const remember = id => key ? `<label class="remember"><input type="checkbox" id="${id}">
    <span>Remember list &amp; alerts on this browser<small></small></span></label>`
    : '<p class="watchHelp">This tab only. Reloading or switching accounts clears your list and alerts.</p>';
  pin.innerHTML = star;
  pin.hidden = controls.hidden = false;
  controls.innerHTML = `<button id="watchFilter" aria-label="Watchlist" title="Watchlist" aria-controls="instruments">${star}Watchlist <span></span></button>
    <button id="editWatch" aria-haspopup="dialog" aria-label="Edit watchlist" title="Edit watchlist">${icon("M4 6h11M4 12h7M4 18h7M18 12v8m-4-4h8")}</button>
    <button id="editAlerts" aria-haspopup="dialog" title="Price alerts">${bell}<span>Alerts</span><b></b></button>
    <dialog id="watchDialog" aria-labelledby="watchTitle">
      <form method="dialog">
        <h2 id="watchTitle">Watchlist</h2>
        ${[false, true].map(stock => `<fieldset><legend>${stock ? "Equity perpetuals" : "Crypto"}</legend>
        ${Object.keys(names).filter(s => isStock(s) === stock).map(s =>
          `<label>${coin(s)}<b>${s}</b><input type="checkbox" name="asset" value="${s}"></label>`).join("")}</fieldset>`).join("")}
        ${remember("rememberWatch")}
        <p class="watchHelp" id="resetCopy" role="status" hidden>Apply to clear this list and all price alerts from this browser.</p>
        <footer><button type="button" id="resetWatch">Clear all</button><button type="button" id="cancelWatch">Cancel</button><button class="primary" type="submit">Apply</button></footer>
      </form>
    </dialog>
    <dialog id="alertDialog" aria-labelledby="alertTitle">
      <div class="watchLine"><h2 id="alertTitle">Price alerts</h2><button id="closeAlerts" aria-label="Close alerts">${close}</button></div>
      <div class="watchLine alertMarket">${coin(symbol)}<b>${symbol}</b><strong id="alertMark"></strong></div>
      <p id="alertVenue"></p>
      <form id="alertForm">
        <div class="alertPair">
          <label>Notify me when<select id="alertDirection"><option value="above">Crosses above</option><option value="below">Crosses below</option></select></label>
          <label>Target · USD<input id="alertPrice" required maxlength="15" inputmode="decimal" autocomplete="off" placeholder="0.00" aria-describedby="alertError"></label>
        </div>
        <div class="alertSteps">${[-5,-1,1,5].map(p => `<button type="button" data-step="${p}">${p > 0 ? "+" : ""}${p}%</button>`).join("")}</div>
        <div class="alertPair"><label>Expires after<select id="alertExpiry"><option value="1">1 hour</option><option value="24" selected>24 hours</option><option value="168">7 days</option></select></label>
          <button id="setAlert" class="primary" type="submit">Set alert</button></div>
        <p id="alertError" role="status"></p>
        ${remember("rememberAlert")}
      </form>
      <p class="watchHelp">One-time, in-app alerts only while this market is visible. Price gaps can miss a crossing. No orders or push notifications.</p>
      <div id="alertList"></div>
    </dialog>`;
  const filter = $("watchFilter"), dialog = $("watchDialog"), alerts = $("alertDialog");
  const all = Object.keys(names).filter(s => isStock(s) === isStock(symbol));
  const rule = () => state.alerts.find(a => a.symbol === symbol);
  const active = () => !document.hidden && navigator.onLine && fresh(last) ? last : null;
  const target = $("alertPrice"), direction = $("alertDirection"), error = $("alertError");

  function announce(crossing = false) {
    const text = [state.message, storageWarning].filter(Boolean).join(" ");
    const label = notice.querySelector("span");
    if (label.textContent !== text) {
      clearTimeout(noticeTimer);
      notice.classList.remove("raised");
      notice.hidden = !text;
      label.textContent = text;
    }
    // Keep an offscreen crossing visible without changing scroll or focus.
    // After the floating notice subsides the event stays in the market strip.
    if (crossing && notice.getBoundingClientRect().top < 60) {
      notice.classList.add("raised");
      noticeTimer = setTimeout(() => notice.classList.remove("raised"), 10000);
    }
  }
  notice.querySelector("button").onclick = () => {
    state.message = storageWarning = "";
    announce();
  };

  function save(remembered = !!state.until) {
    if (!key) return;
    const wasSaved = !!state.until;
    if (!remembered && !wasSaved) return;
    try {
      if (remembered) {
        if (!wasSaved) state.until = Date.now() + retention;
        const raw = encodeWatch(state);
        localStorage.setItem(key, raw);
        lastRaw = raw;
      } else {
        localStorage.removeItem(key);
        lastRaw = null;
        state.until = 0;
      }
      storageWarning = "";
    } catch {
      if (!wasSaved) state.until = 0;
      storageWarning = wasSaved
        ? "Browser storage unavailable. Your previous copy may remain. Check your browser settings."
        : "Couldn’t save to this browser. Changes are in this tab only.";
    }
    announce();
  }

  function load() {
    if (!key) return;
    try {
      const raw = localStorage.getItem(key);
      if (raw === lastRaw) return;
      lastRaw = raw;
      const data = decodeWatch(raw, Date.now());
      if (data) {
        Object.assign(state, data);
        if (encodeWatch(state) !== raw) save();
      } else {
        if (state.until) Object.assign(state, empty());
        if (raw !== null) localStorage.removeItem(key);
      }
    } catch {
      storageWarning = "Browser storage unavailable. Changes stay in this tab.";
    }
  }
  function preference(input) {
    if (!input) return;
    input.checked = !!state.until;
    input.nextElementSibling.querySelector("small").textContent =
      (state.until ? "Saved until " + date(state.until) : "30 days") +
      (signed ? " · This account only" : " · Other guests can see this");
  }
  function render() {
    const saved = state.pins;
    state.watching = state.watching && saved.size > 0;
    const pinned = saved.has(symbol);
    pin.setAttribute("aria-pressed", String(pinned));
    pin.title = (pinned ? "Remove " : "Add ") + symbol + (pinned ? " from " : " to ") + "watchlist";
    pin.setAttribute("aria-label", symbol + " on watchlist");
    filter.setAttribute("aria-pressed", String(state.watching));
    filter.querySelector("span").textContent = saved.size || "";
    const symbols = state.watching ? [...saved] : all;
    const contracts = state.watching ? symbols.filter(isStock) : [];
    note.hidden = !contracts.length;
    note.textContent = contracts.length ? "Equity perpetuals in watchlist · " + contracts.join(", ") : "";
    const nextKey = symbols.join("-");
    if (strip.dataset.key === nextKey) return;
    strip.dataset.key = nextKey;
    strip.style.setProperty("--columns", Math.min(5, symbols.length));
    strip.innerHTML = assetLinks(symbols, symbol, period);
    refresh();
  }
  pin.onclick = () => {
    if (!state.pins.delete(symbol)) state.pins.add(symbol);
    render();
    save();
  };
  const openList = () => {
    for (const input of dialog.querySelectorAll("[name=asset]")) input.checked = state.pins.has(input.value);
    preference($("rememberWatch"));
    reset = false;
    $("resetCopy").hidden = true;
    dialog.showModal();
  };
  filter.onclick = () => {
    if (!state.pins.size) return openList();
    state.watching = !state.watching;
    render();
    save();
  };
  $("editWatch").onclick = openList;
  $("cancelWatch").onclick = () => dialog.close();
  $("resetWatch").onclick = () => {
    reset = true;
    for (const input of dialog.querySelectorAll("input")) input.checked = false;
    $("resetCopy").hidden = false;
  };
  dialog.querySelector("form").onsubmit = e => {
    e.preventDefault();
    if (reset) {
      state.alerts = [];
      state.message = "";
      announce();
    }
    state.pins = new Set(new FormData(e.currentTarget).getAll("asset").filter(s => Object.hasOwn(names, s)));
    state.watching = !!state.pins.size;
    save($("rememberWatch")?.checked || false);
    dialog.close();
    render();
    renderAlerts();
  };
  for (const link of document.querySelectorAll(".switches a")) {
    link.addEventListener("click", event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      state.watching = false;
      save();
      if (link.hash === location.hash) render();
    });
  }

  function displayPrice() {
    if (!alerts.open) return;
    const point = active();
    $("alertMark").textContent = point ? price(point.mid) : "—";
    $("alertVenue").textContent = point ? marketName(point.source) + " · USD midpoint" :
      navigator.onLine ? "Paused · Waiting for a fresh quote" : "Paused · Offline";
    for (const button of alerts.querySelectorAll("[data-step], #setAlert")) button.disabled = !point;
    for (const label of alerts.querySelectorAll("[data-tracking]")) {
      label.textContent = !point ? "Paused" : point.source === label.dataset.tracking ? "Watching" : "Venue changed · Paused";
    }
  }
  function renderAlerts() {
    const current = rule(), count = state.alerts.length;
    $("editAlerts").setAttribute("aria-label", "Price alerts" + (count ? " · " + count + " set" : ""));
    $("editAlerts").querySelector("b").textContent = count || "";
    $("setAlert").textContent = current ? "Replace alert" : "Set alert";
    $("alertList").innerHTML = state.alerts.map(a => `<div class="watchLine">
      <div><a href="#markets/${a.symbol}/${period}">${a.symbol} ${a.direction} ${price(a.target)}</a>
        <small>${a.source} · <span ${a.symbol === symbol ? 'data-tracking="' + a.source + '"' : ""}>Paused</span> · Until ${date(a.until)}</small>
      </div><button data-remove-alert="${a.symbol}" aria-label="Remove ${a.symbol} alert">${close}</button></div>`).join("");
    displayPrice();
  }
  $("editAlerts").onclick = () => {
    const current = rule();
    target.value = current ? (current.target / 1e6).toFixed(current.target % 10000 ? 6 : 2) : "";
    direction.value = current?.direction || "above";
    $("alertExpiry").value = "24";
    error.textContent = "";
    preference($("rememberAlert"));
    alerts.showModal();
    renderAlerts();
    target.focus();
  };
  $("closeAlerts").onclick = () => alerts.close();
  $("alertList").onclick = event => {
    if (event.target.closest("a")) return alerts.close();
    const remove = event.target.closest("[data-remove-alert]");
    if (!remove) return;
    state.alerts = state.alerts.filter(a => a.symbol !== remove.dataset.removeAlert);
    state.message = "";
    save();
    announce();
    renderAlerts();
    error.textContent = remove.dataset.removeAlert + " alert removed.";
    $("closeAlerts").focus();
  };
  for (const button of alerts.querySelectorAll("[data-step]")) {
    button.onclick = () => {
      const point = active();
      if (!point) return;
      const step = Number(button.dataset.step);
      direction.value = step > 0 ? "above" : "below";
      const places = point.mid >= 100e6 ? 2 : 6;
      const amount = Math.round(point.mid * (100 + step) / (10 ** (8 - places)));
      target.value = (amount / (10 ** places)).toFixed(places);
      error.textContent = "";
    };
  }
  $("alertForm").onsubmit = event => {
    event.preventDefault();
    const point = active(), level = targetPrice(target.value);
    if (!point) return displayPrice();
    if (!level || (direction.value === "above" ? level <= point.mid : level >= point.mid)) {
      error.textContent = !level ? "Enter a positive USD price up to 10,000,000 with at most six decimal places."
        : "Enter a target " + direction.value + " the current midpoint of " + price(point.mid) + ".";
      target.focus();
      return;
    }
    const remember = $("rememberAlert")?.checked || false;
    const expires = Date.now() + Number($("alertExpiry").value) * 3600000;
    const until = remember && state.until ? Math.min(state.until, expires) : expires;
    const next = {symbol, source: point.source, direction: direction.value, target: level, until};
    state.alerts = [next, ...state.alerts.filter(a => a.symbol !== symbol)];
    state.message = symbol + " alert set · " + next.direction + " " + price(level) + " until " + date(until) + ".";
    save(remember);
    alerts.close();
    renderAlerts();
    announce();
  };

  function quote(q) {
    if (destroyed) return;
    const now = Date.now();
    if (state.until && state.until <= now) {
      save(false);
      dialog.close();
      alerts.close();
      Object.assign(state, empty(), {message: "Saved watchlist and alerts expired."});
      render();
      renderAlerts();
      announce();
    }
    const point = !document.hidden && navigator.onLine ? observe(q, symbol, now) : null;
    const current = rule();
    const hit = crossed(current, last, point, now);
    const expired = state.alerts.filter(a => a.until <= now);
    if (hit || expired.length) {
      state.alerts = state.alerts.filter(a => a.until > now && !(hit && a === current));
      state.message = hit
        ? symbol + " crossed " + current.direction + " " + price(current.target) +
          " · " + marketName(point.source) + " midpoint " + price(point.mid) + " · " + date(point.at)
        : expired.map(a => a.symbol).join(", ") + " · Price alert expired.";
      if (alerts.open) error.textContent = state.message;
      save();
      announce(hit);
      renderAlerts();
    }
    if (!last || !point || point.source !== last.source || point.at > last.at) last = point;
    displayPrice();
  }
  function offline() { quote(null); }
  function sync(event) {
    if (!key || (event.key !== null && event.key !== key)) return;
    last = null;
    load();
    dialog.close();
    alerts.close();
    state.message = "Watchlist and alerts updated in another tab.";
    announce();
    render();
    renderAlerts();
  }
  load();
  quote(null);
  render();
  renderAlerts();
  announce();
  window.addEventListener("storage", sync);
  window.addEventListener("offline", offline);
  return {quote, destroy() {
    destroyed = true;
    clearTimeout(noticeTimer);
    window.removeEventListener("storage", sync);
    window.removeEventListener("offline", offline);
  }};
}
