import { insist, dateValue, parseCash } from './allocation.mjs'
// Each row is a revision of an observation. IDs are stable across corrections.
// Amounts are unsigned CAD magnitudes. Direction is expressed by the kind.
export const sampleLedger = `id,seen,effective,account,kind,amount,reference
open-a,2026-10-08,2026-10-08,A,balance,5000,
open-b,2026-10-08,2026-10-08,B,balance,1000,
new-a,2026-10-09,2026-10-09,A,balance,3000,
withdraw,2026-10-09,2026-10-09,A,out,2000,T014
new-b,2026-10-12,2026-10-12,B,balance,3000,
credit,2026-10-12,2026-10-12,B,in,2000,
credit,2026-10-13,2026-10-12,B,in,2000,T014
credit,2026-10-14,2026-10-12,B,external,2000,PAYROLL`
export function readLedger(text) {
  insist(typeof text === 'string' && text.length <= 262144, 'Limit the file to 256 KB.')
  const [header, ...lines] = text
    .replace(/^\uFEFF/, '')
    .trim()
    .split(/\r?\n/)
  insist(
    header === sampleLedger.split('\n')[0] && lines.length > 0 && lines.length <= 1000,
    'Use the template header and 1 to 1,000 records.',
  )
  const seen = new Map()
  for (const [i, line] of lines.entries()) {
    const cols = line.split(','),
      [id, observed, day, account, kind, amount, ref] = cols
    insist(
      cols.length === 7 &&
        /^[\w-]{1,40}$/.test(id) &&
        /^[\w-]{0,40}$/.test(ref) &&
        ['A', 'B'].includes(account) &&
        ['balance', 'out', 'in', 'external', 'void'].includes(kind),
      'Check the template fields on row ' + (i + 2) + '.',
    )
    insist(dateValue(observed) >= dateValue(day), 'The observation must follow or match the effective day.')
    const value = parseCash(amount)
    insist(kind === 'balance' || kind === 'void' || value > 0, 'Money movements must have a positive amount.')
    const record = { id, observed, day, account, kind, value, ref }
    const key = id + '/' + observed
    insist(
      !seen.has(key) || JSON.stringify(record) === JSON.stringify(seen.get(key)),
      'Two different records share an ID and observation day. Use a later day for corrections.',
    )
    seen.set(key, record)
  }
  return [...seen.values()].sort((a, b) => a.observed.localeCompare(b.observed) || a.id.localeCompare(b.id))
}
export function assess(entries, asOf, knownBy) {
  dateValue(asOf)
  dateValue(knownBy)
  const current = new Map()
  for (const e of entries) {
    if (e.observed <= knownBy && (!current.has(e.id) || current.get(e.id).observed < e.observed))
      current.set(e.id, e)
  }
  const rows = [...current.values()].filter((e) => e.kind !== 'void')
  function balance(account) {
    const matches = rows
      .filter((e) => e.account === account && e.kind === 'balance' && e.day <= asOf)
      .sort((a, b) => b.day.localeCompare(a.day))
    const first = matches[0]
    if (!first || matches.some((e) => e.day === first.day && e.value !== first.value)) return null
    return { day: first.day, value: first.value, stale: first.day < asOf }
  }
  const a = balance('A'),
    b = balance('B')
  const movements = rows.filter((e) => e.kind !== 'balance')
  const transfers = movements
    .filter((e) => e.kind === 'out' && e.day <= asOf)
    .map((out) => {
      const paired = movements.filter((e) => out.ref && out.ref === e.ref)
      const valid =
        paired.length === 2 &&
        paired.find((e) => e.kind === 'in' && e.value === out.value && e.account !== out.account)
      const credits = movements.filter(
        (e) => e.kind === 'in' && e.account !== out.account && (!e.ref || !out.ref || e.ref === out.ref),
      )
      const alternatives = []
      if (!valid) {
        // Suggest possible allocations, never link by amount. Cap the list and avoid subset search.
        const amounts = new Map()
        for (const credit of credits) {
          if (credit.value === out.value) alternatives.push([credit])
          const other = amounts.get(out.value - credit.value)
          if (other) alternatives.push([other, credit])
          amounts.set(credit.value, credit)
          if (alternatives.length >= 3) break
        }
      }
      return {
        id: out.id,
        day: out.day,
        value: out.value,
        from: out.account,
        credit: valid ? valid.day : null,
        alternatives: alternatives
          .slice(0, 3)
          .map((group) => group.map(({ day, value }) => ({ day, value }))),
      }
    })
  return { a, b, transfers, total: a && b ? a.value + b.value : null }
}
