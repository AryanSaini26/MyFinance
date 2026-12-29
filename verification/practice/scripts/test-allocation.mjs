import assert from 'node:assert/strict'
import { example, parseCash, readCase, replay } from '../public/myfinance/committee/replay/allocation.mjs'

const r = replay(example())
assert.deepEqual(
  [r.sale.total, r.first.total, r.last.total, r.low.total, r.high.total, r.count],
  [240000, 280000, 220000, 220000, 280000, 2],
)
assert.equal(r.first.rows[1].gap, 100000)
assert.deepEqual([r.last.rows[0].reserved, r.last.rows[0].spendable], [100000, 0])
assert.equal(parseCash('1.01'), 101)
for (const invalid of ['', '1e6', '1.001', '-1', '100000000.01', 'NaN'])
  assert.throws(() => parseCash(invalid))
for (const bad of [
  { held: -1 },
  { proceeds: 0 },
  { initial: 0 },
  { orders: [null, null] },
  { orders: example().orders.reverse() },
  { orders: Array(4).fill(example().orders[0]) },
])
  assert.throws(() => readCase({ ...example(), ...bad }))
const late = example()
late.orders[1].inflow = 100000
assert.equal(replay(late).count, 1)
assert.equal(replay(late).last.rows[0].reserved, 0)
const changed = example()
changed.held = 0
changed.orders[0].end = 0
assert.deepEqual(replay(changed).last.rows, r.last.rows)
assert.deepEqual(replay(changed).first.rows, r.first.rows)
const none = example()
none.initial = 0
none.proceeds = 200000
assert.equal(replay(none).count, 1)
assert.equal(replay(none).first.mask, 0)

// Independent forward/backward greedy oracle: accept only if the cash on
// every date survives. Enumerate all subsets of each small agenda.
let seed = 3709
function rand(n) {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return seed % n
}
for (let x = 0; x < 300; x++) {
  const input = {
    initial: rand(100),
    proceeds: 800,
    held: rand(1000),
    orders: Array.from({ length: 2 + rand(6) }, (_, i) => ({
      name: String(i),
      date: '2026-02-0' + (i + 1),
      cost: 1 + rand(104),
      inflow: rand(68),
      end: rand(175),
    })),
  }
  const a = replay(input),
    plans = new Map()
  function visit(i, held, cash, total) {
    if (i === input.orders.length) {
      plans.set(held, total + cash)
      return
    }
    const o = input.orders[i]
    cash += o.inflow
    visit(i + 1, held, cash, total)
    if (cash >= o.cost) visit(i + 1, held + 2 ** i, cash - o.cost, total + o.end)
  }
  visit(0, 0, input.initial, input.held)
  const allowed = [...plans.keys()].filter((m) => ![...plans.keys()].some((n) => n !== m && (n & m) === m))
  const totals = allowed.map((m) => plans.get(m))
  assert.deepEqual(
    [a.count, a.low.total, a.high.total],
    [allowed.length, Math.min(...totals), Math.max(...totals)],
  )
  const reverse = (m) =>
    parseInt(m.toString(2).padStart(input.orders.length, '0').split('').reverse().join(''), 2)
  assert.equal(a.last.mask, Math.max(...allowed))
  assert.equal(reverse(a.first.mask), Math.max(...allowed.map(reverse)))
  for (const plan of [a.low, a.high, a.first, a.last]) {
    assert.equal(plan.total, plans.get(plan.mask))
    assert.ok(
      plan.rows.every(
        (row) => row.spendable >= 0 && row.gap >= 0 && row.reserved >= 0 && row.funded === (row.gap === 0),
      ),
    )
  }
}
console.log(
  '300 deterministic calendars matched exhaustive reference, including dated cash, future commitments and both priorities.',
)

import { readLedger, sampleLedger, assess } from '../public/myfinance/committee/replay/snapshots.mjs'
const rows = readLedger(sampleLedger),
  friday = '2026-10-09'
const state = (r, day) => assess(r, friday, '2026-10-' + day)
assert.equal(state(rows, 12).total, 400000)
assert.equal(state(rows, 12).b.stale, true)
assert.equal(state(rows, 12).transfers[0].credit, null)
assert.equal(state(rows, 13).transfers[0].credit, '2026-10-12')
assert.equal(state(rows, 14).transfers[0].credit, null)
assert.equal(state(rows, 14).total, 400000)
assert.equal(assess(rows, '2026-10-12', '2026-10-14').total, 600000)
const plus = (s) => readLedger(sampleLedger + '\n' + s)
assert.equal(state(plus('credit2,2026-10-13,2026-10-12,B,in,2000,T014'), 13).transfers[0].credit, null)
assert.equal(state(plus('other,2026-10-13,2026-10-09,A,balance,10,'), 13).total, null)
assert.equal(state(plus('withdraw,2026-10-13,2026-10-09,A,void,0,'), 13).transfers.length, 0)
assert.deepEqual(plus(sampleLedger.split('\n').at(-1)), rows)
assert.throws(() => plus('credit,2026-10-12,2026-10-12,B,in,1000,'))
assert.throws(() => plus('bad,2026-02-29,2026-02-28,B,in,2000,'))
const splitRows = readLedger(
  sampleLedger.split('\n').slice(0, 6).join('\n') +
    '\npart-a,2026-10-12,2026-10-12,B,in,1200,T014\npart-b,2026-10-12,2026-10-12,B,in,800,T014',
)
const possibleSplit = state(splitRows, 12).transfers[0]
assert.equal(possibleSplit.credit, null)
assert.deepEqual(
  possibleSplit.alternatives.map((pair) => pair.map((row) => row.value)),
  [[120000, 80000]],
)
const ambiguous = state(plus('credit2,2026-10-13,2026-10-12,B,in,2000,T014'), 13).transfers[0]
assert.equal(ambiguous.alternatives.length, 2)
assert.equal(state(rows, 13).transfers[0].alternatives.length, 0)
const revisions = rows.slice(-4)
let steps = 0
function permute(remaining, seen = []) {
  for (const row of remaining) {
    const next = seen.concat(row)
    const latest = Array.from(
      new Map([...next].sort((a, b) => a.observed.localeCompare(b.observed)).map((e) => [e.id, e])).values(),
    )
    assert.deepEqual(state(rows.slice(0, -4).concat(next), 14), state(rows.slice(0, -4).concat(latest), 14))
    steps++
    permute(
      remaining.filter((e) => e !== row),
      next,
    )
  }
}
permute(revisions)
assert.equal(steps, 64)
console.log('24 correction orders and all distinct arrival prefixes agree with full replay.')
