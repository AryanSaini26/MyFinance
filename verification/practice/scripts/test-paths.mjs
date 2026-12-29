import assert from 'node:assert/strict'
import {
  analyzeDay,
  group,
  indexedDay,
  parseBars,
  sampleCSV,
  selective,
} from '../public/myfinance/committee/pitch/paths.mjs'
import { statement, compare } from '../public/myfinance/committee/month/receipts/statement.mjs'
import { review, facts } from '../public/myfinance/committee/month/receipts/model.mjs'
const csv = sampleCSV(),
  rows = parseBars(csv)
assert.equal(rows.length, 1440)
const exact = rows.map(({ t }, i) => {
  const start = 10000000000000n, end = 10010000000001n
  return { t, o: i ? end : start, h: end, l: i ? end : start, c: end }
})
const tiny = analyzeDay(exact).totals.minute
assert.equal(tiny.winner, 'A')
assert.ok(tiny.min > 0 && tiny.min < 1e-8)
const day = analyzeDay(rows)
assert.deepEqual(day.totals.sweeps, { winner: 'A', min: 20, max: 20 })
assert.deepEqual(day.totals.hour, { winner: 'Unresolved', min: -40, max: 20 })
assert.deepEqual(day.totals.minute, { winner: 'B', min: -10, max: -10 })
assert.equal(day.hours[17].reversed, true)
assert.equal(day.hours[6].reversed, false)
assert.equal(selective(indexedDay(rows)).reads, 56)
assert.throws(() => parseBars(csv.replace('00:01:00', '00:02:00')), /Missing/)
assert.throws(() => parseBars(csv.replace('100,100,100,100', '100,99,90,101')), /high/)
assert.throws(() => parseBars(csv.replace('100,100,100,100', '100,,100,100')), /decimal/)
assert.throws(() => parseBars(csv.replace('time', 'symbol')), /time/)
assert.throws(() => parseBars(csv.split('\n').slice(0, -1).join('\n')), /complete/)
assert.throws(() => analyzeDay(rows, 0))
assert.throws(() => group(rows, 11))
const index = indexedDay(rows)
assert.throws(
  () => selective((i, r, s, n) => index(i, r, s, n).map((b) => (r === 1 ? { ...b, h: b.h + 100n } : b))),
  /changed/,
)
const unresolved = rows.map((b) => ({ ...b, o: 10000n, h: 10025n, l: 9975n, c: 10000n }))
assert.equal(analyzeDay(unresolved).totals.minute.winner, 'Unresolved')
let seed = 153
const rnd = () => BigInt((seed = (seed * 16807) % 2147483647) % 19)
for (let k = 0; k < 16; k++) {
  let close = 10000n
  const p = rows.map(({ t }) => {
    const o = close
    close = o + rnd() - 9n
    return {
      t,
      o,
      h: (o > close ? o : close) + rnd() / 3n,
      l: (o < close ? o : close) - rnd() / 3n,
      c: close,
    }
  })
  for (const step of [5, 10, 20]) {
    const { hours, totals } = analyzeDay(p, step)
    assert.equal(selective(indexedDay(p), step).winner, totals.minute.winner)
    for (const { hour, ten, minute } of hours) {
      assert.ok(
        hour.min <= ten.min && ten.min <= minute.min && hour.max >= ten.max && ten.max >= minute.max,
      )
    }
  }
}
const shared = [{ key: 'rule', value: 'half' }, facts[0]]
assert.equal(review(shared).possible.length, 141)
assert.equal(review([...shared, { key: 'Jan', value: '=' }]).possible.length, 51)
assert.equal(review([{ key: 'rule', value: 'unsupported' }]).possible, undefined)
const text =
  'ref,debit_date,cad,posted_date,status,effective_date,rule,child_a,child_b\nA1,2026-01-01,1,2026-01-02,posted,2026-01-01,half,0.50,0.50'
const current = statement(text)
assert.equal(compare(current, statement(text.replace(',1,', ',1.00,'))).changes.length, 0)
assert.equal(compare(current, current).changes.length, 0)
for (const change of [
  text.replace('half', 'other'),
  text.replace(',posted,', ',pending,'),
  text.replace(',posted,', ',transfer,'),
  text.replace('01-01,half', '01-03,half'),
  text.replace('0.50,0.50', '0,1'),
  text.replace('0.50,0.50', '0.50,'),
]) {
  const r = compare(current, statement(change))
  assert.equal(r.open, 1)
  assert.equal(r.changes.length, 1)
}
assert.throws(() => statement(text + '\n' + text.split('\n')[1]))
assert.throws(() => statement(text.replace('01-02', '02-31')))
assert.throws(() => statement(text.replace('A1', '<b>')))
assert.throws(() => statement(text.replace('0.50', '0.500')))
console.log('Exit paths, selective refinement, statement revisions and split controls passed')
