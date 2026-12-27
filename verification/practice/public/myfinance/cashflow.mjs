// All values are integer CAD cents. Dates are local calendar labels. UTC
// arithmetic keeps the schedule stable across daylight saving transitions.
const DAY = 86400000;
export const dateAt = (start, offset) =>
  new Date(Date.parse(start) + offset * DAY).toISOString().slice(0, 10);
export const dayOK = (day) =>
  typeof day === "string" &&
  /^20\d\d-\d\d-\d\d$/.test(day) &&
  Number.isFinite(Date.parse(day)) &&
  dateAt(day, 0) === day;
export const sampleMonth = "2027-05";
export const example = {
  opening: 210000,
  payday: "2027-05-14",
  pay: 162000,
  every: 14,
  rent: 120000,
  rentDay: 1,
  weekly: 14500,
  moving: 48000,
  transfer: 0,
  saveDay: 28,
  saved: 0,
  target: 0,
};
export const cashKeys = [
  "opening",
  "pay",
  "rent",
  "weekly",
  "moving",
  "transfer",
  "saved",
  "target",
];
export function validateFlow(data, month) {
  if (
    !data ||
    !dayOK(data.payday) ||
    data.payday < month + "-01" ||
    data.payday > dateAt(month + "-01", 89) ||
    ![7, 14, 30, 0].includes(data.every) ||
    ![data.rentDay, data.saveDay].every(
      (v) => Number.isInteger(v) && v >= 1 && v <= 31,
    )
  )
    throw Error(
      "Choose a valid first payday in the next 90 days and bill days from 1 to 31.",
    );
  const result = {
    payday: data.payday,
    every: data.every,
    rentDay: data.rentDay,
    saveDay: data.saveDay,
  };
  for (const key of cashKeys) {
    const n = data[key];
    if (
      !Number.isSafeInteger(n) ||
      (n < 0 && key !== "opening") ||
      Math.abs(n) > 1e9
    )
      throw Error(
        "Check cash amounts. Use cents and values up to $10 million.",
      );
    result[key] = n;
  }
  return result;
}
export function monthly(day, ordinal) {
  return (
    +day.slice(-2) === ordinal ||
    (+day.slice(-2) < ordinal && dateAt(day, 1).endsWith("-01"))
  );
}
export function project(
  month,
  input,
  months = {},
  horizon = 30,
  delay = 0,
  surprise = 0,
  expenseDay = month + "-01",
  { skipIfShort = false } = {},
) {
  const c = validateFlow(input, month),
    start = month + "-01";
  if (
    ![30, 60, 90].includes(horizon) ||
    !Number.isInteger(delay) ||
    delay < 0 ||
    delay > 31 ||
    !Number.isSafeInteger(surprise) ||
    surprise < 0 ||
    surprise > 1e9 ||
    (surprise &&
      (!dayOK(expenseDay) ||
        expenseDay < start ||
        expenseDay > dateAt(start, horizon - 1)))
  )
    throw Error(
      "Choose an expense date inside the forecast and a valid amount.",
    );
  const calendar = new Map();
  const add = (date, label, amount) => {
    if (!amount) return;
    if (!calendar.has(date)) calendar.set(date, []);
    calendar.get(date).push({ date, label, amount });
  };
  // Posted items are never guessed from limits. Reserved bills disappear on
  // settlement, leaving just the expense on its actual posting day.
  const last = dateAt(start, horizon - 1);
  const labels = [
    "Housing",
    "Groceries",
    "Transport",
    "Dining",
    "Bills",
    "Other",
  ];
  for (const [key, plan] of Object.entries(months)) {
    if (key < month || key > last.slice(0, 7)) continue;
    for (const e of plan.expenses)
      add(e.day, labels[e.kind] + " expense", -e.amount);
    for (const b of plan.bills || [])
      add(b.day, labels[b.kind] + " due", -b.amount);
  }
  add(start, "Move-in costs", -c.moving);
  add(expenseDay, "Unexpected expense", -surprise);
  const days = [],
    events = [];
  let balance = c.opening,
    savings = c.saved,
    income = 0,
    out = 0;
  let low = { date: start, balance, label: "Opening cash" },
    gap = balance < 0 ? low : null;
  let reached = c.target && savings >= c.target ? start : null;
  const unfunded = [], skipped = [];
  for (let i = 0; i < horizon; i++) {
    const date = dateAt(start, i);
    if (monthly(date, c.rentDay)) add(date, "Rent", -c.rent);
    if (i % 7 === 0) add(date, "Weekly spending", -c.weekly);
    if (monthly(date, c.saveDay)) add(date, "Savings transfer", -c.transfer);
    const nominal = dateAt(date, -delay);
    const offset = Math.round(
      (Date.parse(nominal) - Date.parse(c.payday)) / DAY,
    );
    if (
      offset >= 0 &&
      (c.every === 30
        ? monthly(nominal, +c.payday.slice(-2))
        : c.every === 0
          ? offset === 0
          : offset % c.every === 0)
    )
      add(date, "Paycheque", c.pay);
    // Conservative ordering: all outflows precede a same-day deposit.
    let minimum = balance;
    for (const entry of calendar.get(date) || []) {
      if (entry.label === "Savings transfer" && balance + entry.amount < 0) {
        const short = { date, required: -entry.amount, available: balance };
        if (skipIfShort) {
          skipped.push(short);
          continue;
        }
        unfunded.push(short);
      }
      balance += entry.amount;
      minimum = Math.min(minimum, balance);
      if (entry.amount < 0) out -= entry.amount;
      else income += entry.amount;
      if (entry.label === "Savings transfer") {
        savings -= entry.amount;
        if (c.target && savings >= c.target && !reached && !unfunded.length) reached = date;
      }
      const item = { ...entry, balance };
      events.push(item);
      if (balance < low.balance) low = item;
      if (!gap && balance < 0) gap = item;
    }
    days.push({ date, minimum, balance });
  }
  return { opening: c.opening, days, events, low, gap, income, out, balance, savings, reached, skipped, unfunded };
}

// Start at the projected opening of the requested day. Stop at the deposit,
// not at midnight on payday, so same-day commitments still count.
export function nextPayday({ opening, days, events }, asOf = days[0].date) {
  const index = days.findIndex((d) => d.date >= asOf);
  if (index < 0) return null;
  const start = days[index].date;
  if (index) opening = days[index - 1].balance;
  let low = { date: start, balance: opening, label: "Opening cash" };
  let payday = null;
  for (const event of events) {
    if (event.date < start) continue;
    if (event.label === "Paycheque") {
      payday = event.date;
      break;
    }
    if (event.balance < low.balance) low = event;
  }
  return { start, opening, payday, low };
}

// With all other payments fixed, every cent trimmed adds one cent to the
// balance per weekly debit so far. All prefixes must clear, even on payday.
// Only for fixed schedules. A skipped transfer could change on recomputation.
export function weeklyLimit({ opening, events }, weekly, buffer = 0) {
  if (!Number.isSafeInteger(buffer) || buffer < 0 || buffer > 1e9)
    throw RangeError("Invalid cash buffer.");
  if (opening < buffer) return null;
  let count = 0, cut = 0;
  for (const event of events) {
    if (event.label === "Weekly spending") count++;
    if (event.balance >= buffer) continue;
    if (!count) return null;
    cut = Math.max(cut, Math.ceil((buffer - event.balance) / count));
    if (cut > weekly) return null;
  }
  return weekly - cut;
}
