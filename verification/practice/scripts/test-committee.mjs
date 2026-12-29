import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import {
  example,
  publicCase,
  validateCase,
  settlement,
  allocation,
  outcomes,
  readFile,
} from '../public/myfinance/committee/model.mjs'
import { review, sample, maxBytes } from '../public/myfinance/committee/imports/check.mjs'

const draft = example(),
  tally = [1, 1]
const base = settlement(draft, tally, 1)
assert.deepEqual(base.amounts, [700000, 300000])
assert.equal(base.shortfall, 300000)
assert.equal(base.ending, 1088000)
assert.equal(base.baseline, 1080000)
assert.equal(base.delta, 8000)
const { priorities, proportional, full } = outcomes(draft, tally, 1)
assert.equal(priorities[1].delta, -4000)
assert.deepEqual(proportional.amounts, [538462, 461538])
assert.equal(proportional.delta, 1538)
assert.equal(full.blocked, true)
assert.equal(full.delta, null)
assert.equal(full.ending, null)
assert.equal(full.retained, draft.reserve)
assert.equal(settlement(draft, [1, 1], 2).retained, draft.reserve)
assert.equal(settlement(draft, [0, 0], 1).delta, 0)
assert.equal(settlement(draft, [2, 1], 3).retained, 300000)
assert.equal(settlement({ ...draft, reserve: 1, reserveBps: 5000 }, [0, 0], 1).ending, 2)
const small = structuredClone(draft)
small.policy = 'proportional'
small.reserve = 1
small.pitches[0].amount = small.pitches[1].amount
assert.deepEqual(allocation(small, tally, 1).amounts, [1, 0])
assert.deepEqual(allocation(small, tally, 1, [1, 0]).amounts, [1, 0])
const huge = {
  ...draft,
  reserve: 10000000000,
  pitches: Array.from({ length: 6 }, (_, i) => ({
    name: 'Pitch ' + i,
    amount: 10000000000 - i,
    bps: i % 2 ? 100000 : -10000,
  })),
}
const all = outcomes(
  huge,
  huge.pitches.map(() => 99),
  100,
)
assert.equal(all.priorities.length, 720)
assert.equal(new Set(all.priorities.map((p) => p.order.join())).size, 720)
for (const s of [...all.priorities, all.proportional, all.full]) {
  assert.equal(
    s.amounts.reduce((a, b) => a + b, s.retained),
    huge.reserve,
  )
  assert.ok(s.amounts.every((n, i) => Number.isSafeInteger(n) && n >= 0 && n <= huge.pitches[i].amount))
  if (!s.blocked) assert.ok(Number.isSafeInteger(s.ending) && s.ending >= 0 && s.ending <= huge.reserve * 11)
}
for (const override of [
  { policy: 'constructor' },
  { policy: '__proto__' },
  { title: '   ' },
  { title: 'a\nb' },
  { reserve: 0 },
  { reserve: 0.1 },
  { reserve: 10000000001 },
  { reserveBps: 100001 },
  { reserveBps: -10001 },
  { pitches: [draft.pitches[0], draft.pitches[0]] },
  { pitches: [null, null] },
]) {
  assert.throws(() => validateCase({ ...draft, ...override }))
}
for (const bad of [
  [[], 1],
  [[1, 1], 0],
  [[1, 1], 101],
  [[0, -1], 1],
  [[0, 2], 1],
  [[1, 1], 1, [1, 1]],
]) {
  assert.throws(() => allocation(draft, ...bad))
}
const publicDraft = publicCase({ ...draft, hostKey: 'never' })
assert.doesNotMatch(JSON.stringify(publicDraft), /bps|hostKey/i)
const snapshot = { format: 'myfinance.committee.v1', draft, closed: { yes: [1, 0], count: 1, at: 1 } }
assert.deepEqual(
  readFile(
    JSON.stringify({
      ...snapshot,
      hostKey: 'no',
      id: 'no',
      draft: { ...draft, voterKey: 'no' },
      closed: { ...snapshot.closed, ending: -1 },
    }),
  ),
  snapshot,
)
for (const bad of [
  'not json',
  ' '.repeat(16385),
  '{}',
  JSON.stringify({ ...snapshot, closed: { yes: tally, count: 0, at: 1 } }),
]) {
  assert.throws(() => readFile(bad))
}
console.log(
  'Meeting rules, 720 agenda orders, cent conservation, validation, redaction and snapshot replay passed.',
)

function permute(array) {
  if (!array.length) return [[]]
  return array.flatMap((el, i) => permute(array.filter((_, j) => i !== j)).map((rest) => [el, ...rest]))
}
const [header, ...entries] = sample().split('\n')
let wrong = 0
for (const order of permute(entries)) {
  const text = [header, ...order].join('\r\n')
  const [g] = review([text]).groups
  assert.equal(g.matches.length, 2)
  assert.equal(g.unresolved.length, 0)
  for (const [a, b] of g.matches) {
    const out = g.outgoing.find((l) => l.ref === a),
      inc = g.incoming.find((l) => l.ref === b)
    assert.equal(out.value / inc.value, 1.375)
  }
  if (g.outgoing[0].value / g.incoming[0].value !== 1.375) wrong++
  const [ambiguous] = review([text], true).groups
  assert.equal(ambiguous.matches.length, 0)
  assert.equal(ambiguous.unresolved.length, 4)
  assert.ok(ambiguous.select)
}
assert.equal(wrong, 12)
assert.equal(review([sample().replace('100.00 USD', '101.00 USD')]).groups[0].unresolved.length, 2)
assert.equal(review([sample().replace('Demo', 'Other')]).groups.length, 2)
assert.equal(review([sample().replace('10:00:05', '')]).skipped.length, 1)
assert.equal(review([sample() + '\n' + entries[0]]).groups[0].unresolved.length, 3)
const csv =
  '\uFEFFDate,Type,Currency,Amount,Comment\n2026-05-01,BUY,CAD,-0.10,"private,\n""a"""\n2026-05-03,SELL,CAD,0.1,test'
const other =
  'Type,Date,Currency,Comment,Amount\nBUY,2026-05-01,CAD,"private,\n""a""",-0.10\nBUY,2026-05-03,CAD,other,-0.10'
const findings = review([csv, other])
assert.deepEqual(findings.repeats, [['A2', 'B2']])
assert.deepEqual(findings.overlaps, [['A4', 'B4']])
assert.doesNotMatch(JSON.stringify(findings), /private|other/)
assert.equal(review([sample(), sample(true)]).repeats.length, 4)
for (const bad of [
  [],
  [csv, csv, csv],
  [' '.repeat(maxBytes + 1)],
  ['date,type\n1,2'],
  [csv + '"'],
  [csv.replace('Type', 'Date')],
  [csv.replace('2026-05-01', '2026-02-29')],
  [csv.replace('BUY,', '')],
  [csv + '\0'],
]) {
  assert.throws(() => review(bad))
}
console.log(
  'CSV overlap, quote, privacy, ambiguity and 24 FX permutations passed. Row-order pairing failed 12 of 24.',
)

const examples = ['a', 'b'].map((suffix) =>
  readFileSync(
    new URL('../public/myfinance/committee/imports/statement-' + suffix + '.csv', import.meta.url),
    'utf8',
  ),
)
const replay = review(examples)
assert.deepEqual(replay.sizes, [8, 6])
assert.deepEqual(replay.repeats, [
  ['A5', 'B2'],
  ['A6', 'B5'],
  ['A7', 'B4'],
  ['A8', 'B3'],
])
assert.deepEqual(replay.overlaps, [['A9', 'B6']])
assert.deepEqual(
  replay.groups.map((g) => g.matches.length),
  [2, 2],
)
console.log('Both downloadable sample statements verified.')

assert.throws(() => review([csv.replace('Comment', 'x'.repeat(129))]), /128 characters/)
const wideHeader = Array.from({ length: 40 }, (_, i) => i + 'a'.repeat(110)).join(',')
assert.throws(() => review([csv.replace('Comment', wideHeader)]), /4 KB/)
assert.equal(review([csv, csv.replace('Comment', 'Notes')]).repeats.length, 0)
assert.equal(review([csv, csv]).repeats.length, 2)
console.log('CSV header bounds and schema separation passed.')
