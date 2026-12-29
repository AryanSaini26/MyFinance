// Shared practice rooms. The ledger is bounded to six proposals and 100 anonymous ballots.
// D1 serializes each guarded UPDATE. A close and a vote cannot both win a stale read.
import {validateCase, publicCase, settlement} from '../public/myfinance/committee/model.mjs';

const validKey = value => typeof value === 'string' && /^[0-9a-f]{32}$/.test(value);
const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2,'0')).join('');
const token = () => hex(crypto.getRandomValues(new Uint8Array(16)));
const ttl = 24 * 60 * 60 * 1000;
const maxBytes = 8192;
async function fingerprint(id, role, key) {
  const raw = new TextEncoder().encode(id + ':' + role + ':' + key);
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', raw)));
}
const send = (status, data) => Response.json(data,{status,headers:{
  'Cache-Control':'no-store, private', 'X-Content-Type-Options':'nosniff',
  'Referrer-Policy':'no-referrer', 'Cross-Origin-Resource-Policy':'same-origin',
  ...(status === 405 ? {Allow:'POST'} : {}), ...(status === 429 ? {'Retry-After':'60'} : {})
}});
const fail = (code,error) => send(code,{error});

async function readMessage(req) {
  if (!req.body) return null;
  if (Number(req.headers.get('content-length')) > maxBytes) return false;
  const reader=req.body.getReader(), decoder=new TextDecoder('utf8',{fatal:true});
  let chars='', size=0;
  try {
    for (;;) {
      const {done,value} = await reader.read();
      if (done) break;
      size+=value.byteLength;
      if (size>maxBytes) { await reader.cancel(); return false; }
      chars += decoder.decode(value,{stream:true});
    }
    const input=JSON.parse(chars+decoder.decode());
    return input && typeof input==='object' && !Array.isArray(input) ? input : null;
  } catch { return null; }
  finally { reader.releaseLock(); }
}

function present(row, voter, hostKey) {
  const draft=JSON.parse(row.agenda), ballots=JSON.parse(row.ballots);
  const yes=draft.pitches.map((_,i)=>Object.values(ballots).reduce((sum,v)=>sum+Number(v[i]),0));
  const closed=row.closed!==null;
  return send(200,{
    id:row.id, count:row.count, yes, closed, expiresAt:row.expires,
    voted:Boolean(voter && Object.hasOwn(ballots,voter)),
    ...(hostKey ? {hostKey} : {}),
    ...(closed ? {draft,closedAt:row.closed,settlement:settlement(draft,yes,row.count)}
               : {draft:publicCase(draft)})
  });
}

export async function committee(request,env) {
  if (request.method !== 'POST') return fail(405,'Use a POST request.');
  const url = new URL(request.url);
  if (request.headers.get('origin')!==url.origin ||
      request.headers.get('sec-fetch-site')==='cross-site') return fail(403,'Open the room on its original site.');
  if (!/^application\/json(?:;|$)/i.test(request.headers.get('content-type')||'')) return fail(415,'Use a JSON request.');
  const data=await readMessage(request);
  if (data===false) return fail(413,'This room request is too large.');
  if (!data) return fail(400,'Check the room request.');
  const {action,id,hostKey,voterKey,ballot}=data;
  const db=env?.DB;
  if (!db) return fail(503,'Shared rooms are unavailable. Use a local exercise.');
  const missing=()=>fail(404,'This invitation is invalid or the 24-hour room has expired.');
  try {
    if (action==='create') {
      let draft;
      try { draft=validateCase(data.draft); }
      catch { return fail(422,'Check the pitches, amounts and reserve before sharing.'); }
      const room=token(), key=token(), seal=await fingerprint(room,'host',key);
      const now=Date.now(), expires=now+ttl;
      // Expired rooms are immediately inaccessible. Keep retention cleanup incremental.
      const [,created]=await db.batch([
        db.prepare('DELETE FROM committee_rooms WHERE id IN (SELECT id FROM committee_rooms WHERE expires<=? ORDER BY expires LIMIT 16)').bind(now),
        db.prepare('INSERT INTO committee_rooms (id,facilitator,agenda,expires) SELECT ?,?,?,? '+
          'WHERE (SELECT count(*) FROM committee_rooms WHERE expires>?)<2000 '+
          'AND (SELECT count(*) FROM committee_rooms WHERE expires>?)<60 RETURNING *')
          .bind(room,seal,JSON.stringify(draft),expires,now,expires-60000)
      ]);
      const row=created.results[0];
      return row ? present(row,null,key) : fail(429,'Shared rooms are busy. Try again in a minute or work locally.');
    }
    if (!['state','vote','close'].includes(action)||!validKey(id)) return fail(400,'Check your invitation.');
    if ((voterKey!==undefined||action==='vote')&&!validKey(voterKey)) return fail(400,'Reopen the room to refresh your ballot.');
    const voter=voterKey && await fingerprint(id,'ballot',voterKey);
    const current=()=>db.prepare('SELECT * FROM committee_rooms WHERE id=? AND expires>?').bind(id,Date.now()).first();
    if (action==='vote') {
      if (!Array.isArray(ballot)||ballot.length<2||ballot.length>6||!ballot.every(v=>typeof v==='boolean'))
        return fail(422,'Choose an answer for every pitch.');
      const path='$."'+voter+'"';
      const row=await db.prepare("UPDATE committee_rooms SET ballots=json_insert(ballots,?,json(?)), count=count+1 "+
        "WHERE id=? AND closed IS NULL AND expires>? AND count<100 AND json_array_length(agenda,'$.pitches')=? "+
        "AND json_type(ballots,?) IS NULL RETURNING *").bind(path,JSON.stringify(ballot),id,Date.now(),ballot.length,path).first();
      if (row) return present(row,voter);
      const latest=await current();
      if (!latest) return missing();
      const stored=JSON.parse(latest.ballots)[voter];
      if (stored) return JSON.stringify(stored)===JSON.stringify(ballot) ? present(latest,voter) :
        fail(409,'This ballot was already recorded. Votes are final for this round.');
      if (latest.closed!==null) return fail(409,'Voting has closed. Refresh to see the results.');
      if (latest.count>=100) return fail(409,'The room has reached its 100-ballot limit.');
      return fail(422,'Choose one answer for each pitch on this agenda.');
    }
    if (action==='close') {
      if (!validKey(hostKey)) return fail(403,'Only the facilitator can close this room.');
      const seal=await fingerprint(id,'host',hostKey), now=Date.now();
      const row=await db.prepare('UPDATE committee_rooms SET closed=? WHERE id=? AND facilitator=? '+
        'AND expires>? AND count>0 AND closed IS NULL RETURNING *').bind(now,id,seal,now).first();
      if (row) return present(row,voter);
      const latest=await current();
      if (!latest) return missing();
      if (latest.facilitator!==seal) return fail(403,'Only the facilitator can close this room.');
      return latest.closed!==null ? present(latest,voter) : fail(409,'Wait for the first ballot before closing.');
    }
    const row=await current();
    return row ? present(row,voter) : missing();
  } catch {
    return fail(503,'Could not confirm the room state. Refresh before trying again.');
  }
}
