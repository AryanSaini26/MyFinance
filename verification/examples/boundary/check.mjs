import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parseBank } from '../../practice/public/myfinance/bank-file.mjs'
import { reviewPostings } from '../../practice/public/myfinance/posting-window.mjs'

const load = name => parseBank(readFileSync(new URL(name, import.meta.url), 'utf8')).entries
const statement = load('statement.csv')
const ledger = load('ledger.csv')
assert.equal(statement.length, 51)
assert.equal(ledger.length, 50)
assert.equal(statement[49].amount, -1250)
assert.equal(statement[50].amount, -1250)
for (const order of [statement, [...statement].reverse()]) {
  const { inspect } = reviewPostings(order, ledger, 3)
  for (const row of statement.slice(49)) {
    assert.deepEqual(inspect('statement', row.line), { possible: [51], canBeUnpaired: true })
  }
  assert.deepEqual(inspect('ledger', 51), { possible: [51, 52], canBeUnpaired: false })
  for (const row of statement.slice(0,49)) {
    assert.deepEqual(inspect('statement', row.line), { possible: [row.line], canBeUnpaired: false })
  }
}
const prefix = reviewPostings(statement.slice(0, 50), ledger, 3)
assert.deepEqual(prefix.inspect('statement', 51), { possible: [51], canBeUnpaired: false })
console.log('First 50 alone: 50 fixed pairs. All 51: 49 fixed pairs and two competing lines. Both orders checked.')
