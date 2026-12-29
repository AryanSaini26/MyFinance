import { account, quote, submit, totals } from '../../../terminal/engine.mjs'
import { synthetic } from '../../../terminal/ticks.mjs'

export const sizes = [9500, 4750, 950]
export const cases = 60 * 8 * 7
export const initial = 96
export const next = (id) => ((id - 1 + 977) % cases) + 1 // coprime stride visits every case
const letter = (i) => String.fromCharCode(65 + i)
export function readParams(search) {
  const p = new URLSearchParams(search)
  const id = p.get('case')
  const size = p.get('size')
  return {
    id: /^[1-9]\d{0,3}$/.test(id) && Number(id) <= cases ? Number(id) : initial,
    size: sizes.find((s) => String(s) === size) ?? sizes[0],
  }
}
export function path(id, size) {
  if (!Number.isInteger(id) || id < 1 || id > cases || !sizes.includes(size))
    throw Error('Invalid paper case')
  const offset = id - 1
  const i = Math.floor(offset / 7) % 8,
    k = offset % 7,
    j = k >= i ? k + 1 : k
  const t = 320 + 30 * Math.floor(offset / 56)
  const old = synthetic(t, i),
    idea = synthetic(t, j)
  const closing = synthetic(t + 30, i).bid,
    proposed = synthetic(t + 30, j).bid
  const qty = Math.floor((size * 100) / old.bid),
    target = Math.floor((size * 100) / idea.ask)
  const keep = qty * (closing - old.bid),
    instant = target * (proposed - idea.ask)
  return {
    id,
    size,
    t,
    i,
    j,
    from: letter(i),
    to: letter(j),
    old,
    idea,
    closing,
    proposed,
    qty,
    target,
    keep,
    instant,
  }
}
// Keep the same quotes, bid/ask spread and order timing in both execution paths.
// Infinite depth changes only the available shares on each side.
export function replay(id, size, deep = false) {
  const p = path(id, size)
  const { old, idea, qty, target, t, i, j, proposed } = p
  const start = 1_000_000 // USD cents
  const a = account('mock', start)
  a.positions[old.symbol] = { qty, cost: qty * old.bid, realized: 0 }
  a.cash -= qty * old.bid
  quote(a, old)
  quote(a, idea)
  const sale = submit(a, { side: 'sell', kind: 'market', symbol: old.symbol, qty }, old.time)
  let soldAt = 0
  for (let step = 1; step <= 30; step++) {
    for (const series of [i, j]) {
      const q = synthetic(t + step, series)
      if (deep) q.bids = q.asks = 10000
      if (!quote(a, q)) throw Error('Invalid quote')
    }
    if (a.cash < 0) throw Error('Negative balance')
    if (sale.status === 'filled' && !soldAt) {
      soldAt = step
      const q = a.quotes[idea.symbol]
      submit(
        a,
        {
          side: 'buy',
          kind: 'market',
          symbol: idea.symbol,
          qty: Math.min(target, Math.floor(a.cash / q.ask)),
        },
        q.time,
      )
    }
  }
  if (!soldAt) throw Error('Incomplete sale')
  const bought = a.positions[idea.symbol]?.qty ?? 0
  const fills = a.fills.map(({ side, qty, time, price }) => ({
    side,
    qty,
    tick: (time - old.time) / 1000,
    price,
    effect: qty * (side === 'sell' ? price - old.bid : idea.ask - price),
  }))
  const cost = (side) => fills.filter((f) => f.side === side).reduce((sum, f) => sum + f.effect, 0)
  const saleDelta = cost('sell'),
    buyDelta = cost('buy')
  const quantityDelta = (bought - target) * (proposed - idea.ask)
  const executed = totals(a).equity - start
  if (executed !== p.instant + saleDelta + buyDelta + quantityDelta) throw Error('Fill mismatch')
  return {
    ...p,
    soldAt,
    bought,
    fills,
    saleDelta,
    buyDelta,
    quantityDelta,
    executed,
    edge: p.instant - p.keep,
    versus: executed - p.keep,
  }
}

// Attribute the fixed closing difference one fill at a time. This is a bridge
// from the first estimate to realized execution, not mark-to-market returns.
export function attribution(result) {
  let value = result.edge
  const changes = result.fills.map((f) => ({ tick: f.tick, value: (value += f.effect) }))
  return [{ tick: 0, value: result.edge }, ...changes]
}
