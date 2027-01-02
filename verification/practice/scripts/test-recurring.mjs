import assert from 'node:assert/strict'
import {scan,example,report} from '../public/myfinance/recurring-charges/scan.mjs'
const result=scan(example)
assert.equal(result.excluded,1)
assert.deepEqual(result.results.map(r=>r.delta),[300,0])
assert.equal(report(result).trim().split('\n').length,7)
assert.doesNotMatch(JSON.stringify(result)+report(result),/film|studio/i)
const file=rows=>'Date,Amount,Description,Currency\n'+rows.map(([d,a=-10,n='=hidden',c='USD'])=>[d,a,n,c].join(',')).join('\n')
const a=['2023-12-31'], b=['2024-01-31'], c=['2024-02-29',-9.99], d=['2024-03-30']
const r=scan(file([d,c,a,b]))
assert.equal(r.results[0].delta,1)
assert.equal(r.results[0].history.length,4)
assert.equal(r.unit,'USD')
assert.doesNotMatch(report(r),/hidden/)
for(const rows of [[a,c,d],[a,b,b,c],[a,b,c,c],[a,b,['2024-02-26']],[a,b,[c[0],9]],[a,b,[c[0],-9,'other']],[a,b,c,['2024-04-30']]]){
  assert.equal(scan(file(rows)).results.length,0)
}
assert.throws(()=>scan(file([a,b,[c[0],-1,'x','CAD']])))
assert.throws(()=>scan('Date,Amount\n2023-01-12,-2'))
assert.equal(scan(file([a,b,[c[0],-10,' =HIDDEN ']])).results.length,1)
console.log('Recurring charges, date drift, ambiguity, ordering, privacy and price changes passed.')
