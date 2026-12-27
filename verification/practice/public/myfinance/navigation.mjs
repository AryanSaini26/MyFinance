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
    if (meta) meta.content = light ? "#f6f7f9" : "#090c10";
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

export function syncNavigation(page,month,marketRoute,signed) {
  const market = marketViews.has(page);
  const area = market ? "markets" : page==="payday" ? "budget" : page==="household" ? "activity" : page;
  document.body.dataset.view = page;
  id("storageState").textContent = signed ? "Saved practice" : "Guest mode";
  id("markets").href = marketRoute;
  for (const key of ["budget","activity"]) id(key).href = "#" + key + "/" + month;
  for (const a of document.querySelectorAll("header nav > a")) {
    if (a.id === area) a.setAttribute("aria-current","page");
    else a.removeAttribute("aria-current");
  }
  id("moreTools").classList.toggle("here",["account","status","reconcile"].includes(page));
  id("marketNav").hidden = !market;
  id("marketNav").querySelector("a").href = marketRoute;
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
    '<a class="review-line" href="#reconcile"><div><h2>Statement check</h2><p>Find a missing C$50 transfer in a sample statement.</p></div><strong>Check balances →</strong></a>';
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
