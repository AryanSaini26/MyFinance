import { example, project, sampleMonth as month } from "./cashflow.mjs";
import { compareStatement, postBatch, undoBatch } from "./statement.mjs";
import { decision } from "./settlement.mjs";

// Exercise the same CSV detector, pay, amend, receipt and reversal as a local
// import. No file, account, session or transport is available in this view.
const phone = `Account ID,Transaction ID,Date,Amount,Category,Merchant,Status
sample,feb,2027-02-14,-78,Bills,Mobile,Posted
sample,mar,2027-03-14,-80,Bills,Mobile,Posted
sample,apr,2027-04-14,-82,Bills,Mobile,Posted
sample,hold,2027-05-15,-80,Bills,Mobile,Pending
sample,may,2027-05-16,-88,Bills,Mobile,Posted`;
const money = n => (n<0?"−":"")+"C$"+(Math.abs(n)/100).toLocaleString("en-CA");
const day = iso => new Date(iso+"T12:00").toLocaleDateString("en-CA",{month:"short",day:"numeric"});
const charge = compareStatement(phone,month,[]).rows[0];

export function billTimelines(trial) {
  const {day:due, amount, kind} = charge.recurring;
  const periods = ["2027-05","2027-06","2027-07"];
  const months = Object.fromEntries(periods.map(m=>[m,{
    income:324000,goal:0,limits:Array(6).fill(0),expenses:[],
    bills:[{id:crypto.randomUUID(),day:m+due.slice(7),kind,amount}]
  }]));
  const base = {months};
  const forecast = state => project(month, {...example,weekly:trial.weekly ?? example.weekly},
    state.months,trial.horizon ?? 30,trial.delay ?? 0,trial.extra ?? 0,trial.extraDate);
  const original = forecast(base);
  const offer = (choice,reason) => {
    const [state,batch] = postBatch(base,month,{rows:[decision(charge,choice,kind,reason)]});
    const result = forecast(state);
    return {state,batch,result,delta:result.out-original.out};
  };
  return {original,base,linked:offer(months[month].bills[0].id,"Confirmed payee"),
    separate:offer("purchase","Separate charge")};
}

export function billReview(host,trial,refresh) {
  const model = billTimelines(trial);
  const {original,linked,separate} = model;
  const closing = day(original.days.at(-1).date);
  const button = (key, label, option) => {
    const {result,delta} = option;
    const after = result.days[13].balance;
    return `<button type="button" data-bill="${key}" aria-pressed="${trial.bill === key}">
      <span>${label}<i aria-hidden="true"></i></span>
      <strong>+${money(delta)} <small>out</small></strong>
      <span>${key==="linked"?"Replace May 14":"Keep both dates"}</span>
      <span>May 14 close <b>${money(after)}</b></span>
      <span>${closing} close <b>${money(result.balance)}</b></span>
      <span>Low · ${day(result.low.date)} <b class="${result.gap?"loss":""}">${money(result.low.balance)}</b></span>
    </button>`;
  };
  const open = location.hash === "#activity/bills" || host.querySelector("details")?.open;
  const selected = model[trial.bill];
  const title = selected ? trial.bill==="linked" ? "Bill settled" : "Separate purchase" :
    trial.bill==="due" ? "C$80 reserved" : "Review a phone bill";
  host.innerHTML = `<details class="bill-review" ${open?"open":""}>
    <summary><i class="round"><svg class="mf-icon" aria-hidden="true"><use href="#i-receipt-text"/></svg></i>
      <span><b>${title}</b><small>C$88 · May 16</small></span>
      <span>${selected?"Receipt":"Compare"}</span></summary>
    <div class="br-inside">
      <div class="br-run"><span>Feb 14<b>C$78</b></span><span>Mar 14<b>C$80</b></span><span>Apr 14<b>C$82</b></span><span>May 14<b>C$80 plan</b></span></div>
      <p><b>C$80 monthly</b> from three prior bills. May 15 is pending. ${selected ? "Only the posted charge counts." : "Does May 16 settle the bill?"}</p>
      <div class="br-baseline"><span>Bill only · ${closing} close</span><b>${money(original.balance)}</b></div>
      <div class="br-options" role="group" aria-label="Compare with the monthly bill">
        ${button("linked","Link bill",linked)}${button("separate","Keep separate",separate)}</div>
      <div class="br-notice" role="status">${selected ?
        (trial.bill==="linked" ? "May 14 released · one payment on May 16." : "May 14 stays reserved · May 16 is another expense.") :
        trial.bill==="due" ? "Reservation restored. No charge counted." : "Preview only. Choose a timeline to update the sample."}
        Includes C$80 on June 14 and July 14 in longer forecasts. No money moves.</div>
      <div class="br-actions">${selected?'<button id="undoBill">Undo</button>':""}
      ${trial.bill?'<button id="clearBill">Remove sample bill</button>':""}
      <a href="#overview">View forecast →</a></div>
    </div></details>`;
  const commit = (key,months,focus) => {
    trial.bill = key;
    trial.receipt = model[key]?.batch;
    trial.months = months;
    refresh();
    billReview(host,trial,refresh);
    host.querySelector(focus).focus({preventScroll:true});
  };
  const find = s=>host.querySelector(s);
  for (const button of host.querySelectorAll("[data-bill]")) button.onclick = () => {
    const key = button.dataset.bill;
    commit(key,model[key].state.months,'[data-bill="'+key+'"]');
  };
  if (selected) find("#undoBill").onclick = () =>
    commit("due",undoBatch({months:trial.months},trial.receipt).months,"[data-bill]");
  if (trial.bill) find("#clearBill").onclick = () => commit(undefined,undefined,"summary");
}
