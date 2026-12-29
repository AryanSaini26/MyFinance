import assert from 'node:assert/strict'
import {
  attribution,
  cases,
  initial,
  next,
  path,
  readParams,
  replay,
  sizes,
} from '../public/myfinance/committee/pitch/model.mjs'
const a = replay(initial, 9500),
  b = replay(initial, 950)
assert.equal(attribution(a).find((p) => p.value < 0).tick, 12)
assert.deepEqual([a.from, a.to, a.qty, a.soldAt, a.bought], ['F', 'E', 85, 12, 41])
assert.deepEqual(
  [a.keep, a.instant, a.executed, a.edge, a.saleDelta, a.buyDelta, a.versus],
  [935, 4346, -2828, 3411, -3430, -3744, -3763],
)
assert.deepEqual([b.qty, b.soldAt, b.bought, b.versus], [8, 1, 4, 116])
assert.deepEqual(readParams('?case=3361&size=001'), { id: initial, size: 9500 })
assert.deepEqual(readParams('?case=123&size=4750'), { id: 123, size: 4750 })
assert.throws(() => path(0, 9500))
assert.throws(() => path(2, 9501))
const tested = new Set()
let id = initial
for (let n = 0; n < cases; n++) {
  const { i, j, t } = path(id, 9500)
  assert.notEqual(i, j)
  tested.add([i, j, t].join('/'))
  id = next(id)
}
assert.equal(id, initial)
assert.equal(tested.size, 3360)
function verifyLedger(r) {
  const cash = 1_000_000 - r.qty * r.old.bid
  let balance = cash,
    position = r.qty,
    bought = 0
  for (const f of r.fills) {
    assert.ok(f.tick > 0 && f.tick <= 30)
    if (f.side === 'sell') {
      position -= f.qty
      balance += f.qty * f.price
    } else {
      assert.equal(position, 0)
      assert.ok(f.tick > r.soldAt)
      bought += f.qty
      balance -= f.qty * f.price
    }
    assert.ok(balance >= 0 && position >= 0 && bought <= r.target)
  }
  assert.equal(position, 0)
  assert.equal(bought, r.bought)
  assert.equal(balance + bought * r.proposed - 1_000_000, r.executed)
  assert.equal(attribution(r).at(-1).value + r.quantityDelta, r.versus)
  assert.equal(r.edge + r.saleDelta + r.buyDelta + r.quantityDelta, r.versus)
}
const expected = [
  [410, 314],
  [257, 154],
  [104, 9],
]
for (const [index, size] of sizes.entries()) {
  let flips = 0,
    depthFlips = 0
  for (let i = 1; i <= cases; i++) {
    const r = replay(i, size),
      deep = replay(i, size, true)
    verifyLedger(r)
    verifyLedger(deep)
    assert.equal(deep.soldAt, 1)
    if (r.edge * r.versus < 0) flips++
    if (deep.versus * r.versus < 0) depthFlips++
  }
  assert.deepEqual([flips, depthFlips], expected[index])
}
console.log('Pitch review verified 3,360 cases at three sizes and two depths')
