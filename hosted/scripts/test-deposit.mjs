import assert from 'node:assert/strict';
import {buildSync} from 'esbuild';
import {createRequire} from 'node:module';
buildSync({entryPoints:['lib/timeline.ts'],bundle:true,platform:'node',outfile:'work/deposit.cjs'});
const {timeline,example}=createRequire(import.meta.url)('../work/deposit.cjs');
const base=example('2027-01');
for(const invalid of [-1,1.5,15,NaN])assert.throws(()=>timeline(base,invalid), RangeError);
const original=structuredClone(base);
assert.deepEqual(timeline(base),timeline(base,0));
const p=structuredClone(base);
p.events.push({...base.events[0],name:'Move',amount:'-20',to:1,delay:2});
p.events[1].every='Monthly';
p.events[1].date='2027-01-31';
p.events[1].earlyPay=true;
const posted=timeline(p,3).logs;
assert.deepEqual(posted.filter(x=>x.name==='Paycheque').map(x=>x.day),['2027-02-01','2027-03-01']);
assert.deepEqual(posted.filter(x=>x.name==='Move'),timeline(p).logs.filter(x=>x.name==='Move').map(x=>posted.find(y=>y.name===x.name&&y.day===x.day&&y.change===x.change)));
assert.deepEqual(timeline(p).daily.map(x=>x.balances[1]),timeline(p,3).daily.map(x=>x.balances[1]));
let runs=0;
for(const every of ['Once','Weekly','Biweekly','Monthly','Yearly']){
 for(const earlyPay of [true,false]){
  const data={...base,events:base.events.map((x,i)=>i===1?{...x,every,earlyPay,date:'2027-01-10'}:x)};
  const ref=timeline(data);
  for(let lag=0;lag<=14;lag++){
   const got=timeline(data,lag);
   assert.ok(Number(got.needed)>=Number(ref.needed));
   const events=r=>r.logs.filter(x=>x.name==='Paycheque').map(x=>x.day);
   assert.deepEqual(events(got),events(ref).map(d=>new Date(Date.parse(d)+86400000*lag).toISOString().slice(0,10)).filter(d=>d<=ref.daily.at(-1).day));
   runs++;
  }
 }
}
assert.deepEqual(base,original);
console.log(runs,'deposit delay comparisons passed, including transfers, early pay and end-of-window cutoffs.');
