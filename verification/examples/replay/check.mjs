import assert from 'node:assert/strict'
import { parseBank } from '../../practice/public/myfinance/bank-file.mjs'
import { comparePostings, reconcile } from '../../practice/public/myfinance/reconciliation.mjs'
import { append } from '../../practice/public/myfinance/committee/month/ledger.mjs'

// Same description, same day and account, no stable provider identifier.
// Counting unmatched occurrences makes a useful preview, never a write decision.
function preview(incoming, existing) {
  function trace(n) {
    const csv = 'Date,Amount\n' + '2026-01-10,-12.95\n'.repeat(n)
    return reconcile(n ? parseBank(csv).entries : [], 'CAD', null, null)
  }
  const [diff] = comparePostings(trace(incoming), trace(existing))
  return [diff?.left.count ?? 0, diff?.right.count ?? 0]
}
for (let n = 0; n <= 8; n++) {
  for (let m = 0; m <= 8; m++) {
    assert.deepEqual(preview(n, m), [Math.max(n - m, 0), Math.max(m - n, 0)])
    const [extra] = preview(n, m)
    assert.equal(preview(n, m + extra)[0], 0)
  }
}
console.log('81 pairs + replays passed. One existing fee, two incoming: one extra. Repeated file: zero extra.')

// A single fictional USD account, no trades. Both symbols cost $100 per unit.
// Preserve posted cash separately even if a feed omits one position.
const snapshot = (date, includeB, cash) => [
  'as_of,account_id,symbol,currency,quantity,cash_balance',
  date + ',Demo,AAA,USD,6,',
  ...(includeB ? [date + ',Demo,BBB,USD,3,'] : []),
  date + ',Demo,,USD,,' + cash
].join('\n')
const start = snapshot('2026-09-30', true, '100.00')
const activity = [
  'transaction_date,account_id,activity_type,activity_sub_type,symbol,currency,quantity,net_cash_amount',
  '2026-10-31,Demo,NoActivity,,,USD,,0.00'
].join('\n')
const close = (includeB, cash) => [start, activity, snapshot('2026-10-31', includeB, cash)]
const item = (history, symbol) => history.at(-1).results.find(x => x.key === symbol + '/USD')
const partial = append([], close(false, '400.00'))
assert.equal(item(partial, 'BBB').state, 'Missing evidence')
assert.equal(item(partial, '').delta, 30000n)
const revised = append(partial, close(true, '100.00'), 'revise')
for (const symbol of ['AAA', 'BBB', '']) assert.equal(item(revised, symbol).delta, 0n)
assert.equal(item(partial, '').delta, 30000n)
console.log('Equal $1,000 totals. Partial close: BBB missing, cash +$300. Corrected close: all three differences zero.')
