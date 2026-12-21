// No network or credentials. Keep this module usable from Node and the browser.
import { practice } from "../hosted/lib/execution.ts";

export function parseBars(text) {
  const lines = text.replace(/^\uFEFF/, "").trim().split(/\r?\n/);
  if (lines.length < 4 || lines.length > 5001) throw Error("Provide 3 to 5,000 sessions.");
  const header = lines.shift().trim().toLowerCase();
  if (header !== "date,open,high,low,close") throw Error("Use Date,Open,High,Low,Close as the header.");
  let previous = "";
  return lines.map((line, index) => {
    const [day, ...fields] = line.split(",").map(x => x.trim());
    const fail = () => { throw Error("Check the date, order or price range on row " + (index+2) + "."); };
    if (!/^\d{4}-\d\d-\d\d$/.test(day) || !Number.isFinite(Date.parse(day)) ||
        new Date(day).toISOString().slice(0,10) !== day || day <= previous ||
        fields.length !== 4 || fields.some(x => !/^\d+(\.\d{1,6})?$/.test(x))) fail();
    const [open, high, low, close] = fields.map(Number);
    if (low < 0.01 || high > 1000000 || low > Math.min(open,close) || high < Math.max(open,close)) fail();
    previous = day;
    return {day,open,high,low,close};
  });
}

export function replay(bars) {
  const start = Math.min(29, Math.floor((bars.length - 1) / 3));
  const orders = bars.slice(start+1).map((_, i) => ({
    side: i % 2 ? "Sell" : "Buy", units: 1, note: "Execution check"
  }));
  // This fixed round-trip pattern exercises fills. It is not a trading strategy.
  return practice(bars, orders, 2000000, 1, 5, 1).audit.map(row => {
    if (row.status !== "Filled") throw Error("The order could not fill on " + row.day);
    return { day:row.day, side:row.side, price:Math.round(row.price*100), cash:Math.round(row.cash*100),
      shares:row.units, equity:Math.round(row.equity*100) };
  });
}
