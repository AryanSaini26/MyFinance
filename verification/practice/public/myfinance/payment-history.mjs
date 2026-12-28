// No account identifiers, CSV rows or balances are stored. The only inputs
// are choices on two fixed fictional payments. Each tab must see the prior
// revision before writing, even when undoing an older link.
const entries = [
  {day:"2027-05-16", amount:5000, kind:4},
  {day:"2027-05-20", amount:1000, kind:4},
];
const cad = n => "C$"+n/100;
const key = "may";
export function replay(events) {
  const linked=[false,false];
  let total=8000;
  const timeline=[];
  for(const action of events){
    const index=["first","second"].indexOf(action);
    if(index>=0)linked[index]=!linked[index];
    else if(action==="adjust")total=total===8000?7500:8000;
    else throw Error("Unknown sample action");
    const due=total-entries.reduce((a,p,i)=>a+(linked[i]?p.amount:0),0);
    timeline.push({due,text:index<0?"Invoice corrected to "+cad(total):cad(entries[index].amount)+(linked[index]?" linked":" unlinked")});
  }
  return {linked,total,timeline,due:timeline.at(-1)?.due??8000};
}

function update(previous,action) {
  return new Promise((resolve,reject)=>{
    const db=indexedDB.open("myfinance-demo-links-v1",1);
    db.onupgradeneeded=()=>db.result.createObjectStore("samples");
    db.onerror=()=>reject(Error("storage"));
    db.onblocked=()=>reject(Error("storage"));
    db.onsuccess=()=>{
      const connection=db.result;
      try{
        const tx=connection.transaction("samples",action?"readwrite":"readonly");
        const table=tx.objectStore("samples");
        const read=table.get(key);
        let next,stale=false;
        tx.onabort=()=>reject(Error(stale?"changed":"storage"));
        tx.oncomplete=()=>resolve(next);
        read.onsuccess=()=>{
          const {version=0,events=[]}=read.result??{};
          if(!Number.isSafeInteger(version)||!Array.isArray(events)||events.length>1000||
            !events.every(e=>["adjust","first","second"].includes(e))){tx.abort();return}
          next={events,version};
          if(!action)return;
          if(previous!==version){stale=true;tx.abort();return}
          if(events.length>=1000&&action!=="reset"){tx.abort();return}
          next={version:version+1,events:action==="reset"?[]:[...events,action]};
          table.put(next,key);
        };
      }catch(e){reject(e)}finally{connection.close()}
    };
  });
}

export async function paymentHistory(host,trial,base,refresh,exit,forecast){
  let current;
  host.innerHTML='<section class="pay-record" aria-label="Two payments"><p role="status">Opening sample history…</p><button type="button">Back to comparison</button></section>';
  const panel=host.firstChild;
  panel.querySelector("button").onclick=exit;
  const paint=async action=>{
    for(const button of panel.querySelectorAll("button"))button.disabled=true;
    try{
      current=await update(current?.version,action);
    }catch(error){
      if(!panel.isConnected)return;
      panel.innerHTML='<p role="alert">'+(error.message==="changed"?
        'Another tab changed this bill. Your edit was not saved.':
        'This browser could not save the example. You can still compare a single charge.')+'</p><button type="button" data-refresh>Reload bill</button> <button type="button" data-back>Back</button>';
      panel.querySelector("[data-refresh]").onclick=()=>paint();
      panel.querySelector("[data-back]").onclick=exit;
      return;
    }
    if(!panel.isConnected)return;
    const {events}=current;
    const {linked,total,timeline,due}=replay(events);
    const months=structuredClone(base.months);
    const bill=months["2027-05"];
    bill.expenses=structuredClone(entries);
    bill.bills[0].amount=due;
    Object.assign(trial,{months,bill:"history",receipt:undefined,remaining:due});
    refresh();
    const cash=forecast({months});
    const label=i=>i?"second":"first";
    const option=(p,i)=>`<div class="ph-payment">
      <div><b>May ${p.day.slice(-2)} · ${cad(p.amount)}</b><small>${linked[i]?"Linked to phone bill":"Separate expense"}</small></div>
      <div><button type="button" data-edit="${label(i)}" aria-label="${linked[i]?"Unlink":"Link"} ${cad(p.amount)} payment">${linked[i]?"Unlink":"Link"} ${cad(p.amount)}</button><small>${cad(due+(linked[i]?p.amount:-p.amount))} due after</small></div></div>`;
    panel.innerHTML=`<div class="ph-header"><b>May phone bill</b><button type="button" data-back>Back</button></div>
     <div class="ph-amount" role="status"><strong>${cad(due)}</strong> still due</div>
     <div class="ph-track" aria-hidden="true"><i style="width:${100*(total-due)/total}%"></i></div>
     <div class="ph-meta"><span>${cad(total-due)} linked</span><span>${cad(total)} invoice</span></div>
     <p>Both charges are posted. Unlinking a payment restores the amount due without removing the debit.</p>
     ${entries.map(option).join("")}
     <div class="ph-bottom"><button type="button" data-edit="adjust">Correct total to ${total===8000?"C$75":"C$80"}</button><a href="#overview">View forecast →</a></div>
     <p class="ph-low">Lowest balance · ${cad(cash.low.balance)} on ${new Date(cash.low.date+"T12:00").toLocaleDateString("en-CA",{month:"short",day:"numeric"})}</p>
     <div class="ph-header"><b>Review history</b>${timeline.length?'<button type="button" data-edit="reset">Reset links</button>':""}</div>
     ${timeline.length?`<ol reversed>${timeline.slice(-5).reverse().map(t=>`<li>${t.text} · ${cad(t.due)} due</li>`).join("")}</ol>`:"<p>Link a payment to see your first receipt.</p>"}
     <small>Sample only. Saved in this browser until you reset the links.${timeline.length>5?" Showing the latest five edits.":""}</small>`;
    panel.querySelector("[data-back]").onclick=exit;
    for(const b of panel.querySelectorAll("[data-edit]"))b.onclick=()=>paint(b.dataset.edit);
    panel.querySelector(action&&action!=="reset"?'[data-edit="'+action+'"]':'[data-edit="first"]').focus({preventScroll:true});
  };
  await paint();
}
