// A and B share a single path. Candidate paths only branch at the inner barriers.
// Integer prices retain up to eight decimal places. Payoffs use entry-price denominators.
const check = (test, error) => {
  if (!test) throw Error(error)
}
const header = 'time,open,high,low,close'
export const limit = 6 * 1024 * 1024
function price(raw, n) {
  check(/^\d{1,12}(?:\.\d{1,8})?$/.test(raw), 'Check the decimal prices on row ' + n + '.')
  const [whole, f = ''] = raw.split('.')
  return BigInt(whole + f.padEnd(8, '0'))
}
export function parseBars(text) {
  check(typeof text === 'string' && text.length <= limit, 'Use a CSV up to 6 MiB.')
  const lines = text
    .replace(/^\uFEFF/, '')
    .trim()
    .split(/\r?\n/)
  check(lines.shift() === header, 'Use time,open,high,low,close as the first row.')
  check(
    lines.length > 0 && lines.length % 1440 === 0 && lines.length <= 31 * 1440,
    'Use one to 31 complete UTC days of one-minute prices.',
  )
  let first
  return lines.map((line, i) => {
    const n = i + 2
    const [ts, ...parts] = line.split(',')
    const t = Date.parse(ts)
    check(
      parts.length === 4 &&
        Number.isFinite(t) &&
        t % 60000 === 0 &&
        new Date(t).toISOString().replace('.000Z', 'Z') === ts,
      'Use a UTC timestamp like 2025-01-01T00:00:00Z on row ' + n + '.',
    )
    if (!i) {
      check(t % 86400000 === 0, 'Start at midnight UTC.')
      first = t
    }
    check(t === first + i * 60000, 'Missing, duplicated or unordered minute on row ' + n + '.')
    const [o, h, l, c] = parts.map((x) => price(x, n))
    check(l > 0n && l <= o && l <= c && h >= o && h >= c, 'Check the high and low on row ' + n + '.')
    return { t, o, h, l, c }
  })
}
export function sampleCSV() {
  // Synthetic price intervals. Each active hour touches all four barriers.
  // The first two movements hit inner levels in different minutes.
  let previous = 100
  const rows = [header]
  for (let i = 0; i < 1440; i++) {
    const k = i % 60,
      hr = Math.floor(i / 60)
    const moves =
      hr === 17
        ? [99.88, 99.93, 100, 100.06, 100.08, 100.12, 100.23, 99.74, 100]
        : hr === 6
          ? [100.26, 99.75, 100]
          : []
    const close = moves[k] ?? 100
    rows.push(
      [
        new Date(Date.UTC(2025, 0, 2, 0, i)).toISOString().replace('.000Z', 'Z'),
        previous,
        Math.max(previous, close),
        Math.min(previous, close),
        close,
      ].join(','),
    )
    previous = close
  }
  return rows.join('\n')
}
export function group(rows, width) {
  check(Number.isInteger(width) && width > 0 && rows.length % width === 0, 'Incomplete price interval.')
  const out = []
  for (let i = 0; i < rows.length; i += width) {
    let { o, h, l, t } = rows[i]
    for (let j = i + 1; j < i + width; j++) {
      if (rows[j].h > h) h = rows[j].h
      if (rows[j].l < l) l = rows[j].l
    }
    out.push({ t, o, l, h, c: rows[i + width - 1].c })
  }
  return out
}
function solve(bars, step, sweeps = false) {
  const entry = bars[0].o,
    unit = BigInt(step) * entry
  const delta = (x) => (x - entry) * 10000n
  let active = [[null, null]],
    fork = -1
  for (const [index, bar] of bars.entries()) {
    const [o, h, l] = [bar.o, bar.h, bar.l].map(delta)
    const paths = [
      [o, h, l],
      [o, l, h],
    ]
    // Either inner threshold can be touched first, then the opposite outer exit.
    if (!sweeps && l <= unit && unit <= h) paths.push([o, unit, l, h])
    if (!sweeps && l <= -unit && -unit <= h) paths.push([o, -unit, h, l])
    const next = new Map()
    for (const state of active)
      for (const path of paths) {
        let [a, b] = state
        for (const q of path) {
          if (a === null) a = q >= 2n * unit ? 2n * unit : q <= -unit ? -unit : null
          if (b === null) b = q >= unit ? unit : q <= -2n * unit ? -2n * unit : null
        }
        next.set(String(a) + '/' + String(b), [a, b])
      }
    active = [...next.values()]
    if (active.length > 1 && fork < 0) fork = index
    if (active.every(([a, b]) => a !== null && b !== null)) break
  }
  const close = delta(bars.at(-1).c)
  const gaps = active.map(([a, b]) => (a ?? close) - (b ?? close))
  return {
    lo: gaps.reduce((a, b) => (a < b ? a : b)),
    hi: gaps.reduce((a, b) => (a > b ? a : b)),
    d: entry,
    fork,
  }
}
const label = (lo, hi) => (lo > 0n ? 'A' : hi < 0n ? 'B' : lo === 0n && hi === 0n ? 'Tie' : 'Unresolved')
function show(r) {
  return { min: Number(r.lo) / Number(r.d), max: Number(r.hi) / Number(r.d), winner: label(r.lo, r.hi) }
}
// Avoid overflow in long products. The decision always uses exact integers.
function displayRatio(n, d) {
  if (n === 0n) return 0
  const magnitude = (n < 0n ? -n : n).toString()
  const divisor = d.toString()
  const a = magnitude.slice(0, 16)
  const b = divisor.slice(0, 16)
  const exponent = magnitude.length - a.length - (divisor.length - b.length)
  const ratio = Number(a) / Number(b) * 10 ** exponent
  return (n < 0n ? -1 : 1) * (ratio || Number.MIN_VALUE)
}
function total(list) {
  let lo = 0n,
    hi = 0n,
    d = 1n
  for (const r of list) {
    lo = lo * r.d + r.lo * d
    hi = hi * r.d + r.hi * d
    d *= r.d
  }
  // Do not coerce the product of 24 entry prices to floating point.
  return {
    min: displayRatio(lo, d),
    max: displayRatio(hi, d),
    winner: label(lo, hi),
  }
}
function outcomes(hour, step) {
  const coarse = group(hour, 60),
    ten = group(hour, 10)
  return {
    hour: solve(coarse, step),
    sweeps: solve(coarse, step, true),
    ten: solve(ten, step),
    minute: solve(hour, step),
  }
}
export function analyzeDay(rows, step = 10) {
  check(
    rows.length === 1440 && [5, 10, 20].includes(step),
    'Choose one complete day and a listed spacing.',
  )
  const outcomesByHour = Array.from({ length: 24 }, (_, i) =>
    outcomes(rows.slice(i * 60, i * 60 + 60), step),
  )
  const totals = Object.fromEntries(
    ['sweeps', 'hour', 'ten', 'minute'].map((key) => [key, total(outcomesByHour.map((d) => d[key]))]),
  )
  const hours = outcomesByHour.map((d, i) => {
    const values = Object.fromEntries(Object.entries(d).map(([k, v]) => [k, show(v)]))
    return {
      ...values,
      hourIndex: i,
      ambiguous: d.hour.lo !== d.hour.hi,
      reversed:
        (d.sweeps.lo * d.minute.hi < 0n && d.sweeps.lo > 0n) || (d.sweeps.hi < 0n && d.minute.lo > 0n),
    }
  })
  return { step, day: new Date(rows[0].t).toISOString().slice(0, 10), totals, hours }
}
// Input is an already indexed day. Only open finer windows while they could change the sign.
export function selective(open, step = 10) {
  check([5, 10, 20].includes(step), 'Invalid spacing.')
  let reads = 0
  function get(hour, res, offset, count) {
    const bars = open(hour, res, offset, count)
    check(bars.length === count, 'Incomplete window.')
    reads += count
    return bars
  }
  const bounds = Array.from({ length: 24 }, (_, i) => solve(get(i, 60, 0, 1), step))
  const cache = []
  for (const res of [10, 1])
    for (let i = 0; i < 24; i++) {
      if (total(bounds).winner !== 'Unresolved') return { reads, ...total(bounds) }
      const { lo, hi, fork } = bounds[i]
      if (lo === hi) continue
      if (res === 10) cache[i] = get(i, 10, 0, 6)
      else {
        check(fork >= 0, 'Missing branch.')
        const fine = get(i, 1, fork * 10, 10)
        const parent = group(fine, 10)[0],
          old = cache[i][fork]
        check(
          ['t', 'o', 'l', 'h', 'c'].every((k) => parent[k] === old[k]),
          'Prices changed. Rebuild the index.',
        )
        cache[i].splice(fork, 1, ...fine)
      }
      bounds[i] = solve(cache[i], step)
    }
  return { reads, ...total(bounds) }
}
export function indexedDay(day) {
  check(day.length === 1440, 'Expected one day.')
  const index = new Map([1, 10, 60].map((width) => [width, group(day, width)]))
  return (hour, res, offset, count) => {
    const start = (hour * 60 + offset) / res
    return index.get(res).slice(start, start + count)
  }
}
