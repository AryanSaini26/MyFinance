// UTC calendar days and integer cents. No clock, network or browser state.
const day = 86400000;
const amounts = ["cash", "rent", "moving", "weekly", "pay"];
export const example = {
  start: "2027-05-01",
  first: "2027-05-14",
  cash: "2100",
  rent: "1200",
  moving: "480",
  weekly: "145",
  pay: "1620",
  period: "14",
};
export const dateAt = (iso, n) =>
  new Date(Date.parse(iso) + n * day).toISOString().slice(0, 10);
const dateOK = (d) =>
  typeof d === "string" &&
  /^20\d\d-\d\d-\d\d$/.test(d) &&
  Number.isFinite(Date.parse(d)) &&
  dateAt(d, 0) === d;
export function validate(input) {
  if (
    !input ||
    typeof input !== "object" ||
    Object.keys(input).length !== Object.keys(example).length
  )
    return { file: "Choose a MyFinance plan file." };
  if (!dateOK(input.start))
    return { start: "Choose a start date in 2000–2099." };
  if (
    !dateOK(input.first) ||
    input.first < input.start ||
    input.first > dateAt(input.start, 55)
  )
    return {
      first: "Choose a payday within the 8 weeks, starting on day one.",
    };
  if (!["7", "14"].includes(input.period))
    return { period: "Choose weekly or every two weeks." };
  for (const key of amounts)
    if (
      typeof input[key] !== "string" ||
      !/^\d{1,6}(?:\.\d{1,2})?$/.test(input[key])
    )
      return { [key]: "Use $0 to $999,999.99 with up to two decimal places." };
  return {};
}
export function forecast(input, delay = 0) {
  if (Object.keys(validate(input)).length || ![0, 7].includes(delay))
    throw new RangeError("Invalid schedule");
  const [cash, rent, moving, weekly, pay] = amounts.map((k) =>
    Math.round(Number(input[k]) * 100),
  );
  const first =
    (Date.parse(input.first) - Date.parse(input.start)) / day + delay;
  let balance = cash,
    income = 0,
    expenses = 0;
  const events = [],
    days = [];
  let low = { date: input.start, balance, reason: "Starting cash" };
  for (let i = 0; i < 56; i++) {
    const date = dateAt(input.start, i);
    function post(reason, amount) {
      if (!amount) return;
      balance += amount;
      if (amount > 0) income += amount;
      else expenses -= amount;
      const row = { date, reason, amount, balance };
      events.push(row);
      if (balance < low.balance) low = row;
    }
    if (i === 0) post("Move-in costs", -moving);
    if (date.endsWith("-01")) post("Rent", -rent);
    if (i % 7 === 0) post("Weekly spending", -weekly);
    if (i >= first && (i - first) % Number(input.period) === 0)
      post("Take-home pay", pay);
    days.push({ date, balance });
  }
  return {
    days,
    events,
    low,
    income,
    expenses,
    balance,
    gap: Math.max(0, -low.balance),
  };
}
