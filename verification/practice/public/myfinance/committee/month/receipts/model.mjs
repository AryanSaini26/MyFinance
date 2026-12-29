// Six posted deposits of CAD 250 each. A receipt assigns a whole deposit to one alias.
export const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun']
const histories = Array.from({ length: 64 }, (_, mask) =>
  months.map((_, i) => (mask & (1 << i) ? 'B' : 'A')).join(''),
)
const shared = Array.from({ length: 729 }, (_, n) =>
  months.map((_, i) => 'AB='[Math.floor(n / 3 ** i) % 3]).join(''),
)
export const facts = [
  { key: 'total', value: 'equal' },
  { key: 'Jan', value: 'A' },
  { key: 'Jun', value: 'B' },
  { key: 'Feb', value: 'A' },
  { key: 'Mar', value: 'A' },
]
function allowed({ key, value }) {
  if (key === 'rule') return ['whole', 'half', 'unsupported'].includes(value)
  if (key === 'total') return ['equal', 'unknown'].includes(value)
  if (key === 'scope') return ['standing', 'single', 'missing'].includes(value)
  if (key === 'period') return ['aligned', 'pending', 'transfer', 'other'].includes(value)
  return months.includes(key) && ['A', 'B', '=', 'unknown'].includes(value)
}
// Revisions are applied in arrival order, including withdrawals. A later correction
// can restore previously excluded histories, so always filter the immutable set.
export function revise(events, fact) {
  if (!allowed(fact)) throw Error('Unrecognized example record')
  const previous = events.findLast((e) => e.key === fact.key)
  return previous?.value === fact.value ? events : [...events, { key: fact.key, value: fact.value }]
}
export function review(events, cutoff = events.length) {
  if (!Number.isInteger(cutoff) || cutoff < 0 || cutoff > events.length) throw Error('Invalid revision')
  const state = { scope: 'standing', rule: 'whole', period: 'aligned', total: 'unknown' }
  for (const fact of events.slice(0, cutoff)) {
    if (!allowed(fact)) throw Error('Invalid event')
    state[fact.key] = fact.value
  }
  const reasons = {
    pending: 'Which deposits had posted by June 30?',
    transfer: 'Can you separate transferred amounts from these six deposits?',
    other: 'Can you confirm each child’s contributions from January 1 through June 30?',
  }
  if (state.period !== 'aligned') return { state, question: reasons[state.period] }
  if (state.rule === 'unsupported' || (state.rule === 'whole' && months.some((m) => state[m] === '=')))
    return { state, question: 'Confirm the provider’s permitted split before comparing receipts.' }
  const possible = (state.rule === 'half' ? shared : histories).filter(
    (h) =>
      (state.total !== 'equal' ||
        [...h].reduce((amount, c) => amount + (c === 'A' ? 2 : c === '=' ? 1 : 0), 0) === 6) &&
      months.every((m, i) => !state[m] || state[m] === 'unknown' || state[m] === h[i]),
  )
  if (!possible.length)
    return {
      state,
      possible,
      question: 'The receipts and child totals conflict. Which records were corrected?',
    }
  const diffs = months
    .map((month, i) => {
      const largest = Math.max(...[...'AB='].map((c) => possible.filter((h) => h[i] === c).length))
      return { month, i, balance: possible.length - largest }
    })
    .sort((a, b) => b.balance - a.balance)
  const ask = diffs[0]
  const question =
    state.scope === 'missing'
      ? 'Can you confirm the instruction, its effective date and which deposits it covered?'
      : ask.balance
        ? `How was the ${ask.month} deposit of C$250 allocated?`
        : null
  const witnesses = ask.balance
    ? [possible[0], possible.find((h) => h[ask.i] !== possible[0][ask.i])]
    : [possible[0]]
  const expected = state.scope === 'standing' ? 'AAABBB' : state.scope === 'single' ? 'A' : ''
  const compatible = expected ? possible.filter((h) => h.startsWith(expected)).length : null
  return { state, possible, question, witnesses, compatible, ask: ask.balance ? ask.month : null }
}
