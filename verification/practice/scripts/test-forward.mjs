import assert from 'node:assert/strict'
import { forward, historySeries, localSeries } from '../public/myfinance/committee/pitch/forward.mjs'
import { sampleCSV } from '../public/myfinance/committee/pitch/paths.mjs'

const history = historySeries(10)
const { counts,trials }=forward(history,7)
assert.deepEqual(counts,{correct:56,wrong:52,unclear:14,skip:44,A:63,B:45})
assert.equal(trials.length,166)
assert.equal(trials[83].date,'2026-01-08')
const run=labels=>forward([{start:'2025-01-02',labels}],3)
assert.equal(run('B?A=').trials[0].pick,null)
assert.equal(run('A?AB').trials[0].pick,'A')
assert.equal(run('A?A?').counts.unclear,1)
assert.equal(run('A?A=').counts.unclear,1)
assert.equal(run('BBB=').counts.B,0)
assert.throws(()=>run('AAA'))
assert.throws(()=>forward(history,2))
// Mutating the test day and everything after it cannot affect its pick.
for (const step of [5,10,20])for(const window of [3,7,14])for(const group of historySeries(step)){
  const {trials,counts}=forward([group],window)
  assert.equal(trials.length,90-window)
  assert.equal(counts.correct+counts.wrong,counts.A+counts.B)
  for(const [i,t] of trials.entries()){
    const labels=group.labels.slice(0,i+window)+(t.actual==='A'?'B':'A')+'??'
    assert.equal(forward([{...group,labels}],window).trials[i].pick,t.pick)
  }
}
await assert.rejects(localSeries(sampleCSV()),/at least four/)
const rows=sampleCSV().split('\n').slice(1).join('\n')
const csv=['time,open,high,low,close',...[2,3,4,5].map(i=>rows.replaceAll('2025-01-02','2025-01-0'+i))].join('\n')
const loaded=await localSeries(csv)
assert.equal(loaded(10)[0].labels,'BBBB')
assert.equal(forward(loaded(10),3).counts.correct,1)
console.log('History labels, 9 settings, 1,476 future-mutation checks and CSV replay passed')
