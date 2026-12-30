// One instrument, side and price filter. Quantities are integer lots.
export function readBook(text) {
  if (typeof text !== 'string' || text.length > 65536) throw Error('Use a JSON file under 64 KB.')
  let input
  try {
    input = JSON.parse(text)
  } catch {
    throw Error('Use a valid JSON file.')
  }
  const { format, volume, orders } = input ?? {}
  const uint = (v) => Number.isInteger(v) && v >= 0 && v <= 1e9
  if (
    format !== 'myfinance.volume.v1' ||
    !Array.isArray(volume) ||
    volume.length !== 60 ||
    !volume.every(uint) ||
    !Array.isArray(orders) ||
    orders.length < 1 ||
    orders.length > 32
  )
    throw Error('Use myfinance.volume.v1, 60 nonnegative integer quantities and 1 to 32 orders.')
  const seen = new Set()
  return {
    format,
    volume,
    orders: orders.map((order) => {
      const { id, start, end, lots } = order ?? {}
      if (
        typeof id !== 'string' ||
        !/^[a-z0-9_-]{1,12}$/i.test(id) ||
        seen.has(id) ||
        !uint(start) ||
        !uint(end) ||
        start >= end ||
        end > 60 ||
        !uint(lots) ||
        !lots
      )
        throw Error(
          'Use unique short order IDs, positive integer lots and whole seconds from 0 to 60. Maximum quantity is 1 billion lots.',
        )
      seen.add(id)
      return { id, start, end, lots }
    }),
  }
}
const sum = (xs) => xs.reduce((a, b) => a + b, 0)

// Earliest deadline first. Swapping a later deadline fill with the earliest
// active one can only make the postponed fill easier to schedule.
function allocate(orders, capacity) {
  const rows = orders.map((o) => ({
    ...o,
    assigned: 0,
    alone: sum(capacity.slice(o.start, o.end)),
  }))
  const queue = [...rows].sort((a, b) => a.end - b.end)
  const transfers = []
  capacity.forEach((available, second) => {
    for (const row of queue) {
      if (!available) break
      if (row.start > second || second >= row.end) continue
      const lots = Math.min(available, row.lots - row.assigned)
      if (!lots) continue
      transfers.push({ second, id: row.id, lots })
      row.assigned += lots
      available -= lots
    }
  })
  const missing = sum(rows.map((o) => o.lots - o.assigned))
  return { rows, transfers, missing }
}

// Starting at unsatisfied orders, visit every eligible second and then
// every order using one. These seconds are full or we could augment.
function explain({ rows, transfers }, capacity) {
  const ids = new Set(rows.filter((o) => o.assigned < o.lots).map((o) => o.id))
  const seconds = new Set()
  for (const id of ids) {
    const order = rows.find((o) => o.id === id)
    for (let s = order.start; s < order.end; s++) seconds.add(s)
    for (const t of transfers) if (seconds.has(t.second)) ids.add(t.id)
  }
  return {
    ids: rows.filter((o) => ids.has(o.id)).map((o) => o.id),
    seconds: [...seconds].sort((a, b) => a - b),
    required: sum(rows.filter((o) => ids.has(o.id)).map((o) => o.lots)),
    available: sum([...seconds].map((i) => capacity[i])),
  }
}

export function audit(input, percent = 100) {
  if (!Number.isInteger(percent) || percent < 1 || percent > 100)
    throw Error('Choose 1 to 100 percent.')
  const { orders, volume } = readBook(JSON.stringify(input))
  const capacity = volume.map((q) => Math.floor((q * percent) / 100))
  const result = allocate(orders, capacity)
  const shortage = result.missing ? explain(result, capacity) : null
  let low = 0,
    high = Math.min(1e9, ...result.rows.map((o) => o.lots))
  // Never enlarge an existing order. Monotonicity permits integer bisection.
  while (low < high) {
    const mid = Math.ceil((low + high) / 2)
    if (
      allocate(
        orders.map((o) => ({ ...o, lots: mid })),
        capacity,
      ).missing
    )
      high = mid - 1
    else low = mid
  }
  return {
    ...result,
    shortage,
    equalSize: low,
    percent,
    capacity,
    total: sum(orders.map((o) => o.lots)),
    independent: result.rows.filter((o) => o.alone >= o.lots).length,
  }
}
