import "./test-balance.mjs"
import "./test-overlap.mjs"
import "./test-recurring.mjs"
import assert from 'node:assert/strict'
import {check,examples,plan,report,repeated} from '../public/myfinance/quick-checks.mjs'
const pair=check(...examples)
assert.equal(pair.a.net,pair.b.net)
assert.equal(pair.a.pending,1)
assert.equal(pair.count,3)
assert.equal(check(repeated,examples[0]).count,2)
assert.equal(check(repeated,repeated).count,0)
assert.equal(check(repeated).count,2)
assert.deepEqual(check(repeated).rows.map(r=>r[1]),['Mixed labels','Same label'])
assert.doesNotMatch(report(check(repeated)),/Market|Cafe/)
assert.throws(()=>check(examples[0],examples[1].replaceAll('CAD','USD')),/currency/)
assert.throws(()=>check('Date,Amount\n'),/posted/)
const csv='Date,Amount,Account ID\n2027-01-02,-5,'
assert.throws(()=>check(csv+'123',csv+'456'),/conflict/)
assert.equal(check(csv+'123',csv+'123').scope,'same')
assert.equal(check(csv+'123\n2027-01-02,5,123').count,0)
const data={balance:'980',days:'7',bills:'520',daily:'25',buffer:'150',cost:'135'}
assert.equal(plan(data).left,0)
assert.equal(plan({...data,cost:'135.01'}).left,-1)
assert.equal(plan({...data,days:'8'}).left,-2500)
for (const bad of [{days:'0'},{days:'1.1'},{balance:''},{cost:'-3'},{daily:'1.123'}])
  assert.throws(()=>plan({...data,...bad}))
console.log('Quick checks passed')
