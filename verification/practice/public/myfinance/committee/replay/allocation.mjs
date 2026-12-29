// CAD cents throughout. Every bit represents a fixed-size, indivisible order.
export const example = () => ({
  initial: 100000,
  proceeds: 100000,
  held: 130000,
  orders: [
    { date: '2026-10-08', name: 'Northline Rail', cost: 100000, end: 150000, inflow: 0 },
    { date: '2026-10-15', name: 'Bayside Power', cost: 100000, end: 90000, inflow: 0 },
  ],
})
const limit = 10_000_000_000
export function insist(condition, reason) {
  if (!condition) throw new Error(reason)
}
export function cents(n, floor = 0) {
  insist(
    Number.isSafeInteger(n) && n >= floor && n <= limit,
    'Use CAD amounts up to $100,000,000. Prices cannot be negative.',
  )
  return n
}
export function parseCash(raw) {
  const s = String(raw).trim()
  insist(
    /^\d{1,9}(?:\.\d{1,2})?$/.test(s),
    'Enter dollars with at most two decimal places, without currency symbols or commas.',
  )
  const [whole, frac = ''] = s.split('.')
  return cents(Number(whole) * 100 + Number(frac.padEnd(2, '0')))
}
export function dateValue(value) {
  insist(
    typeof value === 'string' &&
      /^[12]\d{3}-\d\d-\d\d$/.test(value) &&
      Number.isFinite(Date.parse(value)) &&
      new Date(value).toISOString().slice(0, 10) === value,
    'Enter a valid date between 1000 and 2999.',
  )
  return value
}
export function readCase(input) {
  insist(
    Array.isArray(input?.orders) && input.orders.length >= 2 && input.orders.length <= 10,
    'Include two to ten scheduled purchases.',
  )
  const initial = cents(input.initial),
    proceeds = cents(input.proceeds, 1),
    held = cents(input.held)
  let last = '',
    available = initial + proceeds
  const names = new Set()
  const orders = Array.from(input.orders, (v) => {
    const date = dateValue(v?.date)
    insist(date >= last, 'Put purchases in date order. Same-day orders follow the list.')
    last = date
    const name = v.name
    insist(
      typeof name === 'string' &&
        name.trim() &&
        name === name.trim() &&
        name.length <= 40 &&
        !/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(name),
      'Use a short name for every proposal.',
    )
    insist(!names.has(name.toLowerCase()), 'Use distinct proposal names.')
    names.add(name.toLowerCase())
    const cost = cents(v.cost, 1),
      end = cents(v.end),
      inflow = cents(v.inflow)
    available += inflow - cost
    insist(
      available >= 0,
      'The original sale must fund all orders on their dates. Check the shortfall at ' + name + '.',
    )
    return { date, name, cost, end, inflow }
  })
  return { initial, proceeds, held, orders }
}
function trace(c, mask, sold) {
  let cash = c.initial + (sold ? c.proceeds : 0),
    invested = sold ? 0 : c.held
  const rows = []
  for (const [i, o] of c.orders.entries()) {
    cash += o.inflow
    const funded = Boolean(mask & (1 << i)),
      before = cash
    if (funded) {
      cash -= o.cost
      invested += o.end
    }
    if (cash < 0) return null
    rows.push({ funded, before, after: cash })
  }
  // The smallest future balance is the amount we can actually spend now
  // without breaking any later commitment. Future inflows cannot be used early.
  let slack = Infinity
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i]
    slack = Math.min(slack, row.after)
    row.reserved = row.after - slack
    row.spendable = row.before - row.reserved
    row.gap = Math.max(c.orders[i].cost - row.spendable, 0)
  }
  return { mask, rows, cash, invested, total: cash + invested }
}
export function replay(raw) {
  const c = readCase(raw),
    all = (1 << c.orders.length) - 1
  const sale = trace(c, all, true)
  function choose(reverse) {
    let mask = 0
    for (let j = 0; j < c.orders.length; j++) {
      const bit = 1 << (reverse ? c.orders.length - 1 - j : j)
      if (trace(c, mask | bit, false)) mask |= bit
    }
    return trace(c, mask, false)
  }
  // Exhaust all feasible inclusion-maximal schedules. Intentionally leaving
  // an affordable order unfunded is outside this exercise.
  let low,
    high,
    count = 0
  for (let mask = 0; mask <= all; mask++) {
    const result = trace(c, mask, false)
    if (!result || result.rows.some((r) => !r.funded && !r.gap)) continue
    if (!low || result.total < low.total) low = result
    if (!high || result.total > high.total) high = result
    count++
  }
  return { sale, first: choose(false), last: choose(true), low, high, count }
}
