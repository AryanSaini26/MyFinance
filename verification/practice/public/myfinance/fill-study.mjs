import { blank, fee, fresh, gross, venues } from "./ledger.mjs";
import { match, submit } from "./orders.mjs";

// Entirely fictional. One order, checked once on each independent copy.
// The venue token exists solely to exercise the same submit/match engine.
const sent = 1_800_000_000_000;
const book = {symbol:"BTC", source:venues[1]};
const units = 50_000, limit = 60_018e6;
const ticket = submit(blank(), {
  ...book, id:"00000000-0000-4000-8000-000000000053", kind:"limit",
  side:"buy", units, limit, stop:0, reference:60_000e6,
  reviewed:[sent - 1, 59_988e6, 60_000e6],
}, {...book, at:sent - 1, bid:59_988e6, ask:60_000e6, buySize:80_000, sellSize:80_000}, sent);

// Elapsed ms, midpoint in dollars, visible micro-BTC at the best ask.
const tape = [
  [0,    59_994, 80_000],
  [100,  60_002, 50_000],
  [300,  60_010, 30_000],
  [750,  60_017, 60_000],
  [1500, 59_996, 70_000],
];
const spreads = [2, 12, 16, 40], depths = [100, 75, 50, 25, 0];
const feeds = {fresh:"Fresh", stale:"Stale", missing:"Missing"};

export function replayStudy({spread=12, depth=100, feed="fresh"}={}) {
  if (!spreads.includes(spread) || !depths.includes(depth) || !Object.hasOwn(feeds, feed))
    throw RangeError("Choose an available spread, size and quote.");
  return tape.map(([delay, mid, shown]) => {
    const now = sent + delay;
    // Effective size after competing orders, including a fully consumed level.
    const q = feed === "missing" ? null : {
      ...book, at:now - (feed === "stale" ? 15_000 : 0),
      ask:(mid + spread / 2) * 1e6, bid:(mid - spread / 2) * 1e6,
      buySize:shown * depth / 100, sellSize:shown,
    };
    const filled = match(ticket, q, now).fills[0]?.units ?? 0;
    const valid = fresh(q, now);
    const reason = !q ? "missing" : !valid ? "stale" : q.ask > limit ? "price"
      : filled ? "full" : !q.buySize ? "empty" : "size";
    // Only relax the whole-order requirement. Never infer another price level.
    const possible = reason === "size" ? Math.min(q.buySize, units) : filled;
    const amount = possible ? gross(possible, q.ask) : 0;
    return {
      delay, reason, filled, possible, unfilled:units - possible,
      ask:valid ? q.ask : null, available:valid ? q.buySize : null,
      amount, fee:fee(amount), total:amount + fee(amount),
    };
  });
}

const price = micro => "$" + (micro / 1e6).toLocaleString("en-US");
const quantity = n => String(n / 1e6);
const cash = new Intl.NumberFormat("en-US", {style:"currency", currency:"USD"});
const money = n => cash.format(n / 100);
const status = {full:"Filled", size:"Low size", price:"Over limit", empty:"No size", stale:"Stale", missing:"Missing"};
const defaultIndex = 2;

function explain(row) {
  switch (row.reason) {
    case "missing": return "No quote arrived. The order waits for a fresh price and size.";
    case "stale": return "This quote is 15 seconds old. It predates the order and exceeds the 12-second freshness limit.";
    case "price": return `The ask is ${price(row.ask - limit)} above the limit. Even a smaller buy would wait.`;
    case "empty": return "Other buyers took all the size at this price. Nothing remains at the best ask.";
    case "size": return `Only ${quantity(row.available)} BTC is available. Paper orders need the full 0.05 BTC at one price.`;
    case "full": return `All 0.05 BTC fits at ${price(row.ask)}, ${row.ask === limit ? "exactly at" : price(limit - row.ask) + " below"} the limit.`;
  }
}

function receipt(row) {
  const percent = row.possible * 100 / units;
  return `<div class="fs-verdict">Paper order · ${row.delay} ms</div>
    <strong>${row.filled ? "Filled" : "Waiting"}</strong>
    <p>${explain(row)}</p>
    <div class="fs-comparison">
      <div>${row.reason === "size" ? "If partial fills were allowed" : "Paper execution"}</div>
      <div class="fs-amount"><b>${quantity(row.possible)} BTC</b><span>${percent}% ${row.reason === "size" ? "possible" : "filled"}</span></div>
      <svg aria-hidden="true" viewBox="0 0 100 6" preserveAspectRatio="none"><rect width="100" height="6"/><rect width="${percent}" height="6"/></svg>
      <dl><dt>Unfilled</dt><dd>${quantity(row.unfilled)} BTC</dd>
      <dt>Fee at 0.05%</dt><dd>${money(row.fee)}</dd>
      <dt>Total with fee</dt><dd>${money(row.total)}</dd></dl>
    </div>`;
}

export function mountFillStudy(root, {open=false}={}) {
  if (!document.getElementById("fillStudyStyles")) {
    const css = document.createElement("link");
    css.id = "fillStudyStyles";
    css.rel = "stylesheet";
    css.href = "/myfinance/fill-study.css?v=53";
    document.head.append(css);
  }
  const buttons = tape.map(([ms], index) => `<button type="button" role="radio" data-arrival="${index}">
    <span>${ms} ms</span><span></span><span></span><span></span></button>`);
  root.innerHTML = `<button type="button" id="fsToggle" aria-expanded="${open}" aria-controls="fsPanel">
    <svg class="mf-icon" aria-hidden="true"><use href="#i-flask-conical"/></svg>
    <span>Replay a sample order<small>Buy 0.05 BTC · ${price(limit)} limit · Fictional USD prices</small></span>
    <svg class="mf-icon" aria-hidden="true" viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg>
  </button>
  <section id="fsPanel" aria-labelledby="fsToggle" ${open ? "" : "hidden"}>
    <div class="fs-controls">
      <label>Bid–ask spread<select id="fsSpread">${spreads.map(n => `<option value="${n}">$${n}</option>`).join("")}</select></label>
      <label>Size left<select id="fsDepth">${depths.map(n => `<option value="${n}">${n}%</option>`).join("")}</select></label>
      <label>Quote<select id="fsFeed">${Object.entries(feeds).map(([k,name]) => `<option value="${k}">${name}</option>`).join("")}</select></label>
      <button type="button" id="fsReset">Reset</button>
    </div>
    <div class="fs-main">
      <div class="fs-tape" role="radiogroup" aria-label="Choose the order’s arrival delay">
        <div class="fs-head" aria-hidden="true"><span>Delay</span><span>Ask</span><span>BTC left</span><span>Order</span></div>
        ${buttons.join("")}
      </div>
      <div id="fsReceipt" role="status" aria-atomic="true"></div>
    </div>
    <p class="fs-note">Choose a delay to test one arrival. Each ask sits half the spread above a fictional midpoint. Size left is the share available after other buyers. This example skips queue position, deeper prices and market impact. No balances change.</p>
  </section>`;
  const get = selector => root.querySelector(selector);
  const toggle = get("#fsToggle"), panel = get("#fsPanel"), output = get("#fsReceipt");
  const spread = get("#fsSpread"), depth = get("#fsDepth"), feed = get("#fsFeed");
  const choices = [...root.querySelectorAll("[data-arrival]")];
  let selected;
  function render(index) {
    selected = index;
    const rows = replayStudy({spread:Number(spread.value), depth:Number(depth.value), feed:feed.value});
    choices.forEach((button, i) => {
      const row = rows[i];
      const ask = row.ask === null ? "—" : price(row.ask);
      const left = row.available === null ? "—" : quantity(row.available);
      button.dataset.check = row.reason;
      button.tabIndex = i === index ? 0 : -1;
      button.setAttribute("aria-checked", i === index);
      button.setAttribute("aria-label", `${row.delay} ms delay, ${row.ask ? `ask ${ask}, ${left} BTC available, ` : ""}${status[row.reason]}`);
      button.children[1].textContent = ask;
      button.children[2].textContent = left;
      button.children[3].textContent = status[row.reason];
    });
    output.dataset.check = rows[index].reason;
    output.innerHTML = receipt(rows[index]);
  }
  function reset() {
    spread.value = "12";
    depth.value = "100";
    feed.value = "fresh";
    render(defaultIndex);
  }
  toggle.onclick = () => {
    panel.hidden = !panel.hidden;
    toggle.setAttribute("aria-expanded", !panel.hidden);
  };
  for (const input of [spread, depth, feed]) input.onchange = () => render(selected);
  choices.forEach((button, i) => {
    button.onclick = () => render(i);
    button.onkeydown = event => {
      const next = {ArrowDown:i + 1, ArrowRight:i + 1, ArrowUp:i - 1, ArrowLeft:i - 1,
        Home:0, End:choices.length - 1}[event.key];
      if (next === undefined) return;
      event.preventDefault();
      const choice = choices[(next + choices.length) % choices.length];
      choice.focus();
      choice.click();
    };
  });
  get("#fsReset").onclick = reset;
  reset();
}
