import assert from 'node:assert/strict'
import { facts, months, review, revise } from '../public/myfinance/committee/month/receipts/model.mjs'

const journal = facts.reduce(revise, [])
assert.deepEqual(
  [0, 1, 3, 5].map((n) => review(journal, n).possible.length),
  [64, 20, 6, 1],
)
assert.deepEqual(review(journal).possible, ['AAABBB'])
assert.equal(revise(journal, facts.at(-1)), journal)
assert.equal(review(revise(journal, { key: 'Jan', value: 'unknown' })).possible.length, 3)
assert.equal(review(revise(journal, { key: 'Jan', value: 'B' })).compatible, 0)
assert.equal(review(revise(journal, { key: 'Jun', value: 'A' })).possible.length, 0)
for (const value of ['pending', 'transfer', 'other']) {
  const result = review(revise(journal, { key: 'period', value }))
  assert.ok(result.question && !result.possible)
}
assert.equal(review([{ key: 'scope', value: 'single' }]).compatible, 32)
assert.equal(review([{ key: 'scope', value: 'missing' }]).compatible, null)
assert.throws(() => revise([], { key: 'Dec', value: 'A' }))
assert.throws(() => review(journal, 7))
// Enumerate all partial receipts and both confirmation states, using a separate
// recursive assignment generator as reference for the bitmask implementation.
function complete(prefix, receipts, equal) {
  if (prefix.length === 6) return !equal || prefix.split('A').length === 4 ? [prefix] : []
  const r = receipts[prefix.length]
  return (r === 'unknown' ? ['A', 'B'] : [r]).flatMap((v) => complete(prefix + v, receipts, equal))
}
for (let n = 0; n < 3 ** 6; n++) {
  const entries = months.map((key, i) => ({
    key,
    value: ['unknown', 'A', 'B'][Math.floor(n / 3 ** i) % 3],
  }))
  for (const equal of [false, true]) {
    const { possible, ask, witnesses } = review(equal ? [facts[0], ...entries] : entries)
    assert.deepEqual(
      [...possible].sort(),
      complete(
        '',
        entries.map((e) => e.value),
        equal,
      ),
    )
    if (ask) {
      const index = months.indexOf(ask)
      assert.notEqual(witnesses[0][index], witnesses[1][index])
    }
  }
}
console.log('Checked 1,458 receipt states, corrections and earlier versions')
