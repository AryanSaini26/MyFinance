import {listings} from "./universe.mjs";
const id = name => document.getElementById(name);
const marketViews = new Set(["markets","stocks","strategies","performance","history","classic","replay"]);
const cad = cents => new Intl.NumberFormat("en-US",{style:"currency",currency:"CAD"}).format(cents/100);
const usd = cents => "US" + new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(cents/100);

// Keep fragment targets outside <details>. A browser may reopen a disclosure
// when the target is inside it, even after a click handler closes the menu.
const sunIcon = '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.9" fill="none" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32 1.41-1.41"/></svg>';
const moonIcon = '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.9" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';

function setupThemeToggle() {
  const btn = id("themeToggle");
  if (!btn) return;
  const apply = (light) => {
    if (light) document.documentElement.dataset.theme = "light";
    else delete document.documentElement.dataset.theme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = light ? "#f4f6fa" : "#0b1221";
    btn.innerHTML = light ? moonIcon : sunIcon;
    btn.setAttribute("aria-label", light ? "Switch to dark theme" : "Switch to light theme");
    btn.title = light ? "Dark mode" : "Light mode";
  };
  apply(document.documentElement.dataset.theme === "light");
  btn.onclick = () => {
    const nextLight = document.documentElement.dataset.theme !== "light";
    apply(nextLight);
    try { localStorage.setItem("mf-theme", nextLight ? "light" : "dark"); } catch {}
    window.dispatchEvent(new CustomEvent("mf-themechange", { detail: { light: nextLight } }));
  };
}

export function setupNavigation() {
  setupThemeToggle();
  setupSearch();
  const wide = matchMedia("(min-width:881px)");
  wide.onchange = () => arrange(document.body.dataset.view);
  const trigger = id("moreTools"), menu = id("toolsMenu");
  const summary = trigger.querySelector("summary");
  function placeMenu() {
    if (window.innerWidth <= 880) return;
    const r = summary.getBoundingClientRect();
    const headerRect = document.querySelector("header")?.getBoundingClientRect();
    const left = Math.round((headerRect ? headerRect.right : r.right) + 8);
    const maxTop = Math.max(16, window.innerHeight - Math.min(menu.offsetHeight || 420, window.innerHeight - 32) - 16);
    const top = Math.max(16, Math.min(Math.round(r.top), maxTop));
    menu.style.setProperty("--menu-left", left + "px");
    menu.style.setProperty("--menu-top", top + "px");
  }
  function close() { trigger.open = false; menu.hidden = true; }
  function focusPage() {
    const h = document.querySelector("#desk:not([hidden]) h1, #replaybody:not([hidden]) h1");
    if (h) {
      h.tabIndex = -1;
      h.focus({ preventScroll:true });
    }
  }
  trigger.ontoggle = () => {
    menu.hidden = !trigger.open;
    if (trigger.open) placeMenu();
  };
  window.addEventListener("resize", () => { if (trigger.open) placeMenu(); }, { passive: true });
  document.addEventListener("click", e => {
    if (trigger.contains(e.target)) return;
    const link = e.target.closest("a");
    if (link || !menu.contains(e.target)) close();
    if (link?.hash && link.href === location.href) {
      e.preventDefault();
      focusPage();
      window.scrollTo(0,0);
    }
  });
  document.addEventListener("focusin", e => {
    if (!trigger.contains(e.target) && !menu.contains(e.target)) close();
  });
  document.addEventListener("keydown", e => {
    if (e.key==="Escape" && trigger.open) {
      close();
      summary.focus();
    }
  });
  return { close, focusPage };
}

export function strategyRoute(marketRoute) {
  const ticker = marketRoute.split("/")[1];
  return ticker ? "#strategies/" + ticker : "#strategies";
}

// One set of investing links moves between the rail and the mobile workspace.
function arrange(page) {
  const wide = window.innerWidth > 880, links = id("marketNav");
  if (wide && links.previousElementSibling !== id("markets")) id("markets").after(links);
  if (!wide && links.parentNode !== id("main")) id("main").prepend(links);
  links.hidden = !wide && (page === "classic" || !marketViews.has(page));
  for (const link of id("toolsMenu").querySelectorAll("a")) {
    if (link.id === "guestStudy") continue;
    const section = link.hash.split("/")[0].slice(1);
    link.hidden = ["account","reconcile","status"].includes(section) ? wide :
      ["strategies","performance","history","replay"].includes(section) && !links.hidden;
  }
  const labels = id("toolsMenu").querySelectorAll("span");
  labels[1].hidden = wide;
  id("moreTools").classList.toggle("here", !wide && ["account","status","reconcile"].includes(page) || ["classic","study","household","payday","decisions"].includes(page));
}
export function syncNavigation(page,month,marketRoute,signed) {
  const area = page === "stocks" ? "markets" : page;
  id("guestStudy").hidden = signed;
  document.body.dataset.view = page;
  id("storageState").textContent = signed ? "Saved practice" : "Guest mode";
  id("markets").href = marketRoute;
  for (const key of ["budget","activity"]) id(key).href = "#" + key + "/" + month;
  for (const a of document.querySelectorAll("header nav > a")) {
    if (a.classList.contains("wide-nav") ? a.hash === "#" + page : a.id === area) a.setAttribute("aria-current","page");
    else a.removeAttribute("aria-current");
  }
  arrange(page);
  for (const a of document.querySelectorAll("#marketNav a, #toolsMenu a")) {
    const tab = a.hash.split("/")[0];
    if (tab === "#strategies")
      a.href = page === "strategies" ? location.hash : strategyRoute(marketRoute);
    if (tab === "#" + page)
      a.setAttribute("aria-current","page");
    else a.removeAttribute("aria-current");
  }
}

export function reviewMonth(root,state,month,batch,funds,example) {
  const plan = !example && month && state.months[month];
  const receipt = plan && batch?.month === month && batch.receipt;
  const held = funds.reserved ? " · "+usd(funds.reserved)+" reserved" : "";
  root.innerHTML = '<div class="review-line"><div><h2></h2><p></p></div><a></a></div>' +
    '<a class="review-line paper-line" href="#performance"><div><h2>Paper portfolio</h2><p>Simulated USD · separate from your budget</p></div><strong></strong></a>' +
    '<a class="review-line" href="#decisions"><div><h2>Decision replay</h2><p>Would a Brampton pass cover your commute? Check your travel days.</p></div><strong>Compare fares</strong></a>' +
    '<a class="review-line" href="#reconcile/split"><div><h2>Statement check</h2><p>Two statements total C$25 in groceries. Which purchases differ?</p></div><strong>Review statement</strong></a>';
  const link = root.querySelector("a");
  const lead = root.querySelector("h2"), detail = root.querySelector("p");
  if (receipt) {
    const {before,after} = receipt.impact;
    lead.textContent = "What changed in " + month;
    detail.textContent = "Last import · " + batch.entries.length + " posted. Available " +
      cad(before.available) + " → " + cad(after.available) +
      (after.low ? ". Lowest cash " + cad(before.low.cents) + " → " + cad(after.low.cents) + " on " + after.low.date + " · " + after.low.event : "");
    link.href = "#activity/"+month+"/review";
    link.textContent = "Review import";
  } else if (plan) {
    lead.textContent = "Monthly activity";
    detail.textContent = month + " · " + plan.expenses.length + " recorded · " + (plan.bills?.length||0) + " unpaid bills";
    link.href = "#activity/" + month;
    link.textContent = "Review activity";
  } else {
    lead.textContent = "First paycheque";
    detail.textContent = "Try an eight-week plan with your own dates.";
    link.href = "#payday";
    link.textContent = "Open example";
  }
  root.querySelector(".paper-line strong").textContent = usd(funds.cash) + " available" + held;
}

export function showExample(root,page,month) {
  const pay = page==="payday";
  const title = pay ? "First paycheque" : "Household update";
  root.innerHTML = '<div class="example-note"><span>Fictional example · separate from saved amounts</span><a href="#' +
    (pay?"budget":"activity") + "/" + month + '">Return to ' + (pay?"plan":"activity") +
    '</a></div><iframe class="example-frame" title="'+title+'" src="/'+page+'/?embedded=1"></iframe>';
}

// Use the current month and ticker routes, including unsaved workspace state.
// Searches stay in the tab. Only a chosen result changes the route.
function setupSearch() {
  const dialog = id("quick");
  const input = dialog.querySelector("input");
  const results = dialog.querySelector("nav");
  const status = dialog.querySelector("p");
  const shortcut = id("jump").querySelector("kbd");
  if (!/Mac|iPhone|iPad/.test(navigator.platform)) shortcut.textContent = "Ctrl K";
  const destinations = [
    ["Overview", "#overview", "cash forecast"],
    ["Compare paydays", "#overview/compare", "forecast late paycheque delay risk"],
    ["Purchase calendar", "#overview/calendar", "spending room find date"],
    ["Posting delays", "#reconcile/dates", "late posting bank dates duplicates"],
    ["Competing charges", "#reconcile/overlap", "posting delays same amount duplicates"],
    ["Statement check", "#reconcile", "compare bank csv reconciliation"],
    ["Club close", "#reconcile/club", "reimbursement claims decision club ledger"],
    ["Order exposure", "#reconcile/exposure", "pending cancellation paper shares"],
    ["Duplicate purchases", "#reconcile/bank", "bank review duplicates"],
    ["Paper order replay", "#reconcile/fills", "fill duplicate cancellation"],
    ["Portfolio review", "#reconcile/portfolio", "investment transfer split handoff"],
    ["Decision replay", "#decisions", "commute brampton transit ttc presto fares pass"],
    ["Subscription costs", "#decisions/subscriptions", "annual monthly renewal"],
    ["Card rewards", "#decisions/cards", "credit fee cash back"],
    ["Broker costs", "#decisions/investing", "investment forex commission"],
    ["Transfer matching", "#decisions/transfers", "brokerage monthly currency"],
    ["Paper alternatives", "#decisions/replay", "compare investment decisions"],
    ["Monthly plan", "budget", "bills savings income"],
    ["Activity", "activity", "expenses transactions import csv"],
    ["Markets", "markets", "crypto trading price"],
    ["Paper portfolio", "#performance", "returns"],
    ["Trade history", "#history", "orders receipts"],
    ["Strategy lab", "#strategies", "backtest"],
    ["Investment practice", "#replay", "investment replay"],
    ["First paycheque", "#payday", "example"],
    ["Household replay", "#household", "example"],
    ["Account & privacy", "#account", "export save sign"],
    ["Service health", "#status", "uptime reliability postgres"],
    ["Classic terminal", "#classic", "stocks"],
    ["Pitch review", "/myfinance/committee/pitch/", "committee vote practice fill"],
    ["Monthly brokerage check", "/myfinance/committee/month/", "reconcile csv holdings"],
    ["Usability study", "#study", "feedback test"],
    ...Object.entries(listings).map(([key, [exchange, name]]) => [key+" · "+name, "#stocks/"+key, exchange+" stocks"]),
    ...["BTC","ETH","SOL","LINK","AVAX"].map(s=>[s, "#markets/"+s, "crypto"])
  ];
  function show() {
    const query = input.value.trim().toLowerCase();
    const matches = destinations.filter(([name, dest, tags]) => (dest !== "#study" || !id("guestStudy").hidden) &&
      query.split(/\s+/).every(q => (name+" "+tags).toLowerCase().includes(q)));
    results.replaceChildren(...matches.slice(0,14).map(([name, dest])=>{
      const a = document.createElement("a");
      a.href = dest.startsWith("#") || dest.startsWith("/") ? dest : id(dest).hash;
      a.textContent = name;
      a.onclick = () => dialog.close();
      return a;
    }));
    results.scrollTop = 0;
    status.textContent = !matches.length ? "No matches. Try a page name or stock symbol." :
      matches.length > 14 ? "Showing the first 14 results. Type to narrow the list." : matches.length + (matches.length===1 ? " result" : " results");
  }
  function launch() {
    if (document.querySelector("dialog[open]")) return;
    input.value = "";
    show();
    dialog.showModal();
    input.focus();
  }
  id("jump").onclick = launch;
  dialog.querySelector("button").onclick = () => dialog.close();
  dialog.onclick = e => {if (e.target === dialog) dialog.close()};
  input.oninput = show;
  dialog.onkeydown = event => {
    if (event.isComposing) return;
    if (event.key === "Escape") { event.preventDefault();dialog.close();return; }
    const here = document.activeElement;
    if (event.key==="Enter" && here===input) {
      event.preventDefault();
      results.firstElementChild?.click();
    }
    if (!["ArrowUp","ArrowDown"].includes(event.key)) return;
    event.preventDefault();
    const options = [input,...results.children];
    options[(options.indexOf(here)+(event.key==="ArrowUp"?-1:1)+options.length)%options.length].focus();
  };
  document.addEventListener("keydown", event => {
    if (event.key.toLowerCase()==="k" && (event.ctrlKey||event.metaKey)) {
      event.preventDefault();
      if (dialog.open) dialog.close();
      else launch();
    }
  });
}
