import assert from 'node:assert/strict'
import { createInterface } from 'node:readline'
import { audit, readBook } from '../public/myfinance/committee/pitch/volume.mjs'
import { tape } from '../public/myfinance/committee/pitch/tape.mjs'
const fixture = (volume, size) => ({
  format: 'myfinance.volume.v1',
  volume,
  orders: [0, 10, 20].map((start, i) => ({
    id: String(i),
    start,
    end: start + 30,
    lots: size,
  })),
})
const example = fixture(tape.volume, 10000)
const result = audit(example)
assert.equal(result.missing, 1365)
assert.equal(result.equalSize, 9317)
assert.deepEqual(result.shortage.ids, ['0', '1'])
assert.equal(result.independent, 3)
assert.equal(audit(fixture(tape.volume, 9317)).missing, 0)
assert.equal(audit(fixture(tape.volume, 9318)).missing, 1)
for (const bad of [
  {},
  null,
  { volume: [] },
  { orders: [null] },
  { orders: [] },
  { orders: example.orders.concat(example.orders) },
  { volume: Array(60).fill(-1) },
])
  assert.throws(() =>
    audit(
      bad
        ? {
            ...example,
            ...bad,
            format: bad.format ?? (Object.keys(bad).length ? example.format : null),
          }
        : bad,
    ),
  )
for (const v of [{ id: '<a>' }, { start: 0.2 }, { end: 61 }, { lots: 0 }, { lots: 1e10 }])
  assert.throws(() => audit({ ...example, orders: [{ ...example.orders[0], ...v }] }))
assert.throws(() => readBook('a'.repeat(65537)))
assert.throws(() => audit(example, 0))
assert.throws(() => audit(example, 101))
let seed = 87
function random(n) {
  seed = (seed * 16807) % 2147483647
  return seed % n
}
for (let t = 0; t < 1250; t++) {
  const orders = Array.from({ length: 1 + random(7) }, (_, i) => {
    const start = random(9)
    return {
      id: 'o' + i,
      start,
      end: start + 1 + random(10 - start),
      lots: 1 + random(15),
    }
  })
  const volume = Array.from({ length: 60 }, () => random(14))
  const r = audit({ ...example, orders, volume }, [25, 50, 100][t % 3])
  let missing = 0,
    size = Math.min(...orders.map((o) => o.lots))
  for (let mask = 1; mask < 2 ** orders.length; mask++) {
    const subset = orders.filter((_, i) => (mask >> i) & 1)
    const q = r.capacity.reduce(
      (s, x, i) => s + (subset.some((o) => o.start <= i && i < o.end) ? x : 0),
      0,
    )
    missing = Math.max(missing, subset.reduce((s, o) => s + o.lots, 0) - q)
    size = Math.min(size, Math.floor(q / subset.length))
  }
  assert.equal(r.missing, missing)
  assert.equal(r.equalSize, size)
  const available = [...r.capacity],
    demand = new Map(orders.map((o) => [o.id, o.lots]))
  for (const x of r.transfers) {
    const o = orders.find((o) => o.id === x.id)
    assert(x.second >= o.start && x.second < o.end && x.lots > 0)
    assert((available[x.second] -= x.lots) >= 0)
    demand.set(o.id, demand.get(o.id) - x.lots)
    assert(demand.get(o.id) >= 0)
  }
  assert.equal(
    [...demand.values()].reduce((x, y) => x + y),
    missing,
  )
  if (missing) assert.equal(r.shortage.required - r.shortage.available, missing)
  else assert.equal(r.shortage, null)
}
console.log('1,250 seeded books passed every subset and allocation check')
if (process.argv.includes('--verify')) {
  let n = 0
  for await (const line of createInterface({ input: process.stdin })) {
    const [volume, size, alone, missing] = JSON.parse(line)
    const r = audit(fixture(volume, size))
    assert.equal(r.missing, missing)
    assert.equal(r.independent === 3, alone)
    n++
  }
  assert.equal(n, 7195)
  console.log(n, 'historical cases agree with independent oracle')
}
