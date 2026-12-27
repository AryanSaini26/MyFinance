import { fresh, venues } from "./ledger.mjs";
import { styles } from "./orders.mjs";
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

function orderEvidence(row, orders) {
  const buy = row.side === "buy";
  const side = buy ? "ask" : "bid";
  const kind = row.kind || "market";
  if (kind === "market") return [
    ["Market order", "Filled at the best " + side + ". The original review price is unavailable, so the 0.5% price check cannot be replayed."],
  ];
  const order = orders.find(o => o.status === "filled" && o.id && o.id === row.id &&
    o.symbol === row.symbol && o.side === row.side && o.units === row.units &&
    o.source === row.source && o.kind === kind);
  const label = Object.hasOwn(styles, kind) ? styles[kind] : "Unknown order type";
  if (!order) return [[label, "Original order unavailable. Price conditions cannot be checked."]];
  const lines = [[label + " order", timestamp(order.created) ? "Placed " + utc(order.created) : "Placement time not recorded"]];
  if (kind === "stop" || kind === "stop-limit")
    lines.push(["Stop", (positive(order.stop) ? price(order.stop) : "Not recorded") +
      " · Trigger time and trigger quote were not saved."]);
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
  return { cash, quote, order: orderEvidence(row, orders) };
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
      summary.append(element("span", "Why this fill?", "fill-prompt"));
      detail.append(summary);
      detail.addEventListener("toggle", () => {
        if (!detail.open || detail.childElementCount > 1) return;
        const { quote, cash, order } = fillReceipt(row, orders, allRows);
        const body = element("div", null, "fill-body");
        body.append(section("Paper cash · USD", cash), section("Execution evidence", quote),
          section("Order conditions", order),
          element("p", "Paper trade at the best observed " + (buy ? "ask" : "bid") +
            ". Gross and fees round to cents. No exchange order was sent. The spread and queue position are unavailable."));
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
