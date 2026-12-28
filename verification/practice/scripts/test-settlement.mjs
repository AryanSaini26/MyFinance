import assert from "node:assert/strict";
import {apply} from "../public/myfinance/ledger.mjs";
import {billTimelines} from "../public/myfinance/bill-review.mjs";
import {billChoices,decision} from "../public/myfinance/settlement.mjs";
import {compareStatement,findBills,reviewedDecision,manualDecision,otherBills,postBatch,undoBatch} from "../public/myfinance/statement.mjs";
import {example,project} from "../public/myfinance/cashflow.mjs";

const m = "2027-05", june = "2027-06";
const plan = () => ({income:350000,goal:0,limits:Array(6).fill(0),expenses:[],bills:[]});
const base = {months:{[m]:{...plan(),flow:example},[june]:plan()}};
const reserve = (day="2027-05-14")=>({day,id:crypto.randomUUID(),kind:4,amount:8000});
const bill=reserve(), second=reserve();
base.months[m].bills.push(bill,second);
const header = "Account ID,Transaction ID,Date,Amount,Category,Merchant,Status,Currency";
const row = (id,day,cost,tag="Posted",account="private-acct",unit="CAD") =>
  [account,id,day,cost,"Bills","private-name",tag,unit].join(",");
const history = [2,3,4].map(n=>row("secret"+n,"2027-0"+n+"-14",-80));
const bank = (state,items,month=m) => compareStatement([header,...items].join("\n"),month,
  Object.values(state.months).flatMap(p=>p.expenses),{rate:"1",rateDate:m+"-01"}).rows;
const charge = row("private-debit",m+"-16",-88);
const file = [...history,charge,row("hold",m+"-15",-80,"Pending"),row("refund",m+"-18",10)];
const [candidate] = bank(base,file);
assert.equal(bank(base,file).length,1);
assert.equal(candidate.recurring.nextDay,june+"-14");
assert.equal(billChoices(candidate,base.months[m].bills).length,2);
const choice = decision(candidate,second.id,4,"Confirmed bill date");
choice.reserveNext=true;
const [paid,receipt] = postBatch(base,m,{rows:[choice]});
assert.equal(paid.months[m].expenses[0].reservation.amount,8000);
assert.equal(paid.months[m].expenses[0].amount,8800);
assert.equal(paid.months[june].bills.length,1);
assert.equal(receipt.receipt.releasedCents,8000);
assert.equal(project(m,example,base.months,90).balance-project(m,example,paid.months,90).balance,8800);
assert.doesNotMatch(JSON.stringify([paid,receipt,candidate]),/private-|secret/);
assert.deepEqual(undoBatch(paid,receipt),base);
assert.throws(()=>postBatch(paid,m,{rows:[choice]}),/reference/);
assert.throws(()=>bank(base,[charge,charge]),/Repeated/);
const [reordered] = bank(paid,[...file].reverse());
assert.equal(reordered.recorded,true);
assert.equal(reordered.previousReason,"Confirmed bill date");
const [changed] = bank(paid,[row("private-debit",m+"-17",-92)]);
assert.equal(changed.corrected,true);
const [revised,revision]=postBatch(paid,m,{rows:[decision(changed,second.id)]});
assert.equal(revised.months[m].expenses.length,1);
assert.equal(revised.months[m].expenses[0].reservation.amount,8000);
assert.deepEqual(undoBatch(revised,revision),paid);
const [unlinked,proof]=postBatch(paid,m,{rows:[decision(changed,"purchase")]});
assert.equal(unlinked.months[m].bills.length,2);
assert.deepEqual(undoBatch(unlinked,proof),paid);
const [other] = bank(paid,[row("private-debit",m+"-16",-88,"Posted","other")]);
assert.equal(other.matched,false);
const [usd] = bank(paid,[row("private-debit",m+"-16",-88,"Posted","private-acct","USD")]);
assert.equal(usd.matched,false);
assert.deepEqual(billChoices(usd,[bill]),[]);
const [wrongAccount] = bank(paid,[row("debit",june+"-14",-80,"Posted","other")],june);
assert.equal(billChoices(wrongAccount,paid.months[june].bills).length,0);
const anonymous=row("",m+"-16",-88);
assert.deepEqual(bank(paid,[anonymous,charge,anonymous]).map(r=>r.matched),[false,true,false]);
assert.deepEqual(bank(paid,[anonymous,anonymous]).map(r=>r.matched),[true,false]);
const independent = bank(base,[anonymous,anonymous]);
const anonymousBuy = r => decision(r,"purchase");
const [anonymousPair] = postBatch(base,m,{rows:independent.map(anonymousBuy)});
assert.equal(anonymousPair.months[m].expenses.length,2);
assert.throws(()=>postBatch(anonymousPair,m,{rows:[anonymousBuy(independent[0])]}),/already been posted/);
assert.throws(()=>postBatch(base,m,{rows:[anonymousBuy(independent[1]),anonymousBuy(independent[1])]}),/already been posted/);
const repeatedHistory = [2,3,4].map(n=>row("one-old-id","2027-0"+n+"-14",-80));
assert.equal(bank(base,[...repeatedHistory,charge])[0].recurring,undefined);
const sameDay = row("second-debit",m+"-16",-88);
const two = bank(base,[charge,sameDay]);
const [both] = postBatch(base,m,{rows:two.map((r,i)=>decision(r,[bill,second][i].id))});
assert.equal(both.months[m].bills.length,0);
assert.deepEqual(bank(both,[sameDay,row("private-debit",m+"-17",-90)]).map(r=>!!r.corrected),[false,true]);
assert.throws(()=>postBatch(base,m,{rows:two.map(r=>decision(r,bill.id))}),/one bill/);
assert.equal(bank(base,[...history,charge,sameDay])[0].recurring,undefined);
const edge = reserve("2027-05-31");
const across={months:{[m]:{...plan(),bills:[edge]},[june]:plan()}};
const [posted]=bank(across,[row("edge",june+"-02",-84)],june);
const [moved,ticket]=postBatch(across,june,{rows:[decision(posted,edge.id)]});
assert.equal(moved.months[m].bills.length,0);
assert.equal(moved.months[june].expenses[0].amount,8400);
assert.deepEqual(undoBatch(moved,ticket),across);
for (const horizon of [30,60,90]) for (const delay of [0,7]) {
  const {original,base,linked,separate} = billTimelines({horizon,delay});
  assert.equal(linked.delta,800);
  assert.equal(separate.delta,8800);
  assert.deepEqual(undoBatch(linked.state,linked.batch),base);
  assert.equal(original.balance-linked.result.balance,800);
}
// A corrected posting crossing a month boundary replaces the same debit,
// even when a different transaction has identical amount and date.
assert.equal(ticket.receipt.impact.netCents,400);
assert.deepEqual(ticket.receipt.impact.otherMonths,[{month:m,before:342000,after:350000}]);
const mayEdge = row("edge",m+"-31",-80);
const [dueOnTime] = bank(across,[mayEdge]);
const [earlier] = postBatch(across,m,{rows:[decision(dueOnTime,edge.id)]});
const juneEdge = row("edge",june+"-02",-84);
const [later] = bank(earlier,[juneEdge],june);
assert.equal(later.corrected,true);
const [shifted,move] = postBatch(earlier,june,{rows:[decision(later,edge.id)]});
assert.equal(shifted.months[m].expenses.length,0);
assert.equal(shifted.months[m].bills.length,0);
assert.equal(shifted.months[june].expenses.length,1);
assert.equal(move.receipt.impact.netCents,400);
assert.deepEqual(undoBatch(shifted,move),earlier);
const [movedBack] = bank(shifted,[mayEdge]);
const [back,reverse] = postBatch(shifted,m,{rows:[decision(movedBack,edge.id)]});
assert.deepEqual(back,earlier);
assert.deepEqual(undoBatch(back,reverse),shifted);
const [different,release] = postBatch(earlier,june,{rows:[decision(later,"purchase")]});
assert.equal(different.months[m].bills[0],edge);
assert.equal(release.receipt.impact.netCents,8400);
assert.deepEqual(undoBatch(different,release),earlier);
assert.throws(()=>bank(earlier,[mayEdge,juneEdge],june),/Repeated/);
assert.throws(()=>bank(earlier,[juneEdge,mayEdge]),/Repeated/);
const [major] = bank(earlier,[row("edge",june+"-13",-140)],june);
assert.equal(major.corrected,true);
const [adjusted,large] = postBatch(earlier,june,{rows:[decision(major,edge.id)]});
assert.equal(large.receipt.impact.netCents,6000);
assert.deepEqual(undoBatch(adjusted,large),earlier);

// Keep unrelated additions, same-value amendments, changed future bills and
// amended original payments intact. Refuse to reopen a reservation twice.
const change = (state,month,target,item,amount) => apply(state,{
  type:"amend",month,target,id:item.id,day:item.day,kind:item.kind,amount,
});
const add = (state,month,amount) => apply(state,{type:"expense",month,id:crypto.randomUUID(),
  day:month+"-19",kind:4,amount});
const extra = add(add(shifted,m,400),june,150);
const undone = undoBatch(extra,move);
assert.deepEqual(undone.months[m].expenses.map(e=>e.amount),[8000,400]);
assert.deepEqual(undone.months[june].expenses.map(e=>e.amount),[150]);
const userEdit = change(shifted,june,"expense",move.entries[0],9900);
assert.equal(undoBatch(userEdit,move),userEdit);
const sameValues = change(userEdit,june,"expense",move.entries[0],8400);
assert.equal(undoBatch(sameValues,move),sameValues);
const [editedRetry] = bank(userEdit,[juneEdge],june);
assert.equal(editedRetry.recorded,true);
assert.equal(editedRetry.edited,true);
assert.throws(()=>postBatch(userEdit,june,{rows:[decision(posted,"purchase")]}),/reference/);
const [newCorrection] = bank(userEdit,[row("edge",june+"-03",-89)],june);
const [amendedAgain,proofAgain] = postBatch(userEdit,june,{rows:[decision(newCorrection,edge.id)]});
assert.deepEqual(undoBatch(amendedAgain,proofAgain),userEdit);
assert.throws(()=>postBatch(userEdit,june,{rows:[decision(later,edge.id)]}),/reference|changed/);
const reEdited = change(different,m,"bill",edge,8100);
assert.throws(()=>undoBatch(reEdited,release),/changed/);
const futureEdited = change(paid,june,"bill",paid.months[june].bills[0],8900);
assert.equal(undoBatch(futureEdited,receipt).months[june].bills[0].amount,8900);
const noReservations={months:{...base.months,[june]:{...plan(),bills:undefined}}};
delete noReservations.months[june].bills;
const [firstFuture,reservedFuture] = postBatch(noReservations,m,{rows:[choice]});
assert.deepEqual(undoBatch(firstFuture,reservedFuture),noReservations);
const future = reserve(june+"-14");
const futureDue={months:{...base.months,[june]:{...plan(),bills:[future]}}};
const paidLate = apply(futureDue,{type:"pay",month:june,id:future.id,paidOn:june+"-17"});
assert.throws(()=>postBatch(paidLate,m,{rows:[choice]}),/similar bill/);
const [paidElsewhere] = postBatch(futureDue,june,{rows:[
  decision(bank(futureDue,[row("late",june+"-17",-88)],june)[0],future.id)
]});
assert.throws(()=>postBatch(paidElsewhere,m,{rows:[choice]}),/similar bill/);
const fullSource = {...shifted,months:{...shifted.months,[m]:{...plan(),
  expenses:Array.from({length:360},()=>({id:crypto.randomUUID(),amount:1,day:m+"-12",kind:1}))}}};
assert.throws(()=>undoBatch(fullSource,move),/full/);
assert.equal(fullSource.months[m].expenses.length,360);

// Distinct bank, account or currency scopes cannot share a reference.
function institution(state, bankId) {
  const items = ["institution_id,account_id,FITID,Date,Amount,Category",
    [bankId,"temporary-account","CaseID",m+"-14",-80,"Bills"].join(",")];
  return compareStatement(items.join("\n"),m,state.months[m].expenses).rows[0];
}
const firstFI = institution(base,"bank-A");
const [atFI,fiReceipt] = postBatch(base,m,{rows:[decision(firstFI,"purchase")]});
assert.equal(institution(atFI,"bank-B").matched,false);
assert.equal(institution(atFI,"bank-A").recorded,true);
assert.doesNotMatch(JSON.stringify([firstFI,atFI,fiReceipt]),/temporary-account|CaseID|bank-A/);
const masked = bank(base,[row("abc",m+"-14",-80,"Posted","XX123")])[0];
const [unknown] = postBatch(base,m,{rows:[decision(masked,"purchase")]});
assert.equal(bank(unknown,[row("abc",m+"-14",-80,"Posted","XX123")])[0].recorded,undefined);

// Posted debits alone consume reservations. Tied candidates must be reviewed
// individually. Corrections, pending rows and credits never become retries.
const pending = row("hold",m+"-15",-82,"Pending");
const postedVersion = row("posted",m+"-16",-88);
const partialRefund = row("credit",m+"-19",11);
const [live] = bank(base,[pending,partialRefund,postedVersion]);
assert.equal(live.amount,8800);
const [postedOnce] = postBatch(base,m,{rows:[decision(live,bill.id)]});
assert.equal(postedOnce.months[m].bills.length,1);
assert.equal(bank(postedOnce,[pending,postedVersion,partialRefund]).length,1);
assert.equal(bank(postedOnce,[row("POSTED",m+"-16",-88)])[0].matched,false);
assert.throws(()=>postBatch(base,m,{rows:[decision(live,"purchase"),decision(live,"purchase")]}),/reference/);
assert.throws(()=>postBatch(base,june,{rows:[decision(live,"purchase")]}),/payment month/);
const [sameUpdated] = bank(base,[row("posted",m+"-15",-82,"Pending"),postedVersion]);
assert.equal(sameUpdated.amount,8800);

// Two corrected payments in reverse order must restore both entries in their
// original slots. Previously hidden account evidence must survive undo.
const updates = bank(both,[row("second-debit",m+"-17",-90),row("private-debit",m+"-18",-91)]);
const [doubleChanged,doubleProof] = postBatch(both,m,{rows:updates.map((r,i)=>decision(r,[second,bill][i].id))});
const priorPair = undoBatch(doubleChanged,doubleProof);
assert.deepEqual(priorPair,both);
const retries = [
  ...bank(priorPair,[sameDay,charge]), ...bank(paid,[...file].reverse()),
  ...bank(shifted,[juneEdge],june), ...bank(userEdit,[juneEdge],june),
  ...bank(postedOnce,[partialRefund,postedVersion,pending]), institution(atFI,"bank-A"),
];
assert.equal(retries.length,7);
for (const r of retries) assert.equal(r.recorded,true);

// Hand-labelled fictional pairs, including known ambiguity and false
// negatives. The first six reproduce the original fixture. No training or
// sampled bank data. Compare the old exact-price bypass on identical labels.
// [posted cents, day offset, category, correct link, note]
const labelled = [
  [8000,0,4,true,"on date"],[8800,2,4,true,"variable price"],
  [8000,14,4,false,"unrelated later bill"],[12000,0,4,false,"large difference"],
  [7000,8,4,false,"distant"],[9600,-2,4,true,"upper boundary"],
  [8000,0,1,false,"groceries"],[8000,3,3,false,"dining"],
  [8000,-8,4,false,"different week"],[8000,7,5,false,"no category, different week"],
  [8000,6,4,true,"long delay"],[8000,-5,4,true,"early debit"],
  [6400,5,4,true,"lower boundary"],[6399,5,4,false,"below boundary"],
  [9601,0,4,true,"above boundary"],[8000,0,4,false,"another service, same price"],
  [7900,-1,5,true,"category missing"],[8100,1,2,false,"transport"],
  [8100,1,4,false,"another provider"],[8000,4,5,true,"unclassified matching bill"],
  [8000,0,4,true,"month-end", "2028-02-29"],[8000,2,4,true,"March posting","2028-02-29"],
  [8000,4,4,true,"January posting","2027-12-31"],[8000,6,4,false,"next year, too late","2027-12-31"]
];
const counts = {tp:0,fp:0,fn:0,tn:0,oldTP:0,oldFP:0};
for (const [amount,offset,kind,truth,note,due=m+"-14"] of labelled) {
  const day = new Date(Date.parse(due)+offset*86400000).toISOString().slice(0,10);
  const candidate = {day,kind,amount,unit:"CAD"};
  const hit = billChoices(candidate,[reserve(due)]).length>0;
  assert.equal(hit,Math.abs(offset)<=5 && (kind===4 || kind===5) && amount>=6400 && amount<=9600,note);
  counts[hit ? truth ? "tp":"fp" : truth ? "fn":"tn"]++;
  if (hit || (amount===8000 && due.slice(0,7)===day.slice(0,7))) counts[truth ? "oldTP":"oldFP"]++;
}
assert.deepEqual(counts,{tp:10,fp:2,fn:2,tn:10,oldTP:11,oldFP:7});
console.log("24 fictional bill pairs · previous 11 true, 7 false suggestions · current 10 true, 2 false, 2 missed, 10 correct exclusions.");
console.log("Separately, 7/7 scoped transaction retries detected. The fixtures include reordering, an amended posting, pending replacement and an excluded partial refund.");

// An early payment can land closer to a different reservation. The default
// stays unchanged. Only the explicit, reasoned choice can release the other.
const confirmed = "Confirmed bill date";
const intended = reserve(m+"-14"), decoy = reserve(m+"-03");
const plansFor = (...items) => {
  const months = {};
  for (const bill of items) (months[bill.day.slice(0,7)] ??= plan()).bills.push(bill);
  return {months};
};
const overlap = plansFor(intended,decoy);
const [early] = bank(overlap,[row("early",m+"-07",-88)]);
assert.deepEqual(billChoices(early,overlap.months[m].bills),[decoy]);
assert.deepEqual(otherBills(overlap.months,m,early),[intended]);
const settle = (state,entry) => postBatch(state,m,{rows:[entry]});
assert.throws(()=>settle(plansFor(intended),early),/Choose a bill/);
const manual = manualDecision(early,intended,confirmed);
const [accepted,manualProof] = settle(overlap,manual);
assert.deepEqual(accepted.months[m].bills,[decoy]);
assert.equal(accepted.months[m].expenses[0].id,intended.id);
assert.equal(manualProof.receipt.impact.before.available-manualProof.receipt.impact.after.available,800);
assert.equal(manualProof.receipt.rows[0].manualDate,true);
assert.equal(manualProof.receipt.rows[0].due,intended.day);
assert.equal(manualProof.receipt.rows[0].reservedCents,8000);
assert.equal(manualProof.receipt.rows[0].action,"settled bill");
assert.equal(manualProof.receipt.rows[0].reason,confirmed);
assert.doesNotMatch(JSON.stringify([accepted,manualProof]),/private-|early/);
assert.deepEqual(undoBatch(accepted,manualProof),overlap);
const [retryManual] = bank(accepted,[row("early",m+"-07",-88)]);
assert.equal(retryManual.recorded,true);
assert.equal(retryManual.previousReason,confirmed);
assert.deepEqual(otherBills(accepted.months,m,retryManual),[]);
assert.throws(()=>settle(accepted,manual),/reference/);
const [reviseManual] = bank(accepted,[row("early",m+"-06",-90)]);
assert.equal(reviseManual.corrected,true);
const [amendedManual,correctionProof] = settle(accepted,decision(reviseManual,intended.id,4,confirmed));
assert.equal(amendedManual.months[m].expenses[0].amount,9000);
assert.deepEqual(undoBatch(amendedManual,correctionProof),accepted);

// No raw ID, cloned selection, replaced bill or silent fallback after editing.
// The caller may preview the cash impact without committing any row.
for (const reason of [undefined,"","  ",false,"Separate charge","unrecognized"])
  assert.throws(()=>settle(overlap,manualDecision(early,intended,reason)),/reason/);
assert.throws(()=>settle(overlap,decision(early,intended.id,4,confirmed)),/changed/);
assert.throws(()=>settle(overlap,{...manual}),/changed/);
assert.throws(()=>settle(overlap,manualDecision(early,{...intended},confirmed)),/changed/);
assert.throws(()=>settle(overlap,manualDecision(early,decoy,confirmed)),/changed/);
const altered = manualDecision(early,intended,confirmed);
altered.billId = decoy.id;
assert.throws(()=>settle(overlap,altered),/changed/);
const editedPlan = change(overlap,m,"bill",intended,intended.amount);
assert.throws(()=>settle(editedPlan,manual),/changed/);
assert.throws(()=>settle(plansFor(decoy),manual),/changed/);
const [conflict] = bank(overlap,[row("conflict",m+"-08",-80)]);
assert.throws(()=>postBatch(overlap,m,{rows:[manual,manualDecision(conflict,intended,confirmed)]}),/one bill/);
assert.deepEqual(overlap.months[m].bills,[intended,decoy]);
const [otherScope] = bank(paid,[row("cross",june+"-25",-80,"Posted","other")],june);
const [sameScope] = bank(paid,[row("cross",june+"-25",-80)],june);
assert.deepEqual(otherBills(paid.months,june,otherScope),[bill]); // The manual May bill has no assigned account.
assert.deepEqual(otherBills(paid.months,june,sameScope),[bill,...paid.months[june].bills]);
assert.throws(()=>postBatch(paid,june,{rows:[
  manualDecision(otherScope,paid.months[june].bills[0],confirmed)
]}),/changed/);
for (const patch of [{unit:"USD"},{kind:1},{amount:6399},{amount:9601}])
  assert.deepEqual(otherBills(overlap.months,m,{...early,...patch}),[]);
for (const patch of [{kind:5},{amount:6400},{amount:9600}])
  assert.deepEqual(otherBills(overlap.months,m,{...early,...patch}),[intended]);

// Full nearby months, across the year and leap February. A date just beyond
// this range stays unavailable even with an explicit reason. No mutation.
const prev = reserve("2027-12-01"), next = reserve("2028-02-29");
const before = reserve("2027-11-30"), after = reserve("2028-03-01");
const nearby = reserve("2028-01-05"), same = reserve("2028-01-20");
const calendar = plansFor(after,next,same,nearby,prev,before);
const jan = "2028-01";
const [janRow] = bank(calendar,[row("new-year",jan+"-10",-84)],jan);
assert.deepEqual(otherBills(calendar.months,jan,janRow),[prev,same,next]);
for (const b of [before,after,nearby])
  assert.throws(()=>postBatch(calendar,jan,{rows:[manualDecision(janRow,b,confirmed)]}),/changed/);
for (const b of [prev,next]) {
  const [updated,batch] = postBatch(calendar,jan,{rows:[manualDecision(janRow,b,confirmed)]});
  assert.equal(updated.months[b.day.slice(0,7)].bills.length,0);
  assert.equal(updated.months[jan].expenses[0].id,b.id);
  assert.equal(batch.receipt.impact.netCents,400);
  assert.deepEqual(undoBatch(updated,batch),calendar);
  const amended = change(updated,jan,"expense",batch.entries[0],8300);
  assert.equal(undoBatch(amended,batch),amended);
}

// Repeat the earlier-reservation grid over every month of leap year 2028.
// Count recoverable manual alternatives separately from automatic suggestions.
let pairs=0, wrongOnly=0, recoverable=0;
const date=(month,day)=>new Date(Date.UTC(2028,month,day)).toISOString().slice(0,10);
for (let month=0;month<12;month++) {
  for (const due of [14,new Date(Date.UTC(2028,month+1,0)).getUTCDate()]) {
    for (const amount of [1599,8000,14630]) for (const delay of [-7,-2,0,2,7]) {
      const target={...reserve(date(month,due)),amount};
      const other={...reserve(date(month,due-11)),amount};
      const state=plansFor(target,other);
      for (const pct of [75,100,112,125]) for (const kind of [4,5]) {
        const debit={day:date(month,due+delay),kind,amount:Math.round(amount*pct/100),unit:"CAD"};
        const payment=debit.day.slice(0,7);
        const primary=billChoices(debit,[target,other]);
        assert.deepEqual(primary,billChoices(debit,[other,target]).reverse());
        const alternates=otherBills(state.months,payment,debit);
        assert.deepEqual(alternates,otherBills(plansFor(other,target).months,payment,debit));
        assert.equal(alternates.some(b=>primary.includes(b)),false);
        pairs++;
        if (primary.length!==1 || primary[0]!==other) continue;
        wrongOnly++;
        if (!alternates.includes(target)) continue;
        const [result,batch]=postBatch(state,payment,{rows:[manualDecision(debit,target,confirmed)]});
        assert.deepEqual(result.months[payment].bills,[other]);
        assert.equal(result.months[payment].expenses[0].id,target.id);
        assert.deepEqual(undoBatch(result,batch),state);
        recoverable++;
      }
    }
  }
}
assert.deepEqual([pairs,wrongOnly,recoverable],[2880,288,288]);
console.log("Earlier reservation grid · 288 wrong-only suggestions in 2,880 fictional pairs. All 288 intended alternatives could be chosen manually and undone.");

// Review a smaller charge with the wrong category, across a month boundary.
// Manual lookup must never turn an exception into a stronger suggestion.
{
  const food = row("small",m+"-02",-50).replace(",Bills,",",Dining,");
  const state = {months:{[m]:{...plan(),flow:example},[june]:plan()}};
  const due = reserve(june+"-26");
  state.months[june].bills.push(due);
  const read = state => bank(state,[food])[0];
  const debit = read(state);
  assert.deepEqual(billChoices(debit,[due]),[]);
  assert.deepEqual(otherBills(state.months,m,debit),[]);
  assert.deepEqual(findBills(state.months,m,debit),[due]);
  const split = reviewedDecision(debit,due,"partial");
  const [updated,batch] = settle(state,split);
  const left = updated.months[june].bills[0];
  assert.deepEqual(left,{...due,amount:3000});
  assert.equal(updated.months[m].expenses[0].kind,due.kind);
  assert.equal(batch.receipt.rows[0].remainingCents,3000);
  assert.equal(batch.receipt.releasedCents,5000);
  assert.equal(batch.receipt.impact.netCents,0);
  assert.equal(batch.receipt.impact.before.close,batch.receipt.impact.after.close);
  assert.equal(read(updated).recorded,true);
  assert.deepEqual(findBills(updated.months,m,read(updated)),[]);
  assert.throws(()=>settle(updated,split),/reference|posted/);
  assert.doesNotMatch(JSON.stringify([batch,updated]),/private-|secret/);
  assert.deepEqual(undoBatch(updated,batch),state);
  const other = bank(state,[row("again",m+"-11",-30)])[0];
  assert.throws(()=>postBatch(state,m,{rows:[split,reviewedDecision(other,due,"full")]}),/one bill/);
  const [finished,final] = settle(updated,reviewedDecision(other,left,"full"));
  assert.equal(finished.months[june].bills.length,0);
  assert.throws(()=>undoBatch(finished,batch),/remaining bill/);
  assert.deepEqual(undoBatch(undoBatch(finished,final),batch),state);
  const changed = apply(updated,{type:"amend",month:june,target:"bill",...left,amount:3100});
  assert.throws(()=>undoBatch(changed,batch),/remaining bill/);
  const adjusted = apply(updated,{type:"amend",month:m,target:"expense",...batch.entries[0],amount:5001});
  assert.equal(undoBatch(adjusted,batch),adjusted);
  const correction=bank(updated,[food.replace("-50","-49")])[0];
  assert.throws(()=>settle(updated,decision(correction,"purchase")),/part payment/);
  assert.deepEqual(findBills(updated.months,m,correction),[]);
  assert.throws(()=>settle(state,{...split}),/changed/);
  assert.throws(()=>settle(state,reviewedDecision(debit,{...due},"full")),/changed/);
  const tampered = reviewedDecision(debit,due,"partial");
  tampered.settlement = "full";
  assert.throws(()=>settle(state,tampered),/changed/);
  assert.throws(()=>reviewedDecision(candidate,due,"partial"),/smaller/);
  assert.throws(()=>reviewedDecision(debit,due,""),/Choose/);
  const [full,fullProof] = settle(state,reviewedDecision(debit,due,"full"));
  assert.equal(fullProof.receipt.impact.netCents,-3000);
  assert.deepEqual(undoBatch(full,fullProof),state);
  const [usd] = bank(state,[row("usd",m+"-02",-50,"Posted","a","USD")]);
  assert.deepEqual(findBills(state.months,m,usd),[]);
  assert.throws(()=>settle(state,reviewedDecision(usd,due,"full")),/changed/);

  // A scheduled bill retains its account even after a part payment.
  const scheduled=paid.months[june].bills[0];
  const foreign=bank(paid,[row("incoming",m+"-14",-10,"Posted","another")])[0];
  assert.ok(!findBills(paid.months,m,foreign).includes(scheduled));
  assert.throws(()=>settle(paid,reviewedDecision(foreign,scheduled,"partial")),/changed/);
  const [part] = settle(paid,reviewedDecision(debit,scheduled,"partial"));
  assert.ok(!findBills(part.months,m,foreign).includes(part.months[june].bills[0]));
}
for (const horizon of [30,60,90]) {
  const {partial,linked,separate,base} = billTimelines({smaller:true,horizon});
  assert.deepEqual([partial.delta,linked.delta,separate.delta],[0,-3000,5000]);
  assert.equal(partial.state.months[m].bills[0].amount,3000);
  assert.deepEqual(undoBatch(partial.state,partial.batch),base);
}
console.log("Reviewed bill lookup, account scope, part payments, correction conflicts and exact reversal passed.");
const { replay: paymentRecord } = await import("../public/myfinance/payment-history.mjs");
const billReceipts=paymentRecord(["first","second","first","adjust"]);
assert.deepEqual(billReceipts.timeline.map(row=>row.due),[3000,2000,7000,6500]);
assert.deepEqual(billReceipts.linked,[false,true]);
assert.throws(()=>paymentRecord(["bad"]));
