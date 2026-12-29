import { DatabaseSync } from 'node:sqlite';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { committee } from '../worker/committee.js';
import { example } from '../public/myfinance/committee/model.mjs';

const db=new DatabaseSync(':memory:');
db.exec(readFileSync(new URL('../drizzle/0006_paper_committee.sql',import.meta.url),'utf8'));
const prepare=sql=>({bind(...values){const stmt=db.prepare(sql);return {
  first:async()=>stmt.get(...values)||null,
  execute:()=>({results:stmt.all(...values)})
}}});
const DB={prepare,async batch(statements){
  db.exec('BEGIN');
  try { const results=statements.map(s=>s.execute());db.exec('COMMIT');return results; }
  catch(err){ db.exec('ROLLBACK');throw err; }
}};
const origin='https://myfinance.aryansaini.dev';
const key=n=>n.toString(16).padStart(32,'0');
async function ask(body,expected=200,opts={}) {
  const req=new Request(origin+'/api/committee',{method:'POST',
    body:typeof body==='string'?body:JSON.stringify(body),
    headers:{origin,'Content-Type':'application/json'},...opts});
  const res=await committee(req,{DB});
  assert.match(res.headers.get('Cache-Control'),/no-store/);
  const output=await res.json();
  assert.equal(res.status,expected,JSON.stringify(output));
  return output;
}
const create={action:'create',draft:example()};
await ask(create,403,{headers:{origin:'https://outside.example','content-type':'application/json'}});
await ask(create,405,{method:'GET',body:undefined});
await ask(create,415,{headers:{origin}});
await ask('x'.repeat(8193),413);
await ask('{invalid',400);
await ask({action:'create',draft:{...example(),reserve:-1}},422);
await ask({action:'state',id:key(1)},404);
const room=await ask(create);
const {id,hostKey}=room;
assert.ok(hostKey&&id!==hostKey);
assert.equal(room.count,0);
const state={action:'state',id,voterKey:key(1)};
const close={action:'close',id,hostKey};
const vote={...state,action:'vote',ballot:[true,true]};
assert.doesNotMatch(JSON.stringify(room.draft),/bps/i);
await ask(close,409);
await ask({...close,hostKey:key(0)},403);
await ask({...vote,ballot:[true,false,true]},422);
await ask({...vote,ballot:['yes',true]},422);
const retries=await Promise.all(Array.from({length:18},()=>ask(vote)));
for (const snap of retries) {
  assert.equal(snap.voted,true);assert.equal(snap.count,1);
  assert.deepEqual(snap.yes,[1,1]);
  assert.doesNotMatch(JSON.stringify(snap),/hostKey|voterKey|bps|ballots|settlement/i);
}
await ask({...vote,ballot:[false,false]},409);
const outsider=await ask({...state,voterKey:key(2)});
assert.equal(outsider.voted,false);
const stored=db.prepare('select * from committee_rooms where id=?').get(id);
assert.notEqual(stored.facilitator,hostKey);assert.ok(!stored.ballots.includes(vote.voterKey));
const [a,b]=await Promise.all([ask(close),ask(close)]);
assert.deepEqual(a,b);
assert.equal(a.settlement.delta,8000);
assert.deepEqual((await ask(vote)).settlement,a.settlement);
await ask({...vote,voterKey:key(3)},409);
await ask({...close,hostKey:key(999)},403);
assert.equal((await ask(state)).voted,true);
const race=await ask(create);
await ask({...vote,id:race.id});
const finish={action:'close',id:race.id,hostKey:race.hostKey};
const competing=Array.from({length:24},(_,i)=>committee(new Request(origin+'/api/committee',{
  method:'POST',headers:{origin,'Content-Type':'application/json'},
  body:JSON.stringify({...vote,id:race.id,voterKey:key(10+i),ballot:[true,false]})}),{DB}));
const results=await Promise.all([ask(finish),...competing,ask(finish)]);
const accepted=results.slice(1,-1).filter(r=>r.status===200).length;
assert.ok(results.slice(1,-1).every(r=>[200,409].includes(r.status)));
assert.deepEqual(results[0],results.at(-1));
assert.deepEqual(results[0].yes,[1+accepted,1]);
assert.equal(results[0].count,1+accepted);
const more=await ask(create);
await Promise.all(Array.from({length:100},(_,i)=>ask({...vote,id:more.id,voterKey:key(i)})));
assert.equal((await ask({...state,id:more.id})).count,100);
await ask({...vote,id:more.id,voterKey:key(101)},409);
db.prepare('UPDATE committee_rooms SET expires=0 WHERE id=?').run(id);
await ask(state,404); await ask(close,404);await ask(vote,404);
await ask(create);
assert.equal(db.prepare('SELECT count(*) AS n FROM committee_rooms WHERE id=?').get(id).n,0);
for(let i=0;i<57;i++)await ask(create);
await ask(create,429);
db.close();
console.log('Committee room checks passed: guarded writes, duplicates, partial votes, privacy, closure, retention and limits.');
