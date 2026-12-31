import assert from 'node:assert/strict'
import { postingWindow, reviewPostings } from '../public/myfinance/posting-window.mjs'
const date = (day) => new Date(Date.UTC(2026, 0, day + 1)).toISOString().slice(0, 10)
const rows = (ds) => ds.map((d, i) => ({ line: i + 2, day: date(d), amount: -500 }))
const exact = (a, b, d) => {
  let best = -1,
    all
  const union = new Set(), free = [new Set(), new Set()]
  const taken = new Set(),
    pairs = []
  function visit(i) {
    if (i === a.length) {
      if (pairs.length > best) {
        best = pairs.length
        all = new Set(pairs)
        union.clear()
        for (const set of free) set.clear()
      } else if (pairs.length === best) for (const p of all) if (!pairs.includes(p)) all.delete(p)
      if (pairs.length === best) {
        for (const pair of pairs) union.add(pair)
        for (let k = 0; k < a.length; k++)
          if (!pairs.some((pair) => pair.startsWith(k + 2 + '/'))) free[0].add(k + 2)
        for (let k = 0; k < b.length; k++) if (!taken.has(k)) free[1].add(k + 2)
      }
      return
    }
    visit(i + 1)
    for (let j = 0; j < b.length; j++)
      if (Math.abs(a[i] - b[j]) <= d && !taken.has(j)) {
        taken.add(j)
        pairs.push([i + 2, j + 2].join('/'))
        visit(i + 1)
        pairs.pop()
        taken.delete(j)
      }
  }
  visit(0)
  const { result: r, inspect } = reviewPostings(rows(a), rows(b), d)
  for (const [s, group] of [a, b].entries()) {
    for (let i = 2; i < group.length + 2; i++) {
      const possible = []
      for (let j = 2; j < (s ? a : b).length + 2; j++)
        if (union.has((s ? [j, i] : [i, j]).join('/'))) possible.push(j)
      assert.deepEqual(inspect(s ? 'ledger' : 'statement', i), {
        possible, canBeUnpaired: free[s].has(i),
      })
    }
  }
  assert.equal(r.matched, best)
  const certificate = (w, x, y) => {
    if (x.length === best) return assert.equal(w, null)
    const eligible = y.flatMap((day, i) =>
      w.rows.some((l) => Math.abs(day - x[l - 2]) <= d) ? [i + 2] : [],
    )
    assert.deepEqual(w.eligible, eligible)
    assert.equal(w.missing, x.length - best)
    assert.equal(w.rows.length - w.eligible.length, w.missing)
  }
  certificate(r.shortages.statement, a, b)
  certificate(r.shortages.ledger, b, a)
  assert.equal(
    r.minimumDays !== null && r.minimumDays <= d,
    a.length === b.length && best === a.length,
  )
  assert.deepEqual(
    new Set(r.matches.filter((x) => x.forced).map((x) => x.statement + '/' + x.ledger)),
    all,
  )
  assert.equal(r.ledger.length, b.length - best)
  assert.equal(r.statement.length, a.length - best)
}
let groups = [[]]
for (let n = 1; n <= 4; n++) {
  for (const a of groups.filter((g) => g.length === n - 1))
    for (let i = a.at(-1) ?? 0; i < 5; i++) groups.push([...a, i])
}
for (const a of groups) for (const b of groups) for (const d of [0, 1, 2, 3]) exact(a, b, d)
let t = rows(Array(5000).fill(0))
const many = postingWindow(t, t, 7)
assert.equal(many.matched, 5000)
assert.equal(many.forced, 0)
const inspect = reviewPostings(t, t, 7).inspect
assert.deepEqual(inspect('ledger', 2), { possible: t.map((row) => row.line), canBeUnpaired: false })
assert.throws(() => inspect('ledger', 1))
assert.throws(() => inspect('other', 2))
assert.throws(() => postingWindow([{ ...t[0], day: '2026-02-31' }], [], 2))
const span = rows(Array.from({ length: 5000 }, (_, i) => i))
assert.equal(postingWindow(span, span, 7).forced, 0)
assert.equal(postingWindow(span, span, 0).forced, 5000)
assert.throws(() => postingWindow([], [], 8))
assert.throws(() => postingWindow([...span, ...t], t, 0))
const signed = rows([0, 1, 2])
signed[1].amount = 500
assert.deepEqual(reviewPostings(signed, rows([0, 1, 2]), 7).inspect('statement', 3),
  { possible: [], canBeUnpaired: true })
assert.equal(postingWindow(signed, rows([0, 1, 2]), 0).matched, 2)
assert.equal(postingWindow(signed, rows([0, 1, 2]), 7).minimumDays, null)
assert.equal(postingWindow(rows([4, 5, 9]), rows([4, 8, 9]), 2).minimumDays, 3)
assert.equal(postingWindow(rows([1]), rows([13]), 7).minimumDays, 12)
console.log(
  groups.length ** 2 * 4,
  'exhaustive maximum matching and mandatory pair comparisons passed, plus 5,000-row stress checks',
)
