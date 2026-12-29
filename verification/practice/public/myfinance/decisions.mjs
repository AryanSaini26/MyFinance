import { dayOK } from "./cashflow.mjs";
import {
  bankRows,
  encodePlan,
  estimate,
  examples,
  monthDates,
  openPlan,
  paperChoices,
  reconcilePlan,
  sampleFare,
  weekday,
} from "./decision-model.mjs";
import { cap } from "./bank-file.mjs";
import { tape } from "./replay.mjs";

const money = (n, symbol = "C$") =>
  (n < 0 ? "−" : "") +
  symbol +
  (Math.abs(n) / 100).toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const usd = (n) => money(n, "US$");
const dayLabel = (d) =>
  new Date(d).toLocaleDateString("en-CA", { month: "short", day: "numeric", timeZone: "UTC" });
const labelMap = {
  transit: "Transit",
  subscriptions: "Subscriptions",
  cards: "Cards",
  investing: "Broker fees",
  transfers: "Transfers",
  replay: "Paper decisions",
};
const sections = {
  transit: [
    "Does a monthly pass pay off?",
    "Compare a full month of adult fares. Choose where each journey starts.",
  ],
  subscriptions: [
    "Pay now or month by month?",
    "Compare one non-refundable year with the months you expect to use. Enter prices after tax.",
  ],
  cards: [
    "Is the annual fee worth it?",
    "Compare one year of cash back at the same eligible spend. Assume the balance is paid in full.",
  ],
  investing: [
    "How much would switching cost?",
    "Compare one year of fees at the same average balance and trading volume. Enter all amounts in CAD.",
  ],
};
const labels = {
  subscriptions: {
    monthly: "Monthly price ($)",
    activation: "Monthly plan start fee ($)",
    annual: "Annual price ($)",
    months: "Months of use (1–12)",
  },
  cards: {
    spend: "Annual spend ($)",
    basic: "No-fee cash back (%)",
    premium: "Paid cash back (%)",
    fee: "Annual fee ($)",
    limit: "Paid card spend cap ($)",
  },
  investing: {
    assets: "Average balance ($)",
    converted: "Total converted ($)",
    trades: "Orders per year",
    transfer: "Switching cost ($)",
    currentFee: "Current fee / order ($)",
    newFee: "New fee / order ($)",
    currentRate: "Current annual cost (%)",
    newRate: "New annual cost (%)",
    currentFx: "Current FX fee (%)",
    newFx: "New FX fee (%)",
  },
};
const pair = (name, value) => `<div class="dv-pair"><span>${name}</span><strong>${value}</strong></div>`;
const show = (node, text) => {
  node.textContent = text;
};
function dataFile(name, body) {
  const anchor = document.createElement("a");
  const src = URL.createObjectURL(new Blob([body], { type: "application/json" }));
  anchor.href = src;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(src), 2000);
}
export async function decisionView(root, section, cache, readReplay, months) {
  if (!document.getElementById("decisionStyles")) {
    const link = document.createElement("link");
    link.id = "decisionStyles";
    link.rel = "stylesheet";
    link.href = "/myfinance/decisions.css?v=64";
    document.head.append(link);
  }
  const kind = Object.hasOwn(labelMap, section) ? section : "transit";
  root.innerHTML = `<div class="dv"><nav class="dv-nav" aria-label="Decision types">
      ${Object.entries(labelMap)
        .map(
          ([key, name]) =>
            `<a href="#decisions${key === "transit" ? "" : "/" + key}" ${key === kind ? 'aria-current="page"' : ""}>${name}</a>`,
        )
        .join("")}
    </nav><div id="dvBody"></div></div>`;
  const body = root.querySelector("#dvBody");
  if (kind === "transfers") {
    body.textContent = "Opening transfer check…";
    const { transferView } = await import("./transfer-match.mjs");
    if (body.isConnected) return transferView(body);
  } else if (kind === "replay") {
    replayView(body, readReplay());
  } else {
    const draft = (cache[kind] ??= {
      input: kind === "transit" ? sampleFare() : { ...examples[kind] },
      sample: true,
      saved: null,
    });
    planner(body, kind, draft, months);
  }
}
function transitMarkup() {
  const agency = `<option value="B">Brampton</option><option value="T">TTC</option><option value="-">No trip</option>`;
  return `<div class="dv-fields">
      <label>Travel month<input id="dvMonth" type="month" placeholder="YYYY-MM" min="2026-03" max="2099-12" required></label>
      <label>Current payment<select id="dvMethod"><option value="presto">PRESTO</option><option value="bank">Bank card</option></select></label>
      <label>First ride out<select id="dvOut">${agency}</select></label>
      <label>First ride back<select id="dvBack">${agency}</select></label>
    </div>
    <div class="dv-row dv-roster"><h3 id="dvCount"></h3><button id="dvWeekdays">Weekdays</button><button id="dvClear">Clear</button></div>
    <div id="dvWeek" aria-hidden="true">${["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((d) => `<span>${d}</span>`).join("")}</div>
    <div id="dvDates" role="group" aria-label="Travel days"></div>
    <p>Toggle a date to add or remove a shift. Changing the month selects weekdays.</p>
    <p>Use the same card or device. Each return starts after two hours. Connections within two hours qualify for One Fare.</p>`;
}
function assumptions(kind) {
  if (kind === "transit")
    return `<details><summary>Fare rules and limits</summary>
    <p>Adult CAD rates checked in December 2026. The calculation assumes an existing PRESTO card for pass options, passes purchased in time and no other journeys, including partial weeks across month boundaries. Switch payment methods only at the start of the month.</p>
    <p>Brampton rates from February 9, 2026. Stored value costs C$3.55 per start up to 12 each Monday–Sunday. Debit and credit cost C$4.75 without that limit. Compare C$39.50 per week against C$148.50 per calendar month.</p>
    <p>TTC starts cost C$3.30. Starting September 2026 the first 47 eligible starts in one calendar month are charged. A Brampton pass does not cover trips starting on the TTC after the transfer window.</p>
    <p>Excludes GO, cash, other discounts, special TTC passes and card costs. Future months use the same published rates. Check current prices and sales dates before buying.</p>
    <p><a href="https://www.brampton.ca/EN/residents/transit/Fares/Pages/TransitFares.aspx" target="_blank" rel="noopener noreferrer">Brampton fares</a> · <a href="https://www.brampton.ca/EN/residents/transit/Fares/Pages/PRESTO.aspx" target="_blank" rel="noopener noreferrer">Transfers</a> · <a href="https://www.ttc.ca/Fares-and-passes/Fares-types-and-discounts" target="_blank" rel="noopener noreferrer">TTC cap</a></p></details>`;
  return `<details><summary>Assumptions and exclusions</summary><p>${
    {
      subscriptions:
        "Pay the start fee once with the first monthly payment. Assume free cancellation on renewal, no refunds, no promotions, no other charges and no credit for unused prepaid months.",
      cards:
        "Rewards apply to the same annual eligible spending. Spending above the paid card’s cap earns no additional cash back. The no-fee card is uncapped. Round annual cash back once to the nearest cent. Excludes interest, welcome bonuses, taxes and redemption restrictions.",
      investing:
        "Use all-in commissions, annual rates and the total CAD equivalent exchanged across all conversions. Each modeled percentage cost rounds once to cents. Switching costs apply once. Excludes price movements, returns, taxes, minimums and rebates. This is a cost comparison only.",
    }[kind]
  }</p></details>`;
}
function planner(root, kind, draft, months) {
  const transit = kind === "transit";
  const { input } = draft;
  const [title, caption] = sections[kind];
  root.innerHTML = `<div class="dv-intro"><div><h2>${title}</h2><p>${caption}</p></div>
    <div class="dv-row"><label id="dvStatus" for="dvExample"></label>
      ${
        transit
          ? `<select aria-label="Load a travel example" id="dvExample">
        <option value="">Examples</option><option value="commute">Brampton to TTC</option>
        <option value="monthly">Local · 6 / 6 / 5 / 5</option><option value="weekly">Local · 6 / 6 / 6 / 4</option>
      </select>`
          : `<button id="dvExample">Reset example</button>`
      }</div></div>
    <section class="dv-panel"><div id="dvFinding" aria-live="polite" aria-atomic="true"></div>
      <div class="dv-split"><div class="dv-editor">
        ${
          transit
            ? transitMarkup()
            : `<div class="dv-fields">${Object.entries(labels[kind])
                .map(
                  ([k, v]) =>
                    `<label>${v}<input id="dv-${k}" inputmode="${["trades", "months"].includes(k) ? "numeric" : "decimal"}" autocomplete="off" maxlength="12"></label>`,
                )
                .join("")}</div>`
        }
        <p id="dvError" role="alert"></p>
      </div><div class="dv-proof">
        <div id="dvBreakdown"></div>
        <div class="dv-row dv-plan"><label>Compare later<select id="dvOption"></select></label><button id="dvKeep" class="primary">Keep plan</button></div>
        <p>Keep the chosen option in this tab. Download a copy for your next statement.</p>
      </div></div>
    </section>
    <div id="dvSaved"></div>
    <div class="dv-row dv-files"><button id="dvOpen">Open saved plan</button>
       <input hidden type="file" id="dvPlanFile" accept=".json,application/json">
       <p>${labelMap[kind]} only. Plan files contain your assumptions${transit ? " and travel dates" : ""}. Bank rows stay out of the file.</p>
    </div>
    <p id="dvProblem" role="alert"></p>
    ${assumptions(kind)}
    <p class="dv-footer"><a href="#budget">Monthly plan</a> · <a href="#reconcile">Statement check</a> · <a href="#decisions/replay">Compare paper decisions</a></p>`;
  const get = (id) => root.querySelector("#dv" + id);
  let changed = false,
    valid = false,
    fileEpoch = 0;
  const update = (edited = true) => {
    if (edited) {
      draft.sample = false;
      fileEpoch++;
    }
    show(get("Status"), draft.sample ? "Fictional example" : "Your scenario");
    try {
      const result = estimate(kind, input);
      show(get("Error"), "");
      const choice = get("Option");
      const keep = changed ? choice.value : draft.choice;
      choice.replaceChildren(...result.options.map((o) => new Option(o.name, o.id)));
      choice.value = result.options.some((o) => o.id === keep) ? keep : result.best.id;
      if (!result.options.some((o) => o.id === keep)) {
        draft.choice = null;
        changed = false;
      }
      show(get("Finding"), finding(kind, result));
      get("Breakdown").innerHTML = breakdown(kind, result, input);
      valid = kind !== "transit" || result.days > 0;
    } catch (e) {
      valid = false;
      show(get("Error"), e.message);
      show(get("Finding"), "Check the plan details");
      get("Breakdown").replaceChildren();
      get("Option").replaceChildren();
    }
    get("Keep").disabled = get("Option").disabled = !valid;
    show(get("Keep"), draft.saved ? "Replace plan" : "Keep plan");
  };
  get("Option").onchange = () => {
    changed = true;
    draft.choice = get("Option").value;
  };
  const fieldIds = ["out", "back", "method"];
  function dates() {
    const box = get("Dates");
    box.replaceChildren();
    if (!input.month) return;
    let all;
    try {
      all = monthDates(input.month);
    } catch {
      return;
    }
    all.forEach((d, i) => {
      const b = document.createElement("button"),
        n = i + 1;
      if (!i) b.style.gridColumnStart = String(weekday(d) + 1);
      b.textContent = String(n);
      b.setAttribute(
        "aria-label",
        new Date(d).toLocaleDateString("en-CA", { dateStyle: "full", timeZone: "UTC" }),
      );
      b.setAttribute("aria-pressed", String(input.days.includes(n)));
      b.dataset.day = String(n);
      b.onclick = () => {
        input.days = input.days.includes(n)
          ? input.days.filter((v) => v !== n)
          : [...input.days, n].sort((a, b) => a - b);
        b.setAttribute("aria-pressed", String(input.days.includes(n)));
        countDays();
        update();
      };
      box.append(b);
    });
  }
  function countDays() {
    show(get("Count"), input.days.length + " travel " + (input.days.length === 1 ? "day" : "days"));
  }
  function setMonth(month) {
    input.month = month;
    try {
      input.days = sampleFare("commute", month).days;
    } catch {
      input.days = [];
    }
    countDays();
    dates();
    update();
  }
  function redraw() {
    if (transit) {
      get("Month").value = input.month;
      for (const k of fieldIds) get(k[0].toUpperCase() + k.slice(1)).value = input[k];
      countDays();
      dates();
    } else for (const key of Object.keys(labels[kind])) get("-" + key).value = input[key];
    update(false);
  }
  function reset(next) {
    fileEpoch++;
    Object.assign(input, next);
    changed = false;
    draft.choice = null;
    draft.sample = true;
    redraw();
  }
  if (transit) {
    get("Month").oninput = (e) => setMonth(e.target.value);
    get("Weekdays").onclick = () => setMonth(input.month);
    get("Clear").onclick = () => {
      input.days = [];
      countDays();
      dates();
      update();
    };
    for (const k of fieldIds)
      get(k[0].toUpperCase() + k.slice(1)).onchange = (e) => {
        input[k] = e.target.value;
        update();
      };
    get("Example").onchange = (e) => {
      if (e.target.value) reset(sampleFare(e.target.value));
      e.target.value = "";
    };
  } else {
    for (const key of Object.keys(labels[kind]))
      get("-" + key).oninput = (e) => {
        input[key] = e.target.value;
        update();
      };
    get("Example").onclick = () => reset(examples[kind]);
  }
  function present() {
    const saved = get("Saved");
    saved.replaceChildren();
    show(get("Keep"), draft.saved ? "Replace plan" : "Keep plan");
    if (!draft.saved) return;
    // Detach the old review so a late File.text() can never replace new evidence.
    const reviewRoot = document.createElement("div");
    saved.append(reviewRoot);
    review(reviewRoot, draft, months, () => {
      fileEpoch++;
      draft.saved = null;
      present();
      get("Open").focus();
    });
  }
  function save(plan) {
    draft.saved = plan;
    show(get("Problem"), "");
    present();
    get("SavedTitle").focus();
  }
  get("Keep").onclick = () => {
    fileEpoch++;
    if (valid) save(openPlan(encodePlan(kind, input, get("Option").value), kind));
  };
  get("Open").onclick = () => get("PlanFile").click();
  get("PlanFile").onchange = async (e) => {
    const [file] = e.target.files;
    e.target.value = "";
    if (!file) return;
    const num = ++fileEpoch;
    try {
      if (file.size > 8192) throw Error("Choose a plan under 8 KB.");
      const plan = openPlan(await file.text(), kind);
      if (num !== fileEpoch || !root.isConnected) return;
      Object.assign(input, plan.input);
      draft.choice = plan.choice;
      draft.sample = false;
      changed = false;
      redraw();
      save(plan);
    } catch (err) {
      if (num === fileEpoch && root.isConnected) show(get("Problem"), "Plan unchanged. " + err.message);
    }
  };
  redraw();
  present();
}

function finding(kind, r) {
  if (kind === "transit") {
    if (!r.days) return "Choose your first travel day";
    const delta = r.options.find((o) => o.id === "pass").cost - r.best.cost;
    if (r.best.id === "pass")
      return "Monthly saves " + money(r.gap) + " over " + r.second.name.toLowerCase();
    if (delta === 0) return "The monthly pass ties with " + r.best.name;
    if (r.best.id === "mix") return "Weekly mix saves " + money(delta) + " over monthly";
    return "Pay per ride and save " + money(delta) + " vs monthly.";
  }
  return r.gap === 0
    ? "Both choices cost the same"
    : r.best.name + " saves " + money(r.gap) + " over a year";
}
function fareChart(result) {
  const ceiling = Math.max(...result.options.map((o) => o.cost), 1);
  return `<div class="dv-chart">${result.options
    .map(
      (o) => `<div class="dv-fare" data-best="${o.cost === result.best.cost}">
      ${pair(o.name, money(o.cost))}
      <div class="dv-track" aria-hidden="true"><i style="width:${((o.cost - result.ttc) / ceiling) * 100}%"></i><i style="width:${(result.ttc / ceiling) * 100}%"></i></div>
    </div>`,
    )
    .join("")}</div>
    <div class="dv-legend"><span>Brampton</span><span>TTC</span></div>`;
}
function breakdown(kind, r, input) {
  if (kind === "transit") {
    if (!r.days)
      return "<h3>No journeys selected</h3><p>Choose travel dates to see full-month costs. Valid transfers do not need separate dates.</p>";
    const base = r.options.find((o) => o.id === r.baseline);
    return `<h3>${r.days ? "Monthly cost by option" : "Monthly comparison"}</h3>
      ${fareChart(r)}
      <p>${r.ttcStarts ? `${r.ttcPaid} paid TTC ${r.ttcPaid === 1 ? "start" : "starts"} cost ${money(r.ttc)} with every option. ${r.ttcPaid < r.ttcStarts ? "The TTC cap covers " + (r.ttcStarts - r.ttcPaid) + " more." : ""}` : "All journeys start in Brampton."}</p>
      <p>${r.btPaid} paid Brampton starts on PRESTO cost ${money(r.bt)}. ${r.btStarts > r.btPaid ? `The weekly limit covers ${r.btStarts - r.btPaid} more.` : ""} ${r.passes ? `Use ${r.passes} weekly ${r.passes === 1 ? "pass" : "passes"} for the mix.` : "No weekly pass lowers this total."}</p>
      ${base.cost > r.best.cost ? `<p>Compared with ${base.name} you’d keep ${money(base.cost - r.best.cost)} this month.</p>` : ""}
      ${
        r.days
          ? `<details><summary>Which weeks need a pass?</summary>
        <p>Compare Brampton starts only. The lower weekly cost wins on each line, before comparing the total to a monthly pass.</p>
        ${r.weeks.map((w) => pair(`${dayLabel(w.monday)} · ${w.count} ${w.count === 1 ? "start" : "starts"}`, (w.pass ? "Pass " : "Balance ") + money(w.best))).join("")}
      </details>`
          : ""
      }
      ${input.month > "2026-12" ? '<p class="dv-note">Projection at December 2026 rates. Check for changes before purchase.</p>' : ""}`;
  }
  const [a, b] = r.options;
  if (kind === "subscriptions")
    return `<h3>Cost over 12 months</h3>
    ${pair(r.months + " × " + money(r.monthly) + " + " + money(r.start), money(a.cost))}
    ${pair("Prepaid year", money(b.cost))}
    <p>${r.firstBetter ? "Prepaying costs less starting in month " + r.firstBetter + "." : "Prepaying is never cheaper in the first year."} Monthly billing leaves you free to cancel.</p>`;
  if (kind === "cards")
    return `<h3>Cash back after fees</h3>
    ${pair("No-fee card", money(-a.cost))}
    ${pair("Paid card rewards", money(r.paidRewards))}
    ${pair("Annual fee", money(-r.fee))}
    ${pair("Paid card net", money(-b.cost))}
    <p>${money(r.uncovered)} of spend exceeds the paid card’s cap. A negative net means the fee exceeds the rewards.</p>`;
  return `<h3>First-year costs</h3>${pair("Stay", money(a.cost))}${pair("Switch", money(b.cost))}
    <p>With no repeat transfer fee, ${r.later === 0 ? "annual costs match." : (r.later > 0 ? "switching" : "staying") + " saves " + money(Math.abs(r.later)) + " per year after year one."}</p>
    <details><summary>Fees by broker</summary>
      ${r.options.map((o) => `<h4>${o.name}</h4>${pair("Trading", money(o.commissions))}${pair("Annual cost", money(o.management))}${pair("Currency", money(o.fx))}${pair("Transfer", money(o.transfer))}`).join("")}
    </details><p><a href="#decisions/transfers">Check transfers across statements</a></p>`;
}

function review(root, draft, months, remove) {
  const plan = draft.saved;
  const { kind, input, choice } = plan;
  const result = estimate(kind, input);
  const selected = result.options.find((o) => o.id === choice);
  const get = (id) => root.querySelector("#dv" + id);
  const m = kind === "transit" ? input.month : "";
  const budget = Object.entries(months)
    .filter(([key, v]) => v.expenses?.length && dayOK(key + "-01") && (!m || key === m))
    .sort(([a], [b]) => b.localeCompare(a));
  root.innerHTML = `<div class="dv-kept">
      <div class="dv-row"><h3 tabindex="-1" id="dvSavedTitle">Kept plan · ${selected.name}</h3>
        <button id="dvSave">Download plan</button><button id="dvForget">Forget plan</button></div>
      <p>${m ? m + " · " + result.days + " travel days" : "12 months"} · Expected net cost <strong>${money(selected.cost)}</strong>${kind === "cards" ? " (rewards reduce the cost)" : ""}. Further edits stay separate until you replace this plan.</p>
      <h3>How did it turn out?</h3>
      <p>Choose the relevant entries. ${kind === "cards" ? "Include only fees and credited rewards." : kind === "investing" ? "Only compare posted fees, excluding investments and transferred principal." : kind === "transit" ? "Compare fare charges and passes. A PRESTO top-up can cover other months and cannot establish which trips you took." : "Include fees, renewals and refunds."}</p>
      <div class="dv-row dv-sources"><button id="dvCsv">Open bank CSV</button>
        <input type="file" hidden id="dvBank" accept=".csv,text/csv">
        <button id="dvTrial">Try sample postings</button>
        ${budget.length ? `<select id="dvActivity" aria-label="Copy monthly plan expenses"><option value="">Plan expenses</option>${budget.map(([key]) => `<option>${key}</option>`).join("")}</select>` : ""}
        <button id="dvDiscard" hidden>Clear rows</button>
      </div>
      <details id="dvManual"><summary>Enter one posting by hand</summary>
        <div class="dv-fields">
          <label>Posted on<input id="dvPosted" type="date" placeholder="YYYY-MM-DD"></label>
          <label>Amount in CAD<input id="dvAmount" inputmode="decimal" placeholder="0.00" autocomplete="off" maxlength="12"></label>
          <label>Direction<select id="dvDirection"><option value="charge">Charge</option><option value="refund">Refund or reward</option></select></label>
          <button id="dvAdd">Add posting</button>
        </div>
        <p>Use up to 200 entries. Switching between manual, sample, budget or CSV entries replaces the current rows.</p><p id="dvManualError" role="alert"></p>
      </details>
      <div id="dvReview" role="status"></div>
      <div id="dvData"></div>
      <details><summary>Supported statements and privacy</summary>
        <p>One account, up to 500 KB. Use Date, Amount, Currency with YYYY-MM-DD posting dates. Negative amounts are charges. Omitted currency means CAD. Recognized RBC and Wealthsimple Cash layouts also work. Up to 200 posted nonzero CAD entries. Pending, zero and USD rows are excluded.</p>
        <p>Use one row once. Check adjustments and repeats yourself. If a grouped charge spans multiple plans, prepare separate rows locally or leave it undecided. Dates show when the bank posted each entry. An optional service date documents when it applied.</p>
        <p>Statement rows clear on leaving this view or replacing the plan. Files stay in this tab unless you download a plan. This check never edits your bank or budget.</p></details></div>`;
  get("Save").onclick = () => dataFile("myfinance-" + kind + ".json", encodePlan(kind, input, choice));
  let epoch = 0,
    manual = [];
  function clear() {
    ++epoch;
    manual = [];
    show(get("ManualError"), "");
    get("Amount").value = get("Posted").value = "";
    get("Direction").value = "charge";
    get("Data").onchange = null;
    get("Data").replaceChildren();
    get("Discard").hidden = true;
    show(get("Review"), "");
  }
  get("Forget").onclick = () => {
    clear();
    remove();
  };
  get("Discard").onclick = () => {
    clear();
    get("Csv").focus();
  };
  function draw({ rows, ignored }, label) {
    if (!rows.length || rows.length > 200) throw Error("Use a statement with 1 to 200 postings.");
    const data = get("Data");
    get("Discard").hidden = false;
    data.innerHTML = `<p>${label} · ${rows.length} entries · ${ignored} excluded. A positive cost is a charge. A negative cost is a credit.</p>
        <div class="dv-postings">${rows
          .map(
            ({ line, posted, cost }, i) => `<div class="dv-posting">
          <div><strong>${money(cost)}</strong><p>Row ${line} · Posted ${posted}</p></div>
          <label>Applies to this plan<select data-posting="${i}" aria-label="Row ${line} attribution">
            <option value="unknown">Unsure</option><option value="include">Include</option><option value="ignore">Exclude</option></select></label>
          <label>Service date<input type="date" data-service="${i}" aria-label="Row ${line} service date" disabled></label>
        </div>`,
          )
          .join("")}</div>`;
    rows.forEach((row, i) => {
      data.querySelector(`[data-posting="${i}"]`).value = row.scope;
      const input = data.querySelector(`[data-service="${i}"]`);
      input.disabled = row.scope !== "include";
      input.value = row.service;
    });
    function total() {
      try {
        const r = reconcilePlan(plan, rows);
        const range = r.low !== r.high ? money(r.low) + " to " + money(r.high) : money(r.low);
        if (!r.included && !r.unresolved)
          return show(get("Review"), "All rows excluded. Include at least one entry to compare.");
        const diff =
          r.deltaLow > 0
            ? "At least " + money(r.deltaLow) + " over plan."
            : r.deltaHigh < 0
              ? "At least " + money(-r.deltaHigh) + " under plan."
              : "The plan falls inside that range.";
        const final =
          r.deltaLow === 0
            ? "Matches the plan."
            : money(Math.abs(r.deltaLow)) + (r.deltaLow > 0 ? " over plan." : " under plan.");
        show(
          get("Review"),
          r.unresolved
            ? `Possible net cost ${range}. ${diff} ${r.unresolved} undecided.`
            : `Net cost of included rows ${range}. ${final}`,
        );
      } catch (err) {
        show(get("Review"), err.message);
      }
    }
    data.onchange = (e) => {
      const { posting, service } = e.target.dataset;
      if (posting != null) {
        rows[posting].scope = e.target.value;
        data.querySelector(`[data-service="${posting}"]`).disabled = e.target.value !== "include";
      } else if (service != null) rows[service].service = e.target.value;
      total();
    };
    total();
  }
  get("Add").onclick = () => {
    const date = get("Posted").value,
      price = get("Amount").value;
    if (!dayOK(date) || !/^\d{1,9}(?:\.\d{1,2})?$/.test(price) || !Number(price))
      return show(
        get("ManualError"),
        "Enter a posting date and a positive CAD amount with up to two decimal places.",
      );
    if (manual.length === 200) return show(get("ManualError"), "Use up to 200 entries.");
    const sign = get("Direction").value === "charge" ? "-" : "";
    const [row] = bankRows("Date,Amount\n" + date + "," + sign + price).rows;
    if (!manual.length) clear();
    manual.push({ ...row, line: manual.length + 1, scope: "include" });
    draw({ rows: manual, ignored: 0 }, "Manual postings");
    get("Posted").value = date;
    get("Amount").value = "";
    get("Amount").focus();
    show(get("ManualError"), "");
  };
  if (get("Activity"))
    get("Activity").onchange = (e) => {
      const key = e.target.value;
      e.target.value = "";
      if (!key) return;
      clear();
      const rows = months[key].expenses.map((entry, i) => ({
        line: i + 1,
        posted: entry.day,
        cost: entry.amount,
        scope: "unknown",
        service: "",
      }));
      try {
        reconcilePlan(plan, rows);
        draw({ rows, ignored: 0 }, "Read-only plan expenses");
      } catch (err) {
        show(get("Review"), err.message);
      }
    };
  get("Trial").onclick = () => {
    clear();
    const date = m ? result.monthEnd : "2026-10-31";
    const next = new Date(+new Date(date) + 86400000).toISOString().slice(0, 10);
    const amount = selected.cost || 100;
    const parts = [amount, 350];
    draw(
      {
        ignored: 0,
        rows: parts.map((cost, i) => ({
          cost,
          posted: i && dayOK(next) ? next : date,
          line: i + 2,
          scope: "unknown",
          service: "",
        })),
      },
      "Fictional postings",
    );
  };
  get("Csv").onclick = () => get("Bank").click();
  get("Bank").onchange = async (e) => {
    const [file] = e.target.files;
    e.target.value = "";
    if (!file) return;
    clear();
    const current = epoch;
    show(get("Review"), "Reading your statement locally…");
    try {
      if (file.size > cap) throw Error("Choose a CSV of at most 500 KB.");
      const body = await file.text();
      if (current !== epoch || !root.isConnected) return;
      draw(bankRows(body), "Local statement");
    } catch (err) {
      if (current === epoch && root.isConnected) show(get("Review"), err.message);
    }
  };
}

function replayView(root, current) {
  const actual = current.state[0] > 0;
  const run = actual ? current : { state: [6, 21, 5], series: tape, instrument: "sample" };
  const [steps, , original] = run.state;
  const source =
    run.instrument === "sample" ? "Synthetic USD" : run.instrument + " · Kraken historical USD";
  root.innerHTML = `<div class="dv-intro"><div><h2>What if one decision changed?</h2>
      <p>${actual ? "Your replay" : "Fictional replay"} · ${source} · ${steps} of 6 decisions · Through ${run.series[83 + 20 * steps].d}</p>
      </div><a href="#replay">${actual ? "Return to replay" : "Start a replay"}</a></div>
    <div class="dv-panel">
      <div id="dvFinding" role="status"></div><div class="dv-split">
      <div class="dv-editor"><h3>Compare ending balances</h3>
      <p>The same US$10,000 start, next-close fills and fees apply to every alternative.</p>
      <label class="dv-fees">Cost per change · <strong id="dvFeeText"></strong>
        <input type="range" min="0" max="100" step="1" value="${original}" id="dvBps"></label>
      <div id="dvBalances"></div><button id="dvOriginal">Restore original fee</button>
      <p>Only this comparison changes. The original run stays intact.</p></div>
      <div class="dv-proof"><h3>Change one target at a time</h3><p>Each row flips just that decision. Later targets stay as recorded, so the next trade and its fee may change too.</p>
      <div id="dvFlips"></div></div></div></div>
      <p class="dv-footer">Comparisons stop at the last completed step. They use known prices in hindsight and cannot predict live orders or returns. A basis point is 0.01%.</p>`;
  const get = (id) => root.querySelector("#dv" + id);
  function recalc() {
    const fee = Number(get("Bps").value);
    const { selected, trend, cash, flips } = paperChoices(run, fee);
    const diff = selected.account - selected.hold;
    show(
      get("Finding"),
      diff === 0
        ? "Level with buy and hold"
        : usd(Math.abs(diff)) + (diff > 0 ? " ahead of" : " behind") + " buy and hold",
    );
    show(get("FeeText"), fee + " bps");
    get("Original").disabled = fee === original;
    get("Balances").innerHTML =
      pair(actual ? "Your replay" : "Sample replay", usd(selected.account)) +
      pair("Buy and hold", usd(selected.hold)) +
      pair("21-day trend", usd(trend.account)) +
      pair("Stay in cash", usd(cash)) +
      pair("Replay fees", usd(selected.fees));
    get("Flips").innerHTML = flips
      .map(
        (f) => `<div>${pair(f.decision + " · " + (f.invested ? "Invest" : "Cash"), usd(f.alternative))}
      <p>Instead of “${f.action}” · ${f.delta === 0 ? "Same result" : usd(Math.abs(f.delta)) + (f.delta > 0 ? " higher" : " lower")}</p></div>`,
      )
      .join("");
  }
  get("Bps").oninput = recalc;
  get("Original").onclick = () => {
    get("Bps").value = String(original);
    recalc();
  };
  recalc();
}
