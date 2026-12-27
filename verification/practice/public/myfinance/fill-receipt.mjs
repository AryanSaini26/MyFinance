import { fresh, venues, gross, fee } from "./ledger.mjs";
import { stopQuoteIssue, styles } from "./orders.mjs";
import { marketName } from "./candles.mjs";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const micro = new Intl.NumberFormat("en-US", { maximumFractionDigits: 6 });
const px = new Intl.NumberFormat("en-US", {
  style: "currency", currency: "USD", maximumFractionDigits: 6,
});
const local = new Intl.DateTimeFormat(undefined, {
  month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
const money = cents => usd.format(cents / 100);
const price = n => px.format(n / 1e6);
const units = n => micro.format(n / 1e6);
const positive = n => Number.isSafeInteger(n) && n > 0;
const timestamp = t => positive(t) && t <= 8.64e15;
const utc = t => timestamp(t)
  ? new Date(t).toISOString().replace("T", " ").replace("Z", " UTC")
  : "Not recorded";
const venue = source => venues.includes(source) ? marketName(source) : "Venue not recorded";

function age(row) {
  if (!timestamp(row.at) || !timestamp(row.quotedAt)) return "Unavailable";
  const ms = row.at - row.quotedAt;
  const elapsed = Math.abs(ms).toLocaleString("en-US") + " ms";
  const verdict = fresh({ at: row.quotedAt }, row.at) ? "within" : "outside";
  return ms < 0
    ? "Quote clock ahead by " + elapsed + " · " + verdict + " 3 s tolerance"
    : elapsed + " · " + verdict + " 12 s limit";
}

// The full, chronological ledger matters even when History has an asset or period filter.
function sizeEvidence(row, allRows) {
  if (!positive(row.levelSize)) return "Size not recorded";
  const shown = units(row.levelSize) + " shown";
  const index = allRows.indexOf(row);
  if (index < 0 || !timestamp(row.quotedAt) || !venues.includes(row.source))
    return shown + " · prior usage unknown";
  let used = 0;
  for (let i = 0; i < index; i++) {
    const prior = allRows[i];
    if (prior.symbol === row.symbol && prior.source === row.source &&
        prior.side === row.side && prior.quotedAt === row.quotedAt) used += prior.units;
  }
  const available = row.levelSize - used;
  if (available < row.units) return shown + " · recorded size cannot explain this fill";
  return shown + (used ? " − " + units(used) + " used = " + units(available) + " left before fill" : "");
}

const validBook = v => Array.isArray(v) && v.length===3 && timestamp(v[0]) &&
  positive(v[1]) && positive(v[2]) && v[2] > v[1];
const describe = v => validBook(v)
  ? utc(v[0]) + " · Bid " + price(v[1]) + " · Ask " + price(v[2]) + " · Spread " + price(v[2]-v[1])
  : "Unavailable";

function stopTiming(row) {
  const { trigger, executed, triggeredAt, at } = row;
  if (!row.kind?.includes("stop") || !validBook(trigger) || !validBook(executed) ||
      !timestamp(triggeredAt) || !timestamp(at)) return null;
  const issue = stopQuoteIssue(trigger, triggeredAt, executed, at, true);
  const gap = executed[0] - trigger[0];
  const elapsed = Math.abs(gap).toLocaleString("en-US") + " ms";
  let text;
  if (at < triggeredAt) text = "The fill was processed before the stop was triggered.";
  else if (gap < 0) text = "The fill quote came " + elapsed + " before the trigger quote.";
  else if (gap > 0) text = "The fill quote came " + elapsed + " after the trigger quote.";
  else if (issue) text = (trigger[1] !== executed[1] || trigger[2] !== executed[2]
    ? "Conflicting quotes share the trigger time."
    : "The same quote was reused during a later check.") + " A newer quote was required.";
  else text = "One quote triggered and filled this order.";
  return { issue, text };
}

// Rebuild a paper order from the stored observations even after the closed
// order rolls out of the 100-order history. No live provider or current book.
export function replayFill(row) {
  const {reviewed:r,executed:e,trigger:t,triggeredAt,created,kind="market",side,units,source,feeBps}=row;
  if(!validBook(r)||!validBook(e)||!venues.includes(source)||feeBps!==5||
      !positive(units)||!timestamp(row.at)||!["buy","sell"].includes(side)||
      (kind!=="market"&&(!Object.hasOwn(styles,kind)||!timestamp(created)))||
      (kind.includes("stop")&&(!positive(row.stop)||!validBook(t)||!timestamp(triggeredAt)))||
      (kind.includes("limit")&&!positive(row.limit))) return null;
  const buy=side==="buy", index=buy?2:1, px=e[index];
  const amount=gross(units,px), cost=fee(amount);
  let met=fresh({at:e[0]},row.at)&&fresh({at:r[0]},created??row.at)&&e[0]===row.quotedAt&&
    row.levelSize>=units && amount>0;
  if(kind==="market") met &&= Math.abs(px-r[index])*200<=r[index];
  else met &&= e[0]>=created && row.at>=created && row.at<created+86400000;
  if(kind.includes("limit")) met &&= buy?px<=row.limit:px>=row.limit;
  if(kind.includes("stop")) met &&= t[0]>=created && triggeredAt>=created &&
    !stopQuoteIssue(t,triggeredAt,e,row.at,true) &&
    fresh({at:t[0]},triggeredAt) && (buy?t[index]>=row.stop:t[index]<=row.stop);
  return {kind,side,symbol:row.symbol,units,source,px,amount,fee:cost,
    cashChange:(buy?-amount:amount)-cost,met:met&&px===row.px};
}

function orderEvidence(row, orders) {
  const buy = row.side === "buy";
  const side = buy ? "ask" : "bid";
  const kind = row.kind || "market";
  if (kind === "market") return [
    ["Market order", validBook(row.reviewed)
        ? "Reviewed " + price(row.reviewed[buy?2:1]) + " · Filled at the best " + side + " · 0.5% price limit"
        : "Filled at the best " + side + ". The original review price is unavailable, so the 0.5% price check cannot be replayed."],
  ];
  const order = row.executed ? row : orders.find(o => o.status === "filled" && o.id && o.id === row.id &&
    o.symbol === row.symbol && o.side === row.side && o.units === row.units &&
    o.source === row.source && o.kind === kind);
  const label = Object.hasOwn(styles, kind) ? styles[kind] : "Unknown order type";
  if (!order) return [[label, "Original order unavailable. Price conditions cannot be checked."]];
  const lines = [[label + " order", timestamp(order.created) ? "Placed " + utc(order.created) : "Placement time not recorded"]];
  if (kind === "stop" || kind === "stop-limit")
    lines.push(["Stop", (positive(order.stop) ? price(order.stop) : "Not recorded") +
      (validBook(order.trigger) ? " · Triggered " + utc(order.triggeredAt) : " · Trigger time and trigger quote were not saved.")]);
  if (kind === "limit" || kind === "stop-limit") {
    const met = buy ? row.px <= order.limit : row.px >= order.limit;
    lines.push(["Limit", positive(order.limit)
      ? (buy ? "Maximum " : "Minimum ") + price(order.limit) + (met ? " · met" : " · outside limit")
      : "Not recorded"]);
  }
  return lines;
}

// Rows come from portfolio(), which already rounded micro-unit trades and fees to cents.
export function fillReceipt(row, orders = [], allRows = []) {
  const buy = row.side === "buy", side = buy ? "Ask" : "Bid";
  const change = (buy ? -row.amount : row.amount) - row.fee;
  const exact = BigInt(row.units) * BigInt(row.px) === BigInt(row.amount) * 10000000000n;
  const cash = [
    ["Gross", units(row.units) + " × " + price(row.px) + (exact ? " = " : " ≈ ") + money(row.amount)],
    ["Fee · 0.05%", money(row.fee)],
    [buy ? "Cash paid" : "Cash received", money(row.amount) + (buy ? " + " : " − ") +
      money(row.fee) + " = " + money(Math.abs(change))],
    ["Account cash", money(row.cash - change) + " → " + money(row.cash)],
  ];
  if (!buy) cash.push(["Realized result", money(change) + " − " +
    money(change - row.pnl) + " average cost = " + money(row.pnl)]);
  const quote = [
    ["Reference", venue(row.source)],
    [side + " size", sizeEvidence(row, allRows)],
    [row.source === "Kraken" ? "Depth request" : "Book time", utc(row.quotedAt)],
    ["Execution", utc(row.at)],
    ["Quote age", age(row)],
  ];
  const replay = replayFill(row);
  const order = orderEvidence(row, orders);
  const timing = stopTiming(row);
  if (timing) order.unshift([timing.issue ? "Timing mismatch" : "Stop timing", timing.text]);
  order.push(["Review book · client", describe(row.reviewed)]);
  if (row.kind?.includes("stop")) order.push(["Trigger book",describe(row.trigger)]);
  order.push(["Fill book", describe(row.executed)]);
  order.push(["Recorded fee policy",row.feeBps===5?"5 bps · nearest cent, half up":"Unavailable"],
    ["Price and fee replay",!replay ? "Unavailable" :
      replay.met && replay.amount===row.amount && replay.fee===row.fee
        ? "Conditions met · " + money(replay.cashChange) + " paper cash"
        : "Recorded values disagree"]);
  return { cash, quote, order };
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function section(title, lines) {
  const group = element("section");
  group.append(element("h3", title));
  for (const [label, value] of lines) {
    const line = element("div");
    line.append(element("span", label), element("span", value));
    group.append(line);
  }
  return group;
}

export function mountFills(root, moreButton, rows, orders, allRows) {
  let shown = 0;
  root.replaceChildren();
  function more() {
    const fragment = document.createDocumentFragment();
    for (const row of rows.slice(shown, shown + 25)) {
      const detail = element("details", null, "fill-receipt");
      const summary = element("summary", null, "row");
      const buy = row.side === "buy";
      const cells = [
        [row.side.toUpperCase() + " · " + row.symbol, timestamp(row.at) ? local.format(row.at) : "Time not recorded"],
        [units(row.units) + " × " + price(row.px), venue(row.source)],
        [money(row.amount), money(row.fee) + " fee"],
        [money(row.cash) + " cash", buy ? "Position added" : money(row.pnl) + " realized"],
      ];
      for (const [title, subtitle] of cells) {
        const cell = element("span", title);
        cell.append(element("small", subtitle));
        summary.append(cell);
      }
      summary.append(element("span", stopTiming(row)?.issue ? "Timing mismatch" : "Why this fill?", "fill-prompt"));
      detail.append(summary);
      detail.addEventListener("toggle", () => {
        if (!detail.open || detail.childElementCount > 1) return;
        const { quote, cash, order } = fillReceipt(row, orders, allRows);
        const body = element("div", null, "fill-body");
        body.append(section("Paper cash · USD", cash), section("Execution evidence", quote),
          section("Order conditions", order),
          element("p", "Paper trade at the best observed " + (buy ? "ask" : "bid") +
            ". Gross and fees round to cents. No exchange order was sent. Queue position is unavailable."));
        detail.append(body);
      });
      fragment.append(detail);
    }
    root.append(fragment);
    shown += 25;
    moreButton.hidden = shown >= rows.length;
  }
  moreButton.onclick = more;
  more();
}
