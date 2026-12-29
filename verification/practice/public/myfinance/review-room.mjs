import { groups, fixture } from "./review-cases.mjs";
import { importPurchases, orderReview, portfolioReview } from "./review-engine.mjs";

const money = (n, unit = "C") => n === null ? "Pending" :
  (n < 0 ? "−" : "") + unit + "$" + (Math.abs(n) / 100).toLocaleString("en-CA", {
    minimumFractionDigits:n % 100 ? 2 : 0, maximumFractionDigits:2,
  });
const usd = n => money(n, "US");
const signed = n => (n > 0 ? "+" : "") + money(n);
const line = (title, value) => `<div><span>${title}</span><b>${value}</b></div>`;
const routes = { bank:"Purchases", fills:"Fills", portfolio:"Portfolio" };
const questions = {
  bank:"Was the purchase made twice?",
  fills:"How many shares did the order fill?",
  portfolio:"Where did the extra C$523 come from?",
};
const reviewer = { bank:importPurchases, fills:orderReview, portfolio:portfolioReview };
const verdicts = {
  checked:"Matches the closing record", review:"Evidence needed",
  manual:"Reviewer decision", mismatch:"Closing records disagree", open:"Replay in progress",
};
const icon = name => `<svg class="mf-icon" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const download = (filename, contents) => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(contents,null,2)+"\n"], {type:"application/json"}));
  a.download = filename;
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href), 1000);
};

function observation(kind, event) {
  if (kind === "bank") return [
    event.merchant + " · " + money(event.cents),
    `${event.date} · ${event.source}${event.replaces ? " replaces "+event.replaces : ""}${event.uncertain ? " · IDs changed" : ""}`,
  ];
  if (kind === "fills") return event.type === "cancel" ?
    ["Cancel "+event.shares+" shares","Confirmation "+event.id] :
    ["Fill "+(event.id ?? "unidentified"), `${event.shares} × ${usd(event.price)}${event.replaces ? " · revises "+event.replaces : ""}`];
  switch (event.type) {
    case "deposit": return ["Cash deposit", signed(event.CAD)];
    case "split": return ["Stock split", event.ratio+" for 1 · both accounts"];
    case "out": return ["Account A sent "+event.shares+" shares", "Transfer "+event.transfer];
    case "in": return ["Account B received "+event.shares+" shares", "Transfer "+event.transfer];
    case "mark": return ["Closing price and FX",usd(event.price)+" · "+money(event.rate)+" per US$1"];
    case "dividend": return ["Account A · late dividend",usd(event.USD)];
  }
}

function comparisons(kind, item, result) {
  const { actual, naive, naiveCash, deposits, bridge, start, inTransit, status } = result;
  if (kind === "bank") {
    return line("Opening cash",money(item.opening.CAD)) + line("Posted purchases",result.posted.length) +
      line("Cash spent",money(item.opening.CAD-actual.CAD)) + line("Cash remaining",money(actual.CAD)) +
      line("Expected close",item.expected.CAD === null ? "Unknown" : money(item.expected.CAD));
  }
  if (kind === "fills") {
    const row = (label, shares, cash) => `<div class="lr-position"><span>${label}</span><b>${shares}</b><b>${cash}</b></div>`;
    return row("Method","Shares","Cash") + row("All messages",naive,usd(naiveCash)) +
      row("By execution ID",actual.shares,usd(actual.USD)) +
      row("Paper close",item.expected.shares,usd(item.expected.USD)) +
      line("Cancelled shares",actual.cancelled+" of "+item.expected.cancelled) +
      line("Unaccounted shares",result.remaining);
  }
  return line("Opening value",money(start)) + line("Cash added",signed(deposits)) +
    (bridge ? line("Currency movement",signed(bridge.fx)) + line("Price movement",signed(bridge.market)) +
      (item.id === "june" ? line("Dividend",signed(bridge.income)) : "") +
      line("Investment change",signed(bridge.net)) : line("Investment change","Unverified")) +
    line(status==="open" ? "Current value" : "Rebuilt close", money(actual.value)) +
    line("Statement close",money(item.expected.value)) +
    line("Shares in A / B",actual.source+" / "+actual.destination) +
    (inTransit ? line("Awaiting receipt",inTransit+" shares") : "");
}
function handoff(item, result, choice) {
  return { schema:"myfinance.handoff.v1", fictional:true, meeting:item.id, decision:choice,
    status:result.status, close:result.actual, unresolved:result.inTransit,
    next:item.id === "gap" ? "meeting" : item.id === "meeting" ? "june" : null };
}

// Only published fictional states are transferable. No names, free text,
// external URL or supplied balance can become part of a rendered handoff.
export function readHandoff(text) {
  const data = JSON.parse(text);
  const item = groups.portfolio.find(c=>c.id===data.meeting);
  if (item && ["verified","review"].includes(data.decision)) {
    const expected = handoff(item,portfolioReview(item),data.decision);
    if (JSON.stringify(expected) === JSON.stringify(data)) return expected;
  }
  throw Error("Unrecognized handoff");
}

export function reviewRoom(root,kind) {
  if (!document.getElementById("lrStyles")) {
    const css = document.createElement("link");
    css.id = "lrStyles";
    css.rel = "stylesheet";
    css.href = "/myfinance/review-room.css?v=61";
    document.head.append(css);
  }
  const cases = groups[kind];
  const isBank = kind === "bank", isOrder = kind === "fills", isClub = kind === "portfolio";
  const choices = new Map();
  const votes = new Map();
  let item = cases[0], cursor = item.events.length, result, token = 0;
  const get = sel => root.querySelector(sel);
  root.innerHTML = `<div class="lr">
    <div class="lr-nav" role="navigation" aria-label="Review examples">
      ${Object.entries(routes).map(([key,label])=>`<a href="#reconcile/${key}" ${key===kind?'aria-current="page"':''}>${label}</a>`).join("")}
      <a href="#reconcile/club">Club close</a>
      <a href="#reconcile/exposure">Order exposure</a>
      <a href="#reconcile">CSV check</a>
    </div>
    <div class="lr-intro">
      <div><h2 id="lrQuestion">${questions[kind]}</h2>
        <p>Fictional records only. No account changes.</p></div>
      <label>Scenario<select id="lrCase">${cases.map(c=>`<option value="${c.id}">${c.name}</option>`).join("")}</select></label>
    </div>
    <section class="lr-paper" aria-labelledby="lrQuestion">
      <div class="lr-context"></div>
      <div id="lrSummary"></div>
      <div class="lr-controls">
        <button id="lrBack">Back</button>
        <label for="lrCursor" id="lrStep"></label>
        <input id="lrCursor" min="0" type="range" step="1" aria-label="Replay timeline">
        <button id="lrNext" class="primary">Replay</button>
      </div>
      <div class="lr-grid">
        <div class="lr-book">
          <div class="lr-head"><span>${isClub?"Account activity":"Delivery log"}</span><span>${isOrder?"Shares":isClub?"Value":"Cash"}</span></div>
          <ol id="lrEvents"></ol>
          <div id="lrMeta"></div>
          ${isBank?`<details id="lrLabels"><summary>Change the original labels</summary>
            <label>Category<select id="lrCategory"><option>Groceries</option><option>Dining</option><option>Supplies</option></select></label>
            <label>Practice note<select id="lrMemo"><option>Study group</option><option>Club meeting</option><option>Roommates</option></select></label>
          </details>`:""}
        </div>
        <div class="lr-result">
          <div id="lrAnswer" role="status" aria-atomic="true"></div>
          <div id="lrComparison"></div>
          <div id="lrDecision" hidden>
            <p>What does the receipt show?</p>
            <button data-choice="same">Same purchase</button>
            <button data-choice="separate">Another purchase</button>
            <button data-choice="undo">Clear decision</button>
          </div>
        </div>
      </div>
    </section>
    ${isClub ? `<section class="lr-transfer">
      <h3>Pass the review to a classmate</h3>
      <p>Choose a conclusion and download the handoff. The next reviewer can open it here and continue with the next record.</p>
      <div class="lr-actions"><button data-vote="verified">Figures agree</button><button data-vote="review">Need more evidence</button>
      <button id="lrSave" class="primary">Save handoff</button>
      <button id="lrLoad">Open handoff</button>
      <input type="file" accept=".json" id="lrFile" aria-label="Fictional handoff" hidden></div>
      <p id="lrNote" role="status"></p>
      <button id="lrContinue" hidden></button>
    </section>` : ""}
    <div class="lr-end"><button id="lrDownload">Download case JSON</button>
      <p>Includes the original events and expected results. Excludes label changes and decisions.</p>
      <a href="${isBank?"#reconcile/split":isOrder?"#markets":"#performance"}">${isBank?"Compare two statements":isOrder?"Open paper trading":"View paper portfolio"}</a>
    </div>
  </div>`;

  const range = get("#lrCursor"), next = get("#lrNext"), back = get("#lrBack");
  function render() {
    token++;
    const updated = isBank ? structuredClone(item) : item;
    if (isBank) {
      // The dropdowns are fixed practice choices, never arbitrary user text.
      updated.events[0].note = get("#lrMemo").value;
      updated.events[0].category = get("#lrCategory").value;
    }
    result = reviewer[kind](updated,cursor,choices);
    const ended = cursor === item.events.length;
    const { log, status, actual } = result;
    const summary = get("#lrSummary");
    summary.textContent = isBank ? (result.held ? "Unconfirmed · "+money(actual.CAD)+" booked cash remains" :
      money(item.opening.CAD-actual.CAD)+" spent · "+result.posted.length+" posted") :
      isOrder ? result.naive+" shares by message · "+actual.shares+" by execution ID" :
      result.bridge ? signed(result.bridge.net)+" from investments · "+signed(result.deposits)+" from deposits" :
      result.inTransit ? "Unverified · "+result.inTransit+" shares awaiting receipt" : "Account value · "+money(actual.value);
    get("#lrStep").textContent = "Step "+cursor+" of "+item.events.length;
    range.max = item.events.length;
    range.value = cursor;
    range.setAttribute("aria-valuetext",get("#lrStep").textContent);
    next.textContent = ended ? "Replay" : "Next";
    if (!cursor && document.activeElement === back) next.focus();
    back.disabled = !cursor;

    get("#lrQuestion").textContent = item.id === "june" ? "Why did cash arrive in the old account?" : questions[kind];
    get(".lr-context").textContent = isBank ? "Opening cash C$100 · Debits only" :
      isOrder ? "Buy 100 shares · Limit US$10 · Initial bid US$9.99 / ask US$10 · No fees" :
      `${item.opening.source+item.opening.destination} shares at ${usd(item.opening.price)} · ${money(item.opening.rate)} per US$1 · No fees or taxes`;
    get("#lrEvents").innerHTML = item.events.map((e,i)=>{
      const [name,detail] = observation(kind,e);
      const event = log[i];
      const value = !event ? "Waiting" : isOrder ? event.shares : money(isClub ? event.value : event.CAD);
      return `<li><button data-step="${i+1}" ${i+1===cursor?'aria-current="step"':""}>
        <span>${e.restart?"Reconnect · ":""}${name}<small>${detail}</small></span>
        <span>${value}<small>${event?.action??"Not yet applied"}</small></span></button></li>`;
    }).join("");
    get("#lrMeta").textContent = isBank && result.posted[0] ?
      "Original details kept · "+result.posted[0].category+" · “"+result.posted[0].note+"”" :
      isOrder && cursor ? `Last cash movement ${usd(log.at(-1).delta)} · ${usd(actual.USD)} remaining` :
      isClub ? `Cash across both accounts · ${money(actual.CAD)} and ${usd(actual.USD)}` : "";
    get("#lrComparison").innerHTML = comparisons(kind,item,result);
    if (isClub && result.bridge) {
      const value = get("#lrComparison");
      const proof = document.createElement("p");
      proof.textContent = "FX uses the opening US dollar value. Price movement and any income use the closing exchange rate.";
      value.append(proof);
    }
    const answer = get("#lrAnswer");
    answer.dataset.state = status;
    const reason = !ended ? cursor ? "Latest report · "+log.at(-1).action+". Advance to compare with the close." :
      "Opening snapshot. Advance one event at a time." : status==="manual" ?
      "Your decision sets this practice balance. Clear it to reopen the review." : item.reason;
    answer.innerHTML = `<h3>${icon(status==="checked"?"check":"receipt-text")}${verdicts[status]}</h3><p>${reason}</p>`;
    get("#lrDecision").hidden = !ended || !item.alternatives?.length;
    for(const button of root.querySelectorAll("[data-choice]")) {
      const selected = choices.get(log.at(-1)?.key);
      if (button.dataset.choice==="undo") button.disabled = !selected;
      else button.setAttribute("aria-pressed",String(button.dataset.choice===selected));
    }
    if(isClub) {
      const choice = votes.get(item.id);
      for(const b of root.querySelectorAll("[data-vote]")) {
        b.disabled = !ended;
        b.setAttribute("aria-pressed",String(b.dataset.vote===choice));
      }
      get("#lrSave").disabled = !ended || !choice;
      const cont = get("#lrContinue");
      cont.hidden = !ended || !choice || item.id === "june";
      cont.textContent = item.id === "gap" ? "Add the receiving record" : "Continue to June";
      get("#lrNote").textContent = !ended ? "Finish the replay to record a decision." :
        !choice ? "" : (choice==="verified") === (status==="checked") ? "Your decision agrees with the evidence." :
        "Your decision differs from the evidence. Recheck the transfer and both closing balances.";
    }
  }

  function select(id) {
    item = cases.find(c=>c.id===id);
    get("#lrCase").value = id;
    cursor = item.events.length;
    render();
  }
  if (isBank) {
    get("#lrMemo").onchange = get("#lrCategory").onchange = render;
  }
  get("#lrCase").onchange = e=>select(e.target.value);
  get("#lrEvents").onclick = e=>{
    const row = e.target.closest("[data-step]");
    if (!row) return;
    cursor = Number(row.dataset.step);
    render();
    get('[data-step="'+cursor+'"]').focus({preventScroll:true});
  };
  back.onclick = ()=>{ cursor = Math.max(0,cursor-1); render(); };
  next.onclick = ()=>{ cursor = cursor===item.events.length ? 0 : cursor+1; render(); };
  range.oninput = ()=>{ cursor=Number(range.value); render(); };
  for(const b of root.querySelectorAll("[data-choice]")) b.onclick = ()=>{
    const key = result.log.at(-1)?.key;
    if (!key) return;
    if (b.dataset.choice==="undo") {
      choices.delete(key);
      get("[data-choice]").focus();
    } else choices.set(key,b.dataset.choice);
    render();
  };
  get("#lrDownload").onclick = ()=>download("MyFinance-"+item.id+".json",fixture(item));
  if(isClub) {
    for(const b of root.querySelectorAll("[data-vote]")) b.onclick = ()=>{
      votes.set(item.id,b.dataset.vote);
      render();
    };
    get("#lrContinue").onclick = ()=>{
      select(handoff(item,result,votes.get(item.id)).next);
      get("#lrCase").focus();
    };
    get("#lrSave").onclick = ()=>download("MyFinance-handoff-"+item.id+".json", handoff(item,result,votes.get(item.id)));
    get("#lrLoad").onclick = ()=>get("#lrFile").click();
    get("#lrFile").onchange = async e=>{
      const file = e.target.files[0];
      e.target.value = "";
      if (!file) return;
      const sequence = ++token;
      try {
        if (file.size > 4096) throw Error();
        const data = readHandoff(await file.text());
        if (sequence!==token || !root.isConnected) return;
        votes.set(data.meeting,data.decision);
        select(data.meeting);
        get("#lrNote").textContent = "Handoff opened. "+get("#lrNote").textContent;
        get("#lrCase").focus();
      } catch {
        if(sequence===token) get("#lrNote").textContent = "Choose an unchanged MyFinance handoff JSON. Your review is unchanged.";
      }
    };
  }
  render();
}
