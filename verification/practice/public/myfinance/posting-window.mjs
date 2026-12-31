// Every row is an occurrence, even when two purchases look identical.
// Equal signed amounts form disjoint interval graphs. One sorted scan gives
// maximum cardinality. The residual graph identifies every unavoidable pair.
const DAY = 86_400_000
function buckets(rows, offset) {
  const map = new Map(),
    list = []
  for (const row of rows) {
    const date = Date.parse(row.day) / DAY
    if (!Number.isInteger(date) || new Date(date * DAY).toISOString().slice(0, 10) !== row.day ||
        !Number.isSafeInteger(row.amount))
      throw Error('Invalid posting.')
    const key = row.amount + '/' + date
    if (!map.has(key)) {
      const bucket = {
        id: offset + list.length,
        date,
        amount: row.amount,
        rows: [],
        used: 0,
        flow: new Map(),
        partners: [],
      }
      map.set(key, bucket)
      list.push(bucket)
    }
    map.get(key).rows.push(row)
  }
  list.sort((a, b) => a.amount - b.amount || a.date - b.date)
  return { list, map }
}

// Iterative Kosaraju avoids a call-stack limit at 5,000 rows per input.
function components(graph, reverse) {
  const seen = new Uint8Array(graph.length),
    order = [],
    group = new Int32Array(graph.length)
  for (let i = 0; i < graph.length; i++) {
    if (seen[i]) continue
    const stack = [i]
    while (stack.length) {
      const u = stack.pop()
      if (u < 0) {
        order.push(~u)
        continue
      }
      if (seen[u]) continue
      seen[u] = 1
      stack.push(~u)
      for (const v of graph[u]) if (!seen[v]) stack.push(v)
    }
  }
  for (const i of order.reverse()) {
    if (group[i]) continue
    const stack = [i]
    group[i] = i + 1
    while (stack.length) {
      for (const v of reverse[stack.pop()]) {
        if (group[v]) continue
        group[v] = i + 1
        stack.push(v)
      }
    }
  }
  return group
}

// Follow every compatible edge out and every matched edge back.
// All neighbors must be full or an augmenting path would exist.
// The resulting deficit proves a shortage regardless of tie breaking.
function witness(side, other, days) {
  const seen = new Set(side.list.filter((x) => x.used < x.rows.length))
  if (!seen.size) return null
  const adjacent = new Set()
  for (const x of seen) {
    for (let d = x.date - days; d <= x.date + days; d++) {
      const y = other.map.get(x.amount + '/' + d)
      if (!y || adjacent.has(y)) continue
      adjacent.add(y)
      for (const paired of y.partners) seen.add(paired)
    }
  }
  const lines = (set) => [...set].flatMap((x) => x.rows.map((r) => r.line)).sort((a, b) => a - b)
  const rows = lines(seen),
    eligible = lines(adjacent)
  return { rows, eligible, missing: rows.length - eligible.length }
}

// Uncrossing equal-amount pairs never increases their maximum distance.
function minimum(a, b) {
  const sequence = (side) => side.list.flatMap((x) => x.rows.map(() => x))
  const left = sequence(a),
    right = sequence(b)
  if (left.length !== right.length) return null
  let days = 0
  for (let i = 0; i < left.length; i++) {
    if (left[i].amount !== right[i].amount) return null
    days = Math.max(days, Math.abs(left[i].date - right[i].date))
  }
  return days
}

export function postingWindow(left, right, days) {
  return reviewPostings(left, right, days).result
}

export function reviewPostings(left, right, days) {
  if (!Number.isInteger(days) || days < 0 || days > 7 || left.length > 5000 || right.length > 5000)
    throw Error('Check the posting window or file size.')
  const a = buckets(left, 2),
    b = buckets(right, 2 + a.list.length)
  const graph = Array.from({ length: 2 + a.list.length + b.list.length }, () => [])
  const reverse = graph.map(() => [])
  function arc(u, v, cap, flow) {
    if (cap > flow) {
      graph[u].push(v)
      reverse[v].push(u)
    }
    if (flow > 0) {
      graph[v].push(u)
      reverse[u].push(v)
    }
  }
  // Whenever the earliest pair fits, any crossing alternatives can be
  // uncrossed within the same window. Otherwise discard the earlier row.
  let i = 0,
    j = 0
  const pairs = []
  while (i < a.list.length && j < b.list.length) {
    const x = a.list[i],
      y = b.list[j]
    if (x.amount < y.amount || (x.amount === y.amount && x.date + days < y.date)) {
      i++
      continue
    }
    if (x.amount > y.amount || y.date + days < x.date) {
      j++
      continue
    }
    const n = Math.min(x.rows.length - x.used, y.rows.length - y.used)
    x.flow.set(y.id, n)
    x.partners.push(y)
    y.partners.push(x)
    for (let t = 0; t < n; t++) pairs.push([x, y, x.rows[x.used++], y.rows[y.used++]])
    if (x.rows.length === x.used) i++
    if (y.rows.length === y.used) j++
  }
  // Include source and sink to catch exchanges involving a spare row.
  // Date buckets bound edge count even if thousands of payments repeat.
  for (const x of a.list) {
    arc(0, x.id, x.rows.length, x.used)
    for (let d = x.date - days; d <= x.date + days; d++) {
      const y = b.map.get(x.amount + '/' + d)
      if (y) arc(x.id, y.id, Math.min(x.rows.length, y.rows.length), x.flow.get(y.id) ?? 0)
    }
  }
  for (const y of b.list) arc(y.id, 1, y.rows.length, y.used)
  const group = components(graph, reverse)
  // Duplicate occurrences can be permuted. A singleton edge can be
  // removed precisely when a residual cycle uses its reverse edge.
  const matches = pairs.map(([x, y, l, r]) => ({
    statement: l.line,
    ledger: r.line,
    from: l.day,
    to: r.day,
    amount: l.amount,
    forced: x.rows.length === 1 && y.rows.length === 1 && group[x.id] !== group[y.id],
  }))
  const unpaired = (side) => side.list.flatMap((x) => x.rows.slice(x.used).map((r) => r.line))
  // A used edge is already feasible. An unused edge can carry flow if
  // a residual path returns to its start. The same cycle test on the
  // source or sink arc decides whether a full bucket can give up a row.
  // Expand just the selected row, never the full duplicate cross product.
  function inspect(side, line) {
    const leftSide = side === 'statement'
    if (!leftSide && side !== 'ledger') throw Error('Unknown side.')
    const source = leftSide ? a : b,
      other = leftSide ? b : a
    const x = source.list.find((item) => item.rows.some((row) => row.line === line))
    if (!x) throw Error('Unknown line.')
    const possible = []
    for (let d = x.date - days; d <= x.date + days; d++) {
      const y = other.map.get(x.amount + '/' + d)
      if (y && (x.flow.has(y.id) || y.flow.has(x.id) || group[x.id] === group[y.id]))
        for (const row of y.rows) possible.push(row.line)
    }
    return {
      possible: possible.sort((l, r) => l - r),
      canBeUnpaired: x.used < x.rows.length || group[x.id] === group[leftSide ? 0 : 1],
    }
  }
  const result = {
    days,
    minimumDays: minimum(a, b),
    shortages: { statement: witness(a, b, days), ledger: witness(b, a, days) },
    matched: matches.length,
    forced: matches.filter((m) => m.forced).length,
    matches,
    statement: unpaired(a),
    ledger: unpaired(b),
  }
  return { result, inspect }
}

// Compare the exact same occurrences at every supported tolerance. Counts of
// fixed matches alone can hide a switch from one fixed partner to another.
export function windowSensitivity(left, right) {
  const windows = []
  let exact
  for (let days = 0; days <= 7; days++) {
    const { matches, matched, forced } = postingWindow(left, right, days)
    const fixed = new Map(matches.filter(m => m.forced).map(m => [m.statement, m.ledger]))
    exact ??= fixed
    let retained = 0
    for (const [from, to] of exact) if (fixed.get(from) === to) retained++
    windows.push({ days, matched, forced, displaced: exact.size - retained })
  }
  const best = windows[7].matched
  return {
    format: 'myfinance.windows.v1',
    statementRows: left.length,
    ledgerRows: right.length,
    firstBest: windows.find(w => w.matched === best).days,
    windows,
  }
}
