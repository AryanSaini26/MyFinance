import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { example } from '../public/myfinance/committee/month/example.mjs'
import {
  append,
  display,
  load,
  save,
  summary,
  outstanding,
  reconcile,
} from '../public/myfinance/committee/month/ledger.mjs'

const [op, act, cl] = example
for (const [i, f] of ['opening', 'activity', 'closing'].entries())
  assert.equal(
    readFileSync(new URL('../public/myfinance/committee/month/' + f + '.csv', import.meta.url), 'utf8'),
    example[i],
  )
const first = append([], example)
const row = (history, key) => history.at(-1).results.find((x) => x.key === key)
assert.equal(row(first, 'RAIL/CAD').delta, -200000000n)
assert.equal(row(first, 'RAIL/CAD').changes.length, 0)
assert.equal(display(row(first, 'COAST/USD').expected), '5.25')
assert.equal(row(first, '/CAD').expected, 299650n)
assert.equal(row(first, '/USD').expected, 37500n)
const corrected = cl.replace('CAD,18', 'CAD,20')
const second = append(first, [op, act, corrected], 'revise')
assert.equal(row(second, 'RAIL/CAD').change, 'Resolved')
const dividend = '2026-10-29,Demo,Dividend,,COAST,USD,,6.40\n'
const third = append(second, [op, act + dividend, corrected], 'revise')
assert.equal(row(third, '/USD').change, 'Reopened')
assert.equal(row(third, '/USD').delta, -640n)
assert.equal(row(third, 'COAST/USD').change, 'Unchanged')
assert.equal(row(third, '/CAD').change, 'Unchanged')
const sound = append(third, [op, act + dividend, corrected.replace('375.00', '381.40')], 'revise')
assert.equal(row(sound, '/USD').change, 'Resolved')
const quiet = act.split('\n')[0] + '\n2026-11-30,Demo,NoActivity,,,CAD,,0'
const next = [corrected, quiet, corrected.replaceAll('10-31', '11-30')]
const fourth = append(third, next, 'next')
assert.equal(outstanding(fourth).length, 1)
assert.equal(outstanding(fourth)[0].row.key, '/USD')
assert.equal(
  fourth.at(-1).results.every((r) => r.state === 'Agrees'),
  true,
)
assert.throws(() => append(first, next, 'next'), /Carry/)
assert.throws(() => append(fourth, next, 'revise2'))
assert.throws(() => append(fourth, next, 'next'))
assert.deepEqual(load(save(fourth)), fourth)
assert.throws(() => append(first, [op.replace('20,', '21,'), act, corrected], 'revise'))
assert.throws(() =>
  load(JSON.stringify({ format: JSON.parse(save(first)).format, entries: [{ files: example }] })),
)
const edited = JSON.parse(save(fourth))
edited.entries[0].total = 70000
assert.deepEqual(load(JSON.stringify(edited)), fourth)
for (const bad of [null, '[]', '{}', '{', JSON.stringify({ ...edited, entries: [{ files: [] }] })])
  assert.throws(() => load(bad))
assert.doesNotMatch(summary(fourth), /Demo|COAST|RAIL|account_id/)
assert.match(summary(fourth), /USD.*Reopened/)
assert.match(summary(fourth), /Opening 2 · Activity none · Closing 2/)
const gap = append([], [op, act, cl.replace('2026-10-31,Demo,RAIL,CAD,18,', '')])
assert.equal(row(gap, 'RAIL/CAD').state, 'Missing evidence')
assert.equal(row(gap, 'RAIL/CAD').delta, undefined)
assert.equal(row(append([], [op, act, cl.replace('CAD,18', 'CAD,0')]), 'RAIL/CAD').delta, -2000000000n)
const repeated = append([], [op, act + dividend + dividend, corrected.replace('375.00', '387.80')])
assert.equal(row(repeated, '/USD').delta, 0n)
assert.equal(row(repeated, '/USD').state, 'Possible repeat')
assert.equal(row(repeated, '/USD').changes.length, 3)
for (const bad of [
  [op, act.replace('Demo', 'Other'), cl],
  [op, act.replace('10-03', '11-03'), cl],
  [op, act.replace('10-03', '02-30'), cl],
  [op, act.replace('125.00', '125.001'), cl],
  [op, act.replace('1.25', '1.000000001'), cl],
  [op, act.replace('1.25', '1e5'), cl],
  [op, act.replace('-125.00', '125'), cl],
  [op, act.replace('Trade', 'Split'), cl],
  [op, act.replace('USD', 'EUR'), cl],
  [op, act.replace('COAST', '<svg>'), cl],
  [op, act.replace('transaction_date', 'symbol'), cl],
  [op, act + '2026-10-31,Demo,NoActivity,,,CAD,,0', cl],
  [op, act, cl.replaceAll('10-31', '11-30')],
  [op, act, cl + cl.split('\n')[1]],
  [op, 'x'.repeat(512001), cl],
])
  assert.throws(() => reconcile(bad))
const fraction = append([], [op, act.replace('1.25', '1.00000001'), cl.replace('5.25', '5.00000001')])
assert.equal(display(row(fraction, 'COAST/USD').expected), '5.00000001')
assert.deepEqual(reconcile([op, act.replace('transaction_date', 'effective_date'), cl]), reconcile(example))
console.log(
  'Monthly review passed. Evidence, independent cash, unknowns, corrections, privacy and continuation.',
)
