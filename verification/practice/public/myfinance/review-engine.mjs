// Integer arithmetic throughout. The UI loads built-in histories only. Callers
// adapting a provider should scope each history to a single stream and account.
function requireValue(ok) {
  if (!ok) throw new RangeError("Invalid review data. Use a fresh fictional case.");
}
const integer = (n, min = 0, max = 1e9) => Number.isSafeInteger(n) && n >= min && n <= max;
const token = s => typeof s === "string" && /^[\w-]{1,32}$/.test(s);
const same = (actual, expected) => !!expected && Object.keys(actual).every(k =>
  Number.isSafeInteger(actual[k]) && actual[k] === expected[k]);
const sum = (rows, f) => Array.from(rows).reduce((total, row) => total + f(row), 0);
function history(item, cursor) {
  requireValue(Array.isArray(item.events) && item.events.length > 0 && item.events.length <= 5000);
  requireValue(integer(cursor, 0, item.events.length));
  return item.events.slice(0, cursor);
}

// Only immutable source IDs are authoritative. When a feed renumbers a
// purchase, a matching amount is insufficient evidence for a second posting.
// Manual decisions bind to the exact observation and its previous candidates.
export function reviewKey(item, i) {
  return JSON.stringify([item.account, item.opening.CAD, item.events.slice(0, i + 1).map(({category, note, ...observation})=>observation)]);
}

export function importPurchases(item, cursor = item.events.length, decisions = new Map()) {
  requireValue(item.kind === "bank" && token(item.account) && integer(item.opening.CAD));
  const posted = new Map(), seen = new Map(), log = [];
  let CAD = item.opening.CAD, held = 0;
  for (const [i, row] of history(item, cursor).entries()) {
    const { source, date, merchant, cents, uncertain, replaces } = row;
    requireValue((source === null || token(source)) && integer(cents, 1) && typeof date === "string" &&
      /^\d{4}-\d\d-\d\d$/.test(date) && Number.isFinite(Date.parse(date)) &&
      new Date(date).toISOString().slice(0,10) === date && typeof merchant === "string" && merchant.length <= 100);
    requireValue((replaces === undefined || token(replaces)) &&
      (uncertain === undefined || typeof uncertain === "boolean"));
    const identity = JSON.stringify([date, merchant, cents, replaces ?? null]);
    const prior = posted.get(replaces);
    const known = source && seen.get(source);
    let action, delta = 0, key;
    if (known) {
      action = known === identity ? "Repeated" : "ID conflict";
    } else if (uncertain || !source) {
      key = reviewKey(item, i);
      const choice = decisions.get(key);
      action = choice === "same" ? "Linked by reviewer" : choice === "separate" ? "Added by reviewer" : "Needs proof";
    } else if (replaces) {
      action = prior ? "Corrected" : "Missing original";
    } else {
      action = "Posted";
    }
    if (["ID conflict","Missing original","Needs proof"].includes(action)) {
      held++;
    } else if (action !== "Repeated") {
      if (source) seen.set(source, identity);
      if (action !== "Linked by reviewer") {
        const previous = action === "Corrected" ? prior : null;
        if (previous) posted.delete(replaces);
        const entry = { ...row, category:previous?.category ?? row.category, note:previous?.note ?? row.note };
        posted.set(source ?? Symbol(), entry);
        delta = (previous?.cents ?? 0) - cents;
        CAD += delta;
      }
    }
    log.push({ action, CAD, delta, key });
  }
  const ended = cursor === item.events.length;
  const actual = { CAD };
  const status = !ended ? "open" : held ? "review" : item.expected.CAD === null
    ? "manual" : same(actual, item.expected) ? "checked" : "mismatch";
  return { log, posted:[...posted.values()], held, status, actual };
}

// An immutable execution history can be replayed from zero after a restart.
// Cancel messages attest to cancelled units only. Never invent missing fills
// or infer execution order from network delivery order.
export function orderReview(item, cursor = item.events.length) {
  const { opening, order } = item;
  requireValue(item.kind === "fills" && integer(opening.USD) && opening.shares === 0 &&
    integer(order.quantity,1,10000) && integer(order.limit,1,1e6) && order.fee === 0);
  const reports = new Map(), active = new Map(), log = [];
  let shares = 0, USD = opening.USD, cancelled = 0, naive = 0, naiveCash = USD, held = 0;
  for (const event of history(item, cursor)) {
    const { id, price, shares:qty, replaces, type } = event;
    requireValue((id === null || token(id)) && integer(qty,1,order.quantity));
    requireValue((type === "cancel" && !replaces && price === undefined) ||
      (type === "fill" && integer(price,1,order.limit) && (replaces === undefined || token(replaces))));
    const key = JSON.stringify([type,price,qty,replaces]);
    const prior = active.get(replaces);
    let action, delta = 0;
    if (type === "fill") {
      naive += qty;
      naiveCash -= qty * price;
    }
    if (!id || (replaces && !reports.has(id) && !prior)) {
      action = id ? "Missing original" : "ID missing";
      held++;
    } else if (reports.has(id)) {
      action = reports.get(id) === key ? "Repeated" : "ID conflict";
      if (action === "ID conflict") held++;
    } else if (type === "cancel") {
      reports.set(id,key);
      cancelled += qty;
      action = "Cancelled";
    } else {
      reports.set(id,key);
      if (prior) active.delete(replaces);
      active.set(id,event);
      delta = (prior ? prior.shares * prior.price : 0) - qty * price;
      USD += delta;
      shares += qty - (prior?.shares ?? 0);
      action = prior ? "Revised" : "Filled";
    }
    log.push({ action, shares, USD, cancelled, naive, naiveCash, delta });
  }
  const actual = { shares, USD, cancelled };
  const consistent = shares + cancelled === order.quantity && USD >= 0 &&
    shares === sum(active.values(), e=>e.shares) &&
    USD === opening.USD - sum(active.values(), e=>e.price * e.shares);
  const status = held ? "review" : cursor < item.events.length ? "open" :
    consistent && same(actual, item.expected) ? "checked" : "mismatch";
  return { actual, log, status, held, naive, naiveCash, remaining:order.quantity - shares - cancelled };
}

// One USD instrument, two accounts. Deposits arrive in CAD. A suspended
// transfer is evidence of an unfinished reconciliation, never a realised loss.
export function portfolioReview(item, cursor = item.events.length) {
  const { opening } = item;
  requireValue(item.kind === "portfolio");
  let { source, destination, CAD, USD, price, rate } = opening;
  requireValue([source,destination].every(n=>integer(n,0,10000)) && integer(CAD) &&
    integer(USD) && integer(price,1,1e6) && integer(rate,1,1000));
  const log = [], sent = new Map(), received = new Set();
  const local = (amount, fx) => Math.round(amount * fx / 100);
  const value = () => CAD + local((source + destination)*price + USD,rate);
  const start = value(), exposure = (source + destination)*price + USD;
  let deposits = 0;
  for (const e of history(item,cursor)) {
    let action;
    switch (e.type) {
      case "deposit":
        requireValue(integer(e.CAD,1));
        CAD += e.CAD;
        deposits += e.CAD;
        action = "Added cash";
        break;
      case "split":
        requireValue(integer(e.ratio,2,100) && price % e.ratio === 0 && !sent.size);
        price /= e.ratio;
        source *= e.ratio;
        destination *= e.ratio;
        action = "Units changed";
        break;
      case "out":
        requireValue(token(e.transfer) && !sent.has(e.transfer) && !received.has(e.transfer) && integer(e.shares,1,source));
        source -= e.shares;
        sent.set(e.transfer,e.shares);
        action = "In transit";
        break;
      case "in":
        requireValue(sent.has(e.transfer) && sent.get(e.transfer) === e.shares);
        sent.delete(e.transfer);
        received.add(e.transfer);
        destination += e.shares;
        action = "Received";
        break;
      case "mark":
        requireValue(integer(e.price,1,1e6) && integer(e.rate,1,1000));
        price = e.price;
        rate = e.rate;
        action = "Revalued";
        break;
      case "dividend":
        requireValue(integer(e.USD,1));
        USD += e.USD;
        action = "Income";
        break;
      default: requireValue(false);
    }
    requireValue(integer(source+destination,0,100000) && integer(USD,0,1e10) && integer(CAD,0,1e10));
    log.push({ action, source, destination, CAD, USD, value:sent.size ? null : value() });
  }
  const actual = { source, destination, CAD, USD, value:sent.size ? null : value() };
  const status = cursor < item.events.length ? "open" : sent.size ? "review" :
    same(actual,item.expected) ? "checked" : "mismatch";
  const closing = local(exposure,rate);
  const fx = closing - local(exposure,opening.rate);
  const market = local((source + destination)*price + opening.USD,rate) - closing;
  const change = status === "checked" ? actual.value - start : null;
  return { actual, log, status, start, deposits, change, inTransit:sum(sent.values(),n=>n),
    bridge:change === null ? null : { fx, market, income:change-deposits-fx-market, net:change-deposits } };
}
