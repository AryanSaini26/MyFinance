import { setupNavigation, syncNavigation, strategyRoute, reviewMonth, showExample } from "./navigation.mjs";
import { count as countVisit } from "./signals.mjs";
import { strategyChoices } from "./strategies.mjs?v=33";
import { listings } from "./universe.mjs";
import {
  coin,
  ribbons,
  drawTape,
  assetLinks,
  tape,
  incident,
} from "./studio.mjs?v=40";
incident();
setInterval(incident, 120000);
import { forecastView } from "./forecast.mjs";
import { paperFunds } from "./performance.mjs";
import {
  open,
  free,
  styles,
  pinned,
  remaining,
  skipReason,
} from "./orders.mjs";
import {
  switcher,
  stockPanel,
  unavailableMarket,
  classicPanel,
  pendingOrders,
} from "./panels.mjs?v=30";
import {
  reviewTrades,
  orderRows,
  monthRows,
  reflected,
} from "./review.mjs?v=35";
import {
  resultsPanel,
  categoryBars,
  wireEntry,
  monthOverview,
} from "./workspace.mjs?v=35";
import { isStock } from "./ledger.mjs";
import {
  names,
  kinds,
  blank,
  validMonth,
  portfolio,
  gross,
  fee,
  apply,
  fresh,
} from "./ledger.mjs";
import { stream } from "./feed.mjs?v=31";
import { closeSummary, marketName, matchingCloses } from "./candles.mjs";
const $ = (id) => document.getElementById(id);
const put = (id, s) => {
  if ($(id) && $(id).textContent !== s) $(id).textContent = s;
};
const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});
const money = (c) => usd.format(c / 100);
const price = (n) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: n < 100e6 ? 5 : 2,
  }).format(n / 1e6);
const units = (u) =>
  new Intl.NumberFormat("en-US", { maximumFractionDigits: 6 }).format(u / 1e6);
const localDay = () => {
  const d = new Date();
  return new Date(+d - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
};
const time = (t) =>
  new Date(t).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
const stat = (label, val, id = "") =>
  "<div><dt>" +
  label +
  "</dt><dd " +
  (id ? 'id="' + id + '"' : "") +
  ">" +
  val +
  "</dd></div>";
function csv(name, lines) {
  const el = document.createElement("a");
  el.href = URL.createObjectURL(
    new Blob([lines.map((row) => row.join(",")).join("\r\n")], {
      type: "text/csv",
    }),
  );
  el.download = "myfinance-" + name + ".csv";
  el.click();
  setTimeout(() => URL.revokeObjectURL(el.href), 2000);
}
export function mountDesk({ ask, expire }) {
  let monthlyEditor;
  let lastStatement, trial = {}, watchScope, watch = {pins: new Set()};
  const navigation = setupNavigation();
  let selectedMonth, marketRoute = "#markets";
  let stableRoute = location.hash,
    state = blank(),
    revision = "new",
    signed = false,
    locked = true,
    failed = false,
    epoch = 0,
    stop = () => {},
    page,
    symbol,
    period,
    month,
    side = "buy",
    current = null,
    filter = "",
    horizon = 0,
    pending = false,
    dirty = false;
  const ch =
    typeof BroadcastChannel !== "undefined"
      ? new BroadcastChannel("mf-practice")
      : null;
  // A price alone can be a draft. Switching order types keeps the old
  // inputs in the DOM, but hidden fields must not pause checks indefinitely.
  function editing() {
    const kind = $("orderType")?.value || "";
    const entered = (id) => {
      const field = $(id);
      return field && (field.value !== "" || field.validity.badInput);
    };
    return dirty || $("modal").open || entered("qty") || $("thesis")?.value ||
      (kind.includes("limit") && entered("limitPx")) ||
      (kind.includes("stop") && entered("stopPx"));
  }
  function status(msg = "") {
    if ($("panel")) {
      $("panel").inert = locked;
      $("panel").setAttribute("aria-busy", String(locked));
    }
    put(
      "sync",
      locked
        ? "Updating…"
        : failed
          ? "Refresh required"
          : signed
            ? dirty
              ? "Unsaved edits"
              : "Saved to account"
            : "",
    );
    put("feedback", msg);
    if ($("feedback")) {
      $("feedback").hidden = !msg;
      if (msg && window.scrollY > 230) {
        if (page === "budget" || page === "activity") window.scrollTo({ top: 0, behavior: "instant" });
        else $("feedback").scrollIntoView({ block: "nearest" });
      }
    }
    for (const el of document.querySelectorAll("#desk [data-write]"))
      el.disabled = locked || failed;
    if ($("refresh")) $("refresh").disabled = locked;
  }
  async function api(data) {
    const h = { "X-Practice": "1", "Content-Type": "application/json" };
    if (data) h["If-Match"] = '"' + revision + '"';
    const r = await fetch("/api/practice/account", {
      method: data ? "POST" : "GET",
      headers: h,
      cache: "no-store",
      signal: AbortSignal.timeout(13000),
      body: data ? JSON.stringify(data) : undefined,
    });
    const b = await r.json().catch(() => null);
    if (
      r.ok &&
      (!b || typeof b.revision !== "string" || (!b.state && !b.unchanged))
    )
      throw new TypeError("Incomplete response.");
    if (!b)
      throw Object.assign(Error("Service unavailable."), { status: r.status });
    if (!r.ok) throw Object.assign(Error(b.error || ""), { status: r.status });
    return b;
  }
  function logout() {
    expire();
    session(false);
    status("Session ended. Sign in again to restore your saved data.");
  }
  async function session(on, announce = false) {
    trial = {};
    if (on !== signed || announce || !on) {
      watchScope = undefined;
      watch = {pins: new Set()};
    }
    const firstLoad = epoch === 0;
    const n = ++epoch;
    const settle = () => {
      if (!firstLoad || !location.hash || ["#overview/compare", "#overview/calendar", "#overview/day"].includes(location.hash) || location.hash.endsWith("/schedule")) return;
      requestAnimationFrame(() => {
        if (epoch === n && (document.activeElement === document.body ||
            document.activeElement.matches("header nav a,footer a,h1"))) {
          window.scrollTo(0, 0);
          navigation.focusPage();
        }
      });
    };
    pending = false;
    if ($("modal").open) $("modal").close();
    stop();
    signed = on;
    lastStatement = null;
    state = blank();
    revision = "new";
    locked = on;
    failed = false;
    dirty = false;
    if (announce) ch?.postMessage("identity");
    if (!on) {
      render();
      settle();
      return;
    }
    render();
    try {
      const result = await api();
      if (n !== epoch) return;
      if (watchScope !== result.watchScope) watch = {pins: new Set()};
      watchScope = result.watchScope;
      state = result.state;
      revision = result.revision;
    } catch (e) {
      if (n !== epoch) return;
      if (e.status === 401) return logout();
      failed = true;
    }
    if (n === epoch) {
      locked = false;
      render(failed ? "Couldn’t load the account. Refresh to retry." : "");
      settle();
    }
  }
  async function commit(action, success, q) {
    if (locked || failed) return;
    const n = epoch;
    locked = true;
    status();
    try {
      const preview = apply(state, action, q);
      if (signed) {
        const result = await api(action);
        if (n !== epoch) return;
        revision = result.revision;
        state = result.state ?? state;
        ch?.postMessage("changed");
      } else {
        state = preview;
        if (action.type === "clear" && action.month === lastStatement?.month) lastStatement = null;
      }
      dirty = false;
      locked = false;
      render(success);
    } catch (e) {
      if (n !== epoch) return;
      locked = false;
      if (e.status === 401) return logout();
      const uncertain =
        !e.status && (e.name !== "Error" || e instanceof TypeError);
      if (signed && (e.status === 412 || uncertain || e.status >= 500)) {
        // A timed-out POST might have committed. Resolve it with a read, never
        // with a second write. A conflict is reviewed against the new version.
        const reconcile = async () => {
          if (n !== epoch || locked) return;
          locked = true;
          status("Checking the saved account…");
          let latest;
          try {
            latest = await api();
          } catch (readError) {
            if (n !== epoch) return;
            if (readError.status === 401) return logout();
            locked = false;
            failed = true;
            status("Couldn’t confirm the save. Check again before retrying.");
            // Keep the original form intact until the read succeeds. A retry
            // must never send the original write a second time.
            if (!$("panel") || !$("feedback")) return;
            $("panel").inert = true;
            const retry = document.createElement("button");
            retry.id = "reviewChanges";
            retry.textContent = "Check again";
            retry.onclick = reconcile;
            $("feedback").append(" ", retry);
            return;
          }
          if (n !== epoch) return;
          locked = false;
          failed = false;
          pending = false;
          if (reflected(latest.state, action)) {
            state = latest.state;
            revision = latest.revision;
            dirty = false;
            render("Confirmed in the saved account. No second write was sent.");
            return;
          }
          if (
            action.month === month &&
            (page === "budget" || page === "activity") &&
            (["expense", "bill", "plan", "amend"].includes(action.type) ||
              (action.type === "schedule" && action.flow))
          ) {
            const target = action.target || action.type;
            const live = latest.state.months[month];
            const list = target === "bill" ? "bills" : "expenses";
            if (
              (live || target === "plan") &&
              (action.type !== "amend" ||
                live?.[list]?.some((r) => r.id === action.id))
            ) {
              const what = live
                ? "The saved plan has " +
                  money(live.income) +
                  " income, " +
                  money(live.goal) +
                  " in savings and " +
                  live.expenses.length +
                  " expenses."
                : "No plan is saved yet.";
              const warning =
                action.type === "amend"
                  ? "The saved entry is " +
                    money(live[list].find((r) => r.id === action.id).amount) +
                    ". "
                  : target === "schedule" && live.flow
                    ? "The saved calendar starts with " + money(live.flow.opening) +
                      " and a first payday of " + live.flow.payday + ". "
                    : "";
              const info =
                e.status === 412
                  ? "Another device changed your account."
                  : "The last save could not be confirmed.";
              status(info + " Your draft is still here.");
              const review = document.createElement("button");
              review.id = "reviewChanges";
              review.textContent = "Review latest";
              $("feedback").append(" ", review);
              // A new edit can reuse the same form for a different entry.
              // Never attach that draft to the previous entry's request ID.
              const panel = $("panel");
              const invalidate = (event) => {
                if (review.isConnected) {
                  if (event.type !== "reset" && !event.target.closest("[data-adjust]")) return;
                  status("Account changed elsewhere. Review any new edits before saving.");
                }
                panel.removeEventListener("reset", invalidate);
                panel.removeEventListener("click", invalidate);
              };
              panel.addEventListener("reset", invalidate);
              panel.addEventListener("click", invalidate);
              review.onclick = () =>
                ask(
                  "Review the latest month",
                  what +
                    " " +
                    warning +
                    "Open your draft against these values, then review before saving. Nothing will be sent now.",
                  "Keep my draft",
                  () => {
                    if (n !== epoch || !review.isConnected || locked) return;
                    // Capture edits through the moment the user accepts the
                    // newer revision. Rebuild against its balances and limits.
                    const [formId, focusId] = {
                      plan: ["plan", "income"],
                      expense: ["add", "amount"],
                      bill: ["billForm", "billAmount"],
                      schedule: ["flowForm", "cf-opening"],
                    }[target];
                    const draft = new FormData($(formId));
                    revision = latest.revision;
                    state = latest.state;
                    pending = false;
                    dirty = false;
                    render(
                      "Review your draft against the latest account before saving.",
                    );
                    const form = $(formId);
                    const details = form.closest("details");
                    if (details) details.open = true;
                    if (target === "plan" && form.hidden) $("edit").click();
                    if (action.type === "amend")
                      document.querySelector(
                        '[data-adjust="' + target + '"][data-entry="' + action.id + '"]',
                      ).click();
                    else if (action.id) form.dataset.request = action.id;
                    for (const [key, value] of draft)
                      form.elements.namedItem(key).value = value;
                    const field = $(focusId);
                    field.dispatchEvent(new Event("input", { bubbles: true }));
                    field.focus();
                  },
                );
              return;
            }
          }
          if (dirty) {
            status(
              "Couldn’t reconcile this entry. The form is unchanged. Check your other device before refreshing.",
            );
            return;
          }
          revision = latest.revision;
          state = latest.state;
          render(
            e.status === 412
              ? "Account changed elsewhere. Review the latest values."
              : e.message && e.status
                ? e.message
                : "Save unconfirmed. Check the latest history before trying again.",
          );
          return;
        };
        return await reconcile();
      }
      status(e.message || "Couldn’t save. Check your connection and try again.");
    } finally {
      if (n === epoch && pending && !$("reviewChanges") && !failed) {
        pending = false;
        status("Account changed elsewhere. Refresh before continuing.");
      }
    }
  }
  if (ch)
    ch.onmessage = ({ data }) => {
      if (data === "identity") {
        expire();
        session(false);
        location.reload();
      } else if (signed) {
        if (locked) pending = true;
        else if ($("reviewChanges")) return;
        else if (editing())
          status("Another tab saved changes. Refresh before continuing.");
        else session(true);
      }
    };
  function route() {
    const [tab, asset, range] = location.hash.slice(1).split("/");
    navigation.close();
    if (tab === "main" && page) return;
    if (dirty && location.hash !== stableRoute) {
      const next = location.hash;
      window.history.replaceState(
        null,
        "",
        location.pathname + location.search + stableRoute,
      );
      if ($("month")) $("month").value = month;
      if ($("saved")) $("saved").value = "";
      ask(
        "Discard unsaved changes?",
        "Save your edits before leaving this page to keep them.",
        "Discard changes",
        () => {
          dirty = false;
          location.hash = next;
        },
      );
      return;
    }
    stableRoute = location.hash;
    if ($("modal").open) $("modal").close();
    page = [
      "overview",
      "activity",
      "account",
      "study",
      "household",
      "payday",
      "performance",
      "markets",
      "replay",
      "history",
      "budget",
      "classic",
      "stocks",
      "strategies",
      "reconcile",
      "status",
    ].includes(tab)
      ? tab
      : "overview";
    if (["budget", "overview", "activity"].includes(page) && validMonth(asset)) selectedMonth = asset;
    month = selectedMonth || localDay().slice(0, 7);
    // Defaults apply only to bare routes. Never open a ticket for a substitute ticker.
    const ticker = asset?.toUpperCase() || (page === "stocks" ? "AAPL" : "BTC");
    symbol = /^[A-Z]{1,8}$/.test(ticker) ? ticker : "UNAVAILABLE";
    const interval = range?.toUpperCase();
    period = ["1D", "1W", "1M"].includes(interval) ? interval : "1D";
    filter = page === "history" && asset && Object.hasOwn(names, symbol) ? symbol : "";
    if (page === "markets") marketRoute = "#markets/" + symbol + "/" + period;
    else if (page === "stocks") marketRoute = "#stocks/" + symbol;
    else if (((page === "strategies" && asset) || filter) && marketRoute.split("/")[1] !== symbol)
      marketRoute = Object.hasOwn(listings, symbol) && !Object.hasOwn(names, symbol)
        ? "#stocks/" + symbol : "#markets/" + symbol + "/1D";
    horizon =
      page === "history" && ["7", "30", "90"].includes(range)
        ? Number(range)
        : 0;
    side = "buy";
    dirty = false;
    render();
    if (page === "budget" && range === "schedule" && $("editFlow"))
      $("editFlow").scrollIntoView({ block: "start" });
    else window.scrollTo(0, 0);
    if (range !== "schedule") navigation.focusPage();
  }
  function render(msg = "") {
    stop();
    stop = () => {};
    current = null;
    syncNavigation(page, month, marketRoute, signed);
    if (["markets","stocks","performance","strategies","history","classic","replay"].includes(page) && !$("investingStyles")) {
      const sheet = document.createElement("link");
      sheet.id = "investingStyles";
      sheet.rel = "stylesheet";
      sheet.href = "/myfinance/investing.css?v=56";
      document.head.append(sheet);
    }
    if (["activity","budget","reconcile"].includes(page) && !$("planningStyles")) {
      const sheet = document.createElement("link");
      sheet.id = "planningStyles";
      sheet.rel = "stylesheet";
      sheet.href = "/myfinance/planning.css?v=58";
      document.head.append(sheet);
    }
    const demoPlan = !signed && !Object.keys(state.months).length &&
      (page === "overview" || location.hash === "#budget/sample" || ["#activity/sample", "#activity/bills"].includes(location.hash));
    const resumeTrial = !signed && trial.horizon && !Object.keys(state.months).length &&
      page !== "budget" && page !== "activity";
    if (demoPlan || resumeTrial) {
      $("budget").href = "#budget/sample";
      $("activity").href = "#activity/sample";
    }
    const account = page === "account";
    $("privacy").open = account;
    $("privacy").hidden = !account;
    $("replaybody").hidden = page !== "replay";
    $("desk").hidden = page === "replay";
    $("desk").replaceChildren();
    if (page === "replay") return;
    $("desk").dataset.page = page;
    const title = {
      overview: "Overview",
      performance: "Performance",
      strategies: "Strategy lab",
      markets: "Paper trading",
      classic: "Classic terminal",
      stocks: "US stocks",
      reconcile: "Statement check",
      status: "Service health",
      history: "Trade history",
      budget: "Monthly plan",
      account: "Account & privacy",
      study: "Usability study",
      activity: "Activity",
      household: "Household replay",
      payday: "First paycheque",
    }[page];
    $("desk").innerHTML =
      '<div class="mast"><div><small>' +
      (demoPlan ? "Sample plan · May 2027" : ["status", "account", "reconcile", "study"].includes(page)
        ? "Workspace"
        : page === "stocks"
          ? "Research &nbsp; / &nbsp; USD"
          : ["budget","overview","activity","payday","household"].includes(page)
            ? "Planning &nbsp; / &nbsp; CAD"
            : "Simulation &nbsp; / &nbsp; USD") +
      "</small><h1>" +
      title +
      '</h1></div><div class="syncbox"><span id="sync"></span>' +
      (signed
        ? '<button id="refresh">Refresh</button>'
        : '<button id="connect">Sign in to save</button>') +
      '</div></div><p id="feedback" role="status" hidden></p><div id="panel"></div>';
    if (page === "overview") {
      const action = document.createElement("a");
      action.href = "#budget/" + month;
      action.className = "cta plan-action";
      action.innerHTML = '<svg class="mf-icon" aria-hidden="true"><use href="#i-calendar-days"/></svg>' + (demoPlan ? "Start a plan" : "Monthly plan");
      $("desk").querySelector(".syncbox").append(action);
    }
    if ($("refresh"))
      $("refresh").onclick = () =>
        dirty
          ? ask(
              "Refresh account?",
              "This discards unsaved edits.",
              "Refresh",
              () => session(true),
            )
          : session(true);
    if ($("connect")) $("connect").onclick = () => $("signin").click();
    if (page === "account") {
      $("panel").innerHTML = '<section class="sheet account-mode"><h2>' + (signed ? 'Saved practice account' : 'Temporary guest workspace') + '</h2><p>' + (signed ? 'Your plan and paper trades save to this account. Export a copy before resetting a month or portfolio.' : 'Guest plans clear on reload. Export before signing in. Use fictional amounts only.') + '</p><p>Optional watchlists and alerts stay in this browser. Manage them in <a href="#markets">Markets</a>.</p><div class="exports"><a href="#budget/' + month + '">Manage plan</a><a href="#history">Export orders</a><a href="/myfinance/privacy/" target="_blank" rel="noopener">Privacy policy ↗</a></div></section>';
    } else if (page === "study") {
      const root = $("panel");
      if (signed) root.textContent = "This study uses fictional data in guest mode. Open the link in a guest window to take part.";
      else if (!locked) {
        root.textContent = "Opening study…";
        import("./usability.mjs").then(({studyView}) => {
          if (root.isConnected) studyView(root, forecastView);
        }).catch(() => {
          if (root.isConnected) root.textContent = "Study unavailable. Reload to try again.";
        });
      }
    } else if (page === "reconcile") {
      const root = $("panel");
      root.textContent = "Opening statement check…";
      import("./reconcile.mjs").then(({ statementView }) => {
        if (root.isConnected) statementView(root);
      }).catch(() => {
        if (root.isConnected) root.textContent = "Statement check could not load. Reopen it to try again.";
      });
    } else if (page === "status") {
      const panel = $("panel");
      const controller = new AbortController();
      stop = () => controller.abort();
      panel.textContent = "Loading service health…";
      import("./health-panel.mjs").then(({statusPanel})=>{
        if(!controller.signal.aborted && panel.isConnected) {
          panel.replaceChildren();
          return statusPanel(controller.signal);
        }
      }).catch(()=>{
        if (panel.isConnected) panel.textContent = "Health checks could not load. Try again later.";
      });
    } else if (page === "payday" || page === "household") {
      showExample($("panel"),page,month);
    } else if (!locked && !failed) {
      const p = portfolio(state.fills);
      if (page === "overview") {
        const saved = Object.keys(state.months)
          .filter((m) => state.months[m].flow)
          .sort()
          .reverse();
        const plans = Object.keys(state.months).sort().reverse();
        const recent = state.months[month] ? month : selectedMonth ? null : saved[0] || plans[0];
        const active = recent && state.months[recent]?.flow ? recent : null;
        const sample = !active || location.hash === "#overview/sample";
        const previewCalendar = !active && ["#overview/calendar","#overview/compare"].includes(location.hash);
        const demo = sample && (!recent || previewCalendar || location.hash === "#overview/sample");
        const context = $("desk").querySelector(".mast small");
        context.textContent = demo ? "Sample plan · May 2027" : new Date(recent + "-01T12:00").toLocaleDateString("en-CA", {month:"long",year:"numeric"}) + " · CAD";
        $("desk").querySelector(".plan-action").href = "#budget/" + (recent || month);
        $("panel").innerHTML = '<div id="outlook"></div><div id="weekReview"></div>';
        if (sample && recent && !demo) {
          const monthName = new Date(recent + "-01T12:00").toLocaleDateString(
            "en-CA",
            { month: "long", year: "numeric" },
          );
          $("outlook").innerHTML =
            '<div class="line"><h2>' +
            monthName +
            '</h2><a href="#budget/' +
            recent +
            '">Open budget</a></div>' +
            monthOverview(state.months[recent], recent, localDay(), money) +
            '<div class="pay-call"><div><b>Will rent clear before payday?</b><p>Add your pay dates to forecast your daily balance. <a href="#overview/sample">See example</a></p></div><a class="cta" href="#budget/' +
            recent +
            '/schedule">Add paydays</a></div>';
        } else
          forecastView($("outlook"), {
            state,
            month: sample ? month : active,
            sample,
            trial: demoPlan ? trial : undefined,
          });
        reviewMonth($("weekReview"), state, recent, lastStatement, free(state), location.hash === "#overview/sample");
      } else if (page === "performance" || page === "strategies") {
        const root = $("panel"), hash = location.hash, kind = page;
        // A response from a route that has been left must not mount a timer,
        // request more data or replace a newly selected instrument.
        const load = async () => {
          root.innerHTML = '<p role="status">Loading market tools…</p>';
          try {
            if (kind === "strategies") {
              const { explore } = await import("./strategies.mjs");
              if (root.isConnected && hash === location.hash) await explore(root, hash);
            } else {
              const { performanceView } = await import("./performance.mjs");
              if (root.isConnected && hash === location.hash) {
                stop = performanceView(root, {
                  state, rows: p.rows, marketRoute, period, commit,
                  dirty: (v) => { dirty = v; status(); },
                });
              }
            }
          } catch {
            if (!root.isConnected || hash !== location.hash) return;
            root.innerHTML = '<p role="status">Could not load these market tools.</p><button>Try again</button>';
            root.querySelector("button").onclick = load;
          }
        };
        void load();
      } else if (page === "classic") classicPanel();
      else if (page === "stocks") {
        if (Object.hasOwn(listings, symbol)) stockPanel(symbol);
        else unavailableMarket(symbol, period, true);
      } else if (page === "budget" || page === "activity") {
        if (!demoPlan && monthlyEditor) budget(monthlyEditor);
        else if (!demoPlan) {
          // The bill and expense forms share draft and conflict handlers.
          // Mount both synchronously, and only for the still-current account.
          const panel = $("panel");
          panel.textContent = "Opening month…";
          import("./editor.mjs").then(editor => {
            monthlyEditor = editor;
            if (panel.isConnected) render(msg);
          }).catch(() => {
            if (panel.isConnected) panel.textContent = "Could not open this month. Reload to try again.";
          });
        } else {
          const root = $("panel");
          root.textContent = "Loading sample…";
          import("./sample.mjs").then(({sampleView}) => {
            if (root.isConnected) sampleView(root, { page, month, trial });
          }).catch(() => {
            root.innerHTML = '<p>Sample unavailable. Reload to retry or <a href="#budget/' + month + '">start a plan</a>.</p>';
          });
        }
      }
      else if (page === "markets") {
        if (Object.hasOwn(names, symbol)) markets(p);
        else unavailableMarket(symbol, period, false);
      }
      else historyPanel(p);
    } else
      put(
        "panel",
        locked ? "Loading account…" : "Refresh to load your saved data.",
      );
    if ($("resting")) {
      const visible =
        page === "history"
          ? {
              ...state,
              orders: reviewTrades([], state.orders || [], filter, horizon)
                .placed,
            }
          : state;
      pendingOrders(visible, { units, price, ask, commit }, page === "history");
      watchOrders();
    }
    status(msg);
  }
  function watchOrders() {
    const orders = [
      ...new Map(
        (state.orders || []).filter(open).map((o) => [o.source + o.symbol, o]),
      ).values(),
    ];
    if (!orders?.length) return;
    let ended = false,
      running = false,
      index = 0;
    const before = stop;
    const cycle = async () => {
      if (ended || running || locked || failed || document.hidden || editing())
        return;
      running = true;
      const { symbol: s, source } = orders[index++ % orders.length];
      const a = { type: "check", symbol: s, source };
      const prev = revision,
        initial = state;
      try {
        let next;
        if (signed) next = await api(a);
        else {
          let q = current;
          if (!fresh(q) || q.symbol !== s || q.source !== source) {
            const r = await fetch(
              "/api/markets/" + s + "/book?venue=" + encodeURIComponent(source),
              {
                credentials: "omit",
                cache: "no-store",
                signal: AbortSignal.timeout(9000),
              },
            );
            if (!r.ok) throw Error();
            q = await r.json();
          }
          if (q.source !== source) throw Error();
          const value = apply(state, a, q);
          next = { state: value, unchanged: value === state, observation: q };
        }
        if (ended || locked || failed || prev !== revision || initial !== state) return;
        // A ticket or confirmation may have opened during the network call.
        // Keep its original revision so an outdated trade cannot be submitted.
        if (editing()) {
          if (signed && !next.unchanged) {
            ch?.postMessage("changed");
            put("orderHealth", "Orders changed. Review the latest account before trading.");
          }
          return;
        }
        put("orderHealth", "Last check · " + time(Date.now()));
        const q = next.observation;
        for (const o of state.orders || [])
          if (open(o) && o.symbol === s && o.source === source) {
            const node = $("resting")?.querySelector(
              '[data-decision="' + o.id + '"]',
            );
            if (node && q)
              node.textContent =
                skipReason(o, q, state.fills) +
                " · " +
                time(q.at) +
                " · " +
                price(o.side === "buy" ? q.ask : q.bid) +
                " × " +
                units(remaining(state.fills, q, o.side));
          }
        if (next.unchanged) return;
        if (signed) {
          revision = next.revision;
          ch?.postMessage("changed");
        }
        const filled = next.state.fills.length > state.fills.length;
        state = next.state;
        render(
          filled
            ? "Paper order filled. See History for the final price."
            : "Order status updated.",
        );
      } catch (e) {
        if (ended || locked || failed || prev !== revision || initial !== state) return;
        if (e.status === 401) return logout();
        if (e.status === 412) {
          if (editing()) {
            put("orderHealth", "Orders changed. Review the latest account before trading.");
            return;
          }
          await session(true);
          return;
        }
        put("orderHealth", "Price unavailable · retrying");
      } finally {
        running = false;
      }
    };
    const timer = setInterval(cycle, 5500),
      first = setTimeout(cycle, 1250);
    stop = () => {
      ended = true;
      clearTimeout(first);
      clearInterval(timer);
      before();
    };
  }
  function metrics(p) {
    return (
      "<dl>" +
      stat("Paper cash", money(p.cash)) +
      stat(
        "Open cost basis",
        money(Object.values(p.holdings).reduce((v, h) => v + h.cost, 0)),
      ) +
      stat("Realized P&L", money(p.realized)) +
      stat("Fees paid", money(p.fees)) +
      "</dl>"
    );
  }
  function markets(p) {
    if (!$("marketStyles")) {
      const sheet = document.createElement("link");
      sheet.id = "marketStyles";
      sheet.rel = "stylesheet";
      sheet.href = "/myfinance/markets.css?v=50";
      document.head.append(sheet);
    }
    const graphics = import("./plot.mjs").catch(() => null);
    let chartGeneration = 0;
    const initial = watch.watching && watch.pins.size ? [...watch.pins] :
      Object.keys(names).filter(s => isStock(s) === isStock(symbol));
    const held = p.holdings[symbol],
      available = free(state, symbol);
    const strategy = ["BTC", "ETH"].includes(symbol)
      ? `<a class="launch" href="#strategies/${symbol}">${ribbons()}
          <div><small>Strategy lab · ${symbol} on Kraken</small><b>Test six rules against buy &amp; hold</b></div><span aria-hidden="true">→</span></a>`
      : strategyChoices(symbol);
    $("panel").innerHTML =
      '<div class="market-options">' + switcher(symbol, period) +
      `<span class="close-period">Last closes · ${period}</span><div id="watchControls" hidden></div></div>` +
      `<div id="instruments" class="assets" role="group" aria-label="Last completed closes in USD, ${period}" style="--columns:${Math.min(5, initial.length)}">` +
      assetLinks(initial, symbol, period) + "</div>" +
      '<div class="workspace"><section class="chart"><div class="line"><strong>' +
      coin(symbol) +
      " " +
      names[symbol] +
      (isStock(symbol) ? " · Perp" : "") +
      ' / USD<button id="pinAsset" hidden></button></strong><div class="chart-toolbar"><div class="toggle">' +
      ["1D", "1W", "1M"]
        .map(
          (i) =>
            '<a href="#markets/' +
            symbol +
            "/" +
            i +
            '" ' +
            (i === period ? 'aria-current="true"' : "") +
            ">" +
            i +
            "</a>",
        )
        .join("") +
      '</div><div class="toggle modes"><button id="lineMode" aria-label="Line chart" title="Line chart"><svg width="21" height="18" viewBox="0 0 22 18" aria-hidden="true"><path d="M1 15 8 7l5 4 8-9" fill="none" stroke="currentColor" stroke-width="2"/></svg></button><button id="candles" aria-label="Candlestick chart" title="Candlestick chart"><svg width="21" height="18" viewBox="0 0 22 18" stroke="currentColor" aria-hidden="true"><path d="M5 4v14m6-18v14m6-11v14"/><path stroke-width="4" d="M5 7v8m6-12v7m6-4v7"/></svg></button></div></div></div>' +
      `<div class="mid"><span id="mark" class="big">—</span><span id="movement" title="Return between completed closes"></span></div>
      <div class="caption" id="marketBasis">Waiting for a midpoint…</div>
      <div id="atPrice"></div>
      <div class="field"><div id="plot">Loading price history…</div><div id="scale" aria-hidden="true"></div></div>
      <div class="line axis" id="ticks"></div>
      <div class="line key"><span id="seriesname"></span></div>
      <p class="caption" id="chartStatus" hidden></p>` +
      strategy + '</section>' +
      '<aside id="orderForm"><div class="line"><h2>Order ticket</h2><small>Paper</small></div><div id="venue" class="caption">Connecting…</div><div class="sides"><button id="buy">Buy</button><button id="sell">Sell</button></div><div class="line prices"><span>Bid <b id="bid">—</b></span><span>Ask <b id="ask">—</b></span></div>' +
      '<select name="orderType" id="orderType" aria-label="Order type"><option value="market">Market</option><option value="limit">Limit</option><option value="stop">Stop market</option><option value="stop-limit">Stop limit</option></select><div class="thresholds"><label hidden id="stLabel">Stop · USD<input type="number" inputmode="decimal" name="stopPx" id="stopPx" min="0.000001" step="0.000001"></label><label hidden id="liLabel">Limit · USD<input type="number" inputmode="decimal" name="limitPx" id="limitPx" min="0.000001" step="0.000001"></label></div>' +
      paperFunds("marketCash", available) +
      '<label for="qty">Quantity · ' +
      symbol +
      '<span id="available"></span></label><input id="qty" name="quantity" type="number" min="0.000001" step="0.000001" inputmode="decimal" autocomplete="off" placeholder="0.01"><div class="fractions">' +
      [10, 25, 50, 100]
        .map((n) => '<button data-frac="' + n + '">' + n + "%</button>")
        .join("") +
      "</div>" +
      '<details class="thesis"><summary>Add a reason</summary><label>Why this trade?<input id="thesis" name="thesis" maxlength="160" autocomplete="off" placeholder="What do you expect?…"></label></details>' +
      '<div class="pair"><span>Est. fee · 0.05%</span><b id="ticketfee">—</b></div><div class="pair"><span id="totalLabel">Estimated cost</span><b id="total">—</b></div><button class="primary full" id="reviewOrder" disabled>Review buy</button><p class="hint" id="orderHint"></p></aside></div>' +
      "<dl>" +
      stat("Portfolio value", "—", "marked") +
      stat("Paper cash", money(p.cash)) +
      stat("Total return", "—", "yieldPct") +
      stat("Realized P&L", money(p.realized)) +
      "</dl>" +
      '<div id="resting" hidden></div><div class="line"><h2>Positions</h2><a href="#history">View history →</a></div><div class="list">' +
      Object.entries(p.holdings)
        .filter(([, h]) => h.units)
        .map(
          ([s, h]) =>
            '<a class="row" href="#markets/' +
            s +
            "/" +
            period +
            '"><b>' +
            s +
            "</b><span>" +
            units(h.units) +
            " units</span><span>" +
            money(h.cost) +
            " basis</span><span " +
            ('id="unrealized' + s + '"') +
            ">Updating…</span></a>",
        )
        .join("") +
      "</div>" +
      '<p class="caption">' +
      (p.rows.length ? "" : "Your first paper buy will appear here. ") +
      "Value uses cash plus the latest bid for each holding, before exit fees. Other positions refresh every 8 seconds. Missing quotes pause totals.</p><details><summary>How prices &amp; fills work</summary><p>The headline is the bid/ask midpoint. Hyperliquid perpetual books provide reference prices. For a new crypto position the app may offer Kraken spot instead. Existing positions and open orders stay on the original venue. Check the labels for each source. 1M covers 30 days. Returns use the first and last completed candles in view. This is a long-only cash simulation without leverage, funding, deposits or wallets. Buys fill at the ask, sells at the bid, up to the size shown by the book. Signed-in orders use a fresh server quote. Prices older than 12 seconds or over 0.5% from review are rejected. Orders never reach an exchange.</p></details><a href='#history/fill-study'>Replay a sample order →</a>";
    if (isStock(symbol))
      document
        .querySelector(".assets")
        .insertAdjacentHTML(
          "afterend",
          '<p class="tickerWarning">Equity perpetual reference · Not shares · Prices can differ from the underlying stock. <a href="#stocks/' +
            symbol +
            '">View stock chart ↗</a></p>',
        );
    const venue = pinned(state, symbol);
    const trade = document.createElement("button");
    trade.className = "ticket-shortcut";
    trade.textContent = "Order ticket";
    $("desk").querySelector(".mast").append(trade);
    trade.onclick = () => {
      $("orderForm").scrollIntoView({ block: "start" });
      $("qty").focus({ preventScroll: true });
    };
    const readPx = (id) => Math.round($(id).valueAsNumber * 1e6);
    function ticket() {
      const kind = $("orderType").value;
      const advanced = kind !== "market";
      const useLimit = kind.includes("limit"),
        useStop = kind.includes("stop");
      $("liLabel").hidden = !useLimit;
      $("stLabel").hidden = !useStop;
      const buy = side === "buy",
        q = fresh(current) ? current : null;
      for (const s of ["buy", "sell"])
        $(s).setAttribute("aria-pressed", s === side);
      put(
        "available",
        buy ? money(available.cash) : units(available.units) + " available",
      );
      put("totalLabel", buy ? "Estimated cost" : "Est. proceeds");
      put("reviewOrder", "Review " + side);
      const u = Math.round($("qty").valueAsNumber * 1e6);
      const ok =
        $("qty").validity.valid &&
        Number.isSafeInteger(u) &&
        u > 0 &&
        u <= 1e12;
      const px = buy ? q?.ask : q?.bid;
      if (px) {
        const hint = (px / 1e6).toFixed(px > 1e8 ? 2 : 4);
        $("limitPx").placeholder = hint;
        $("stopPx").placeholder = hint;
      }
      const estimate = useLimit
        ? readPx("limitPx")
        : useStop
          ? readPx("stopPx")
          : px;
      const n =
        q &&
        ok &&
        Number.isSafeInteger(estimate) &&
        estimate > 0 &&
        estimate <= 1e13
          ? gross(u, estimate)
          : 0;
      put("ticketfee", n ? money(fee(n)) : "—");
      put("total", n ? money(n + (buy ? 1 : -1) * fee(n)) : "—");
      const order = {
        id: crypto.randomUUID(),
        type: advanced ? "submit" : "trade",
        kind,
        limit: useLimit ? readPx("limitPx") : 0,
        stop: useStop ? readPx("stopPx") : 0,
        symbol,
        side,
        units: u,
        thesis: $("thesis").value.trim(),
        reference: px,
        reviewed: q && [q.at,q.bid,q.ask],
        source: q?.source,
      };
      let message = !q
        ? "Waiting for a fresh quote…"
        : !ok
          ? "Enter up to 6 decimal places."
          : "";
      const validThreshold = key =>
        $(key).validity.valid && Number.isSafeInteger(readPx(key)) && readPx(key) > 0;
      if (!message && ((useLimit && !validThreshold("limitPx")) ||
                       (useStop && !validThreshold("stopPx"))))
        message = "Use a positive price with up to 6 decimal places.";
      if (!message)
        try {
          apply(state, order, q);
        } catch (e) {
          message = e.message;
        }
      put(
        "orderHint",
        message ||
          (buy ? "Ask" : "Bid") +
            " size · " +
            units(remaining(state.fills, q, side)) +
            " " +
            symbol,
      );
      $("reviewOrder").disabled = !!message || locked || failed;
      return order;
    }
    for (const s of ["buy", "sell"])
      $(s).onclick = () => {
        side = s;
        $("qty").value = "";
        ticket();
      };
    $("qty").oninput = $("thesis").oninput = ticket;
    $("orderType").onchange = ticket;
    $("limitPx").oninput = $("stopPx").oninput = ticket;
    for (const b of document.querySelectorAll("[data-frac]"))
      b.onclick = () => {
        if (!fresh(current)) return;
        const max =
          side === "sell"
            ? available.units
            : Math.floor(
                (available.cash * 1e10) /
                  ($("orderType").value.includes("limit")
                    ? readPx("limitPx") || current.ask
                    : $("orderType").value === "stop"
                      ? readPx("stopPx") || current.ask
                      : current.ask) /
                  1.0005,
              );
        $("qty").value = (
          Math.floor((max * Number(b.dataset.frac)) / 100) / 1e6
        ).toFixed(6);
        ticket();
      };
    $("reviewOrder").onclick = () => {
      const o = ticket(),
        q = current;
      if ($("reviewOrder").disabled) return;
      const reviewAgain = () => {
        if (fresh(current)) $("reviewOrder").click();
        else status("Waiting for a fresh quote. Review the order again when prices resume.");
      };
      if (o.type === "submit") {
        const info =
          styles[o.kind] +
          " · " +
          o.side +
          " " +
          units(o.units) +
          " " +
          symbol +
          (o.stop ? " · Stop " + price(o.stop) : "") +
          (o.limit ? " · Limit " + price(o.limit) : "") +
          ". " +
          o.source +
          (signed
            ? ". Saved orders can fill while you’re away, even after sign-out. Background checks are periodic and may miss price changes."
            : ". Leave Markets or History open for guest orders.") +
          " Expires in 24 hours. Stop prices are not guaranteed.";
        ask("Place paper order?", info, "Place order", () => {
          if (!fresh(q)) return reviewAgain();
          if (!fresh(current) || current.source !== o.source ||
              symbol !== o.symbol || page !== "markets")
            return status("The quote changed. Review the order again.");
          return commit(o, "Order placed. Review open orders below.", current);
        });
      } else ask(
        "Confirm paper " + side + "?",
        units(o.units) +
          " " +
          symbol +
          " at about " +
          price(o.reference) +
          " · " +
          q.source +
          ". " +
          $("totalLabel").textContent +
          " " +
          $("total").textContent +
          " including fees. Up to 0.5% price change. No real money moves.",
        "Confirm " + side,
        () => {
          if (!fresh(q)) return reviewAgain();
          return commit(
            o,
            "Paper " + o.side + " filled. See History for the final price.",
            current,
          );
        },
      );
      const updateClock = () => {
        const seconds = Math.max(
          0,
          Math.ceil((q.at + 12000 - Date.now()) / 1000),
        );
        put(
          "clock",
          seconds
            ? "Quote expires in " + seconds + "s"
            : "Quote expired. Review the latest price before confirming.",
        );
        put("confirm", seconds ? (o.type === "submit" ? "Place order" : "Confirm " + o.side) : "Refresh quote");
      };
      const clock = document.createElement("p");
      clock.id = "clock";
      $("gis").replaceChildren(clock);
      updateClock();
      const watch = setInterval(() => {
        if (clock.isConnected && $("modal").open) updateClock();
        else clearInterval(watch);
      }, 250);
    };
    const positions = Object.entries(p.holdings).filter(([, h]) => h.units);
    const marks = new Map();
    let retired = false;
    async function markOthers() {
      if (document.hidden || retired) return;
      await Promise.all(
        positions.map(async ([s]) => {
          if (s === symbol) return;
          try {
            const r = await fetch(
              "/api/markets/" +
                s +
                "/book?venue=" +
                encodeURIComponent(pinned(state, s)),
              {
                credentials: "omit",
                signal: AbortSignal.timeout(7600),
              },
            );
            if (!r.ok) return;
            const snap = await r.json();
            if (
              snap.symbol === s &&
              snap.source === pinned(state, s) &&
              fresh(snap) &&
              !retired
            )
              marks.set(s, snap);
          } catch {}
        }),
      );
      if (!retired) totals();
    }
    function totals() {
      let equity = p.cash,
        complete = true;
      for (const [asset, h] of positions) {
        const b = marks.get(asset);
        const v = fresh(b) ? gross(h.units, b.bid) : null;
        if (v === null) complete = false;
        else equity += v;
        put(
          "unrealized" + asset,
          v === null ? "Quote pending" : money(v - h.cost) + " · " + b.source,
        );
      }
      put("marked", complete ? money(equity) : "—");
      put(
        "yieldPct",
        complete ? ((equity - 1000000) / 10000).toFixed(2) + "%" : "—",
      );
    }
    markOthers();
    const refreshMarks = setInterval(markOthers, 8000);
    let history = null, lastQuote = null;
    // Chart and book requests resolve independently and a stream can supersede
    // a snapshot. Reconcile after either update, including quote expiry.
    function reconcileChart() {
      if (!history) return;
      const now = Date.now(), delayed = history.delayed || now >= history.expires;
      const other = current && history.source !== current.source;
      const status = [
        delayed ? "Delayed chart. Waiting for the next completed candle." : "",
        other ? `Chart only. Orders use ${marketName(current.source)} quotes.` : "",
      ].filter(Boolean).join(" ");
      put("chartStatus", status);
      $("chartStatus").hidden = !status;
      put("movement", matchingCloses(history, current, now) ? history.percent + " · " + history.span : "");
    }
    let marketWatch;
    function paint(q) {
      current = q;
      marketWatch?.quote(q);
      if (q) lastQuote = q;
      if ($("venue")) $("venue").dataset.live = String(!!q);
      put("mark", q ? price((q.ask + q.bid) / 2) : "—");
      put("bid", q ? price(q.bid) : "—");
      put("ask", q ? price(q.ask) : "—");
      put("marketBasis", q
        ? `${marketName(q.source)} · Midpoint at ${time(q.at)}`
        : lastQuote
          ? `Last ${marketName(lastQuote.source)} quote at ${time(lastQuote.at)} · Retrying`
          : "Waiting for a midpoint…");
      put(
        "venue",
        q
          ? marketName(q.source) + " · " + q.mode + " · " + time(q.at)
          : venue
            ? "Waiting for " + venue + " · Position source locked"
            : "Waiting for a fresh quote…",
      );
      reconcileChart();
      marks.set(symbol, q);
      totals();
      ticket();
    }
    ticket();
    let stopTape = () => {}, latestChart;
    const refreshTape = () => {
      stopTape();
      if (latestChart !== undefined) drawTape(symbol, latestChart);
      stopTape = tape(symbol, period, s => pinned(state, s));
    };
    refreshTape();
    graphics.then(module => {
      if (retired) return;
      if (module) {
        marketWatch = module.watchlist(watch, symbol, period, refreshTape, initial, { signed, scope: watchScope });
        marketWatch?.quote(current);
      }
    });
    const start = () =>
      stream(
        symbol,
        period,
        paint,
        (data) => {
          latestChart = data;
          drawTape(symbol, data);
          const version = ++chartGeneration;
          if (data) {
            history = closeSummary(data);
            const stamp = new Date(history.end).toISOString().slice(0, 16).replace("T", " ");
            put("seriesname", `${history.market} · ${history.interval} closes through ${stamp} UTC` +
              (data.fallback ? " · Fallback" : ""));
            $("movement").style.color = history.change >= 0 ? "var(--green)" : "var(--mf-loss)";
            reconcileChart();
            graphics.then(module => {
              if (retired || version !== chartGeneration) return;
              if (module) module.graph(data);
              else put("plot", "Chart unavailable. Reload to retry.");
            });
            countVisit(data.delayedUntil ? "delayed" : data.fallback ? "fallback" : "chart");
          } else {
            history = null;
            $("chartStatus").hidden = true;
            const empty = document.createElement("div");
            empty.id = "plot";
            const previous = $("plot");
            graphics.then(module => module?.detachRange(previous));
            $("plot").replaceWith(empty);
            put("atPrice", "");
            put("scale", "");
            $("candles").disabled = $("lineMode").disabled = true;
            countVisit("missing");
            put("plot", "Price history unavailable. Retrying every minute.");
            for (const id of ["movement", "seriesname", "ticks"]) put(id, "");
          }
        },
        venue,
      );
    let cancel = document.hidden ? null : start();
    const visibility = () => {
      cancel?.();
      paint(null);
      cancel = document.hidden ? null : start();
      if (!document.hidden) markOthers();
    };
    document.addEventListener("visibilitychange", visibility);
    stop = () => {
      retired = true;
      marketWatch?.destroy();
      const previous = $("plot");
      if (previous) graphics.then(module => module?.detachRange(previous));
      stopTape();
      clearInterval(refreshMarks);
      cancel?.();
      document.removeEventListener("visibilitychange", visibility);
    };
  }

  function historyPanel(p) {
    const result = reviewTrades(p.rows, state.orders || [], filter, horizon);
    const rows = result.fills.slice().reverse();
    $("panel").innerHTML = `
      <div id="fillStudy"></div>
      <div class="history-bar">
        <label>Asset<select id="filter" name="filter"><option value="">All assets</option>
        ${Object.keys(names)
          .map((s) => "<option>" + s + "</option>")
          .join("")}</select></label>
        <label>Period<select id="horizon" name="horizon"><option value="0">All time</option>
        ${[7, 30, 90].map((n) => '<option value="' + n + '">Last ' + n + " days</option>").join("")}</select></label>
        <div class="exports"><button id="tradeCSV">Export fills</button><button id="orderCSV">Export orders</button></div>
      </div>
      ${resultsPanel(result, money)}
      <div id="resting" hidden></div>
      <div class="line"><h2>Fills</h2><a href="${marketRoute}">${marketRoute.startsWith("#stocks") ? "Research stocks" : "Practice a trade"} →</a></div>
      <div id="trades" class="list"></div><button id="more" hidden>Show more</button>
      <p class="caption">Realized results use average cost including fees across all fills. Each sale counts once. Open positions are excluded. Times are local unless marked UTC.</p>
      <details class="scope"><summary>How the simulator works</summary>
        <p>Filters use rolling 24-hour periods. The fills export uses execution time. The orders export covers retained limit and stop orders by placement time, including cancellations. Market orders appear only in fills. Running cash includes other assets.</p>
        <p>Simulated orders require enough volume at the best observed price. The simulator cannot reproduce queue position, market impact or every price between checks. Performance here is hypothetical.</p>
      </details>
      <div class="line history-foot"><a href="${strategyRoute(marketRoute)}">Explore strategies →</a><button data-write id="wipe">Reset portfolio</button></div>`;
    const study = $("fillStudy");
    import("./fill-study.mjs").then(({mountFillStudy}) => {
      if (!study.isConnected) return;
      const open = location.hash === "#history/fill-study";
      mountFillStudy(study, {open});
      if (open) study.scrollIntoView({block:"start"});
    }).catch(() => { study.textContent = "Sample order unavailable. Reload to retry."; });
    $("filter").value = filter;
    $("horizon").value = String(horizon);
    $("filter").onchange = $("horizon").onchange = () => {
      const period = Number($("horizon").value),
        symbol = $("filter").value;
      location.hash =
        "history" +
        (period || symbol ? "/" + (symbol || "all") : "") +
        (period ? "/" + period : "");
    };
    $("tradeCSV").disabled = !rows.length;
    $("orderCSV").disabled = !result.placed.length;
    $("orderCSV").onclick = () =>
      csv("orders", orderRows(result.placed.slice().reverse()));
    $("wipe").hidden = !p.rows.length && !state.orders?.length;
    if (!rows.length)
      $("trades").innerHTML =
        '<div class="empty">No fills in this view. <a href="#history">Show all history</a></div>';
    else {
      const root = $("trades"), more = $("more"), orders = state.orders || [];
      root.innerHTML = '<p role="status">Loading fills…</p>';
      import("./fill-receipt.mjs")
        .then(({ mountFills }) => {
          if (root.isConnected) mountFills(root, more, rows, orders, p.rows);
        })
        .catch(() => {
          if (root.isConnected)
            root.innerHTML = '<p role="status">Could not load fills. CSV export is still available.</p>';
        });
    }
    const utc = t => Number.isSafeInteger(t) && t > 0 && t <= 8.64e15 ? new Date(t).toISOString() : "";
    $("tradeCSV").onclick = () =>
      csv("trades", [
        [
          "utc",
          "symbol",
          "side",
          "units",
          "price_usd",
          "fee_usd",
          "cash_usd",
          "realized_usd",
          "venue",
          "quote_utc",
          "order_id",
          "order_type",
        ],
        ...rows.map((r) => [
          utc(r.at),
          r.symbol,
          r.side,
          r.units / 1e6,
          r.px / 1e6,
          r.fee / 100,
          r.cash / 100,
          r.pnl / 100,
          r.source,
          utc(r.quotedAt),
          r.id,
          r.kind || "market",
        ]),
      ]);
    $("wipe").onclick = () =>
      ask(
        "Reset paper portfolio?",
        "Delete all orders and paper trades across every asset and start with $10,000. Your budget and replays stay intact. Export your history first to keep a copy.",
        "Delete all fills",
        () => commit({ type: "reset" }, "Paper portfolio reset."),
      );
  }
  function budget({flowEditor, planTools, installImport}) {
    const plan = state.months[month],
      expenses = plan?.expenses || [];
    const iso = new Intl.NumberFormat("en-CA", {
      style: "currency",
      currency: "CAD",
    });
    const money = (cents) => iso.format(cents / 100);
    const drafts = new Set();
    const change = (type, on) => {
      if (on) drafts.add(type);
      else drafts.delete(type);
      dirty = drafts.size > 0;
      if ($("sync") && signed)
        put("sync", dirty ? "Unsaved edits" : "Saved to account");
      $("add").querySelector("fieldset").disabled =
        !plan ||
        drafts.has("bill") ||
        drafts.has("calendar") ||
        !$("plan").hidden;
      if ($("billForm"))
        for (const field of $("billForm").querySelectorAll("input,select"))
          field.disabled =
            drafts.has("expense") ||
            drafts.has("plan") ||
            drafts.has("calendar");
    };
    const other = (type) => {
      const different = [...drafts].find((k) => k !== type);
      if (different)
        status(
          "Finish your " +
            different +
            " changes first. Your draft is still here.",
        );
      return !!different;
    };
    const limits = plan?.limits || kinds.map(() => 0);
    const today = localDay();
    const monthText = new Date(month + "-01T12:00").toLocaleDateString([], {
      month: "long",
      year: "numeric",
    });
    const field = (id, label, val) =>
      '<label for="' +
      id +
      '">' +
      label +
      '</label><input type="number" min="0" step=".01" max="10000000" autocomplete="off" inputmode="decimal" placeholder="0.00" name="' +
      id +
      '" id="' +
      id +
      '" value="' +
      (val ? val / 100 : "") +
      '">';
    const amt = (id) => Math.round(($(id).valueAsNumber || 0) * 100);
    const list = Object.keys(state.months).sort().reverse();
    $("panel").innerHTML =
      '<div class="line bar"><input aria-label="Budget month" id="month" name="month" type="month" value="' +
      month +
      '" min="2000-01" max="2099-12"><select id="saved" name="saved" aria-label="Saved months"><option value="">Saved months (' +
      list.length +
      ")</option>" +
      list.map((m) => "<option>" + m + "</option>").join("") +
      "</select></div>" +
      (plan
        ? monthOverview(plan, month, today, money)
        : '<div class="new-month"><div><b>Already have a plan?</b><p>Restore a MyFinance export.' + (signed ? ' Use practice amounts only.' : ' Bank statements are reviewed separately in Activity.') + '</p></div><input hidden type="file" accept=".csv,text/csv" id="monthFile" name="monthFile" aria-label="Budget CSV"><button id="restoreMonth">Restore plan CSV</button><span id="importResult" role="status"></span></div>') +
      '<div id="flowEditor"></div><div id="planTools"></div><div class="workspace budgetgrid"><section class="sheet"><div class="line"><h2>' +
      (plan ? monthText : "Start a month") +
      '</h2><button id="edit" ' +
      (!plan ? "hidden" : "") +
      ">Edit plan</button></div>" +
      '<form id="plan" ' +
      (plan ? "hidden" : "") +
      '><p class="caption">Enter income and savings. Leave any unassigned money as a buffer.</p><div class="fields">' +
      [
        field("income", "Take-home pay", plan?.income),
        field("goal", "Savings target", plan?.goal),
        ...kinds.map((k, i) => field("cap" + i, k, limits[i])),
      ]
        .map((x) => "<div>" + x + "</div>")
        .join("") +
      '</div><div class="pair"><span>Unassigned</span><b id="buffer"></b></div><button class="primary full" data-write>Save plan</button></form>' +
      '<div id="progress" ' +
      (!plan ? "hidden" : "") +
      ">" +
      (plan ? categoryBars(plan, money) : "") +
      "</div></section>" +
      '<aside><h2>Record spending</h2><form id="add"><fieldset ' +
      (!plan ? "disabled" : "") +
      '><label for="kind">Category</label><select id="kind" name="kind">' +
      kinds.map((k) => "<option>" + k + "</option>").join("") +
      "</select>" +
      field("amount", "Amount · CAD") +
      '<label for="day">Date</label><input name="day" id="day" type="date" required value="' +
      (month === today.slice(0, 7) ? today : month + "-01") +
      '"><button class="primary full" data-write>Add expense</button></fieldset></form><p class="caption">' +
      (!plan ? "Save a plan before recording expenses. " : "") +
      "Your budget is independent of paper trading. Use practice amounts.</p></aside></div>" +
      '<div class="line bar"><h2>Expenses</h2><div class="line" ' +
      (!plan ? "hidden" : "") +
      '><button id="budgetCSV">Export CSV</button><button id="clearMonth" data-write>Delete month</button></div></div><div class="list">' +
      (expenses.length
        ? '<div class="ledger-head" aria-hidden="true"><span>Category</span><span>Date</span><span>Amount</span><span>Actions</span></div>' +
          [...expenses]
            .reverse()
            .sort((a, b) => b.day.localeCompare(a.day))
            .map(
              (e) =>
                '<div class="row"><b>' +
                kinds[e.kind] +
                "</b><span>" +
                e.day +
                "</span><span>" +
                money(e.amount) +
                '</span><div class="line"><button data-adjust="expense" data-entry="' +
                e.id +
                '">Edit</button><button data-write data-remove="' +
                e.id +
                '">Remove</button></div></div>',
            )
            .join("")
        : "<p>No expenses recorded for this month.</p>") +
      "</div>";
    if (plan && !signed) {
      const root = document.createElement("details");
      root.className = "statement";
      const previous = lastStatement?.month === month ? lastStatement : null;
      root.innerHTML = `<summary>Compare a bank CSV${previous ? " · Receipt and undo" : ""}</summary>
        <p>Your file stays in this tab. Reloading clears guest entries and the last receipt. Use practice amounts for ${month}.</p>
        <div id="csvReceipt" hidden><p></p><div class="exports"><button id="exportReceipt">Save receipt</button><button id="undoCSV">Undo import</button></div></div>
        <p>Use the eight RBC columns (M/D/YYYY), six Wealthsimple Cash columns or Date and Amount (YYYY-MM-DD, negative spending). Debit and Credit columns also work. Review possible transfers, scheduled rent and reserved bills before posting. Credits, pending rows, known transfers and other months are excluded.</p>
        <div class="cf-fields">
          <label>CAD per US$1<input id="csvRate" type="text" inputmode="decimal" placeholder="USD files only"></label>
          <label>Rate date<input id="csvRateDate" type="date"></label>
        </div>
        <p>For USD expenses, enter one dated rate for this file before choosing it. Try the fictional RBC file, then the overlapping Cash example.</p>
        <input type="file" hidden id="statementFile" name="statementFile" aria-label="Bank CSV" accept=".csv,text/csv">
        <div class="exports"><button id="chooseCSV" disabled>Choose CSV</button><button id="sampleCSV" disabled>Try sample CSV</button>
          <button id="rbcCSV" disabled>RBC example</button><button id="cashCSV" disabled>Cash example</button></div>
        <p role="status"></p>
        <section hidden><div class="statement-rows"></div>
          <div class="exports"><button class="primary" id="postCSV"></button><button id="cancelCSV">Cancel</button></div>
        </section>`;
      $("panel").querySelector(".balance-card").after(root);
      root.ontoggle = async () => {
        if (!root.open || !$("chooseCSV")?.disabled) return;
        try {
          const { reviewStatement, postBatch, undoBatch } = await import("./statement.mjs");
          if (!root.isConnected) return;
          root.querySelector("[role=status]").textContent = "";
          // Keep the receipt and undo path independent of the optional balance UI.
          const checkFile = (host, entries) => {
            const slot = document.createElement("div");
            host.replaceChildren(slot);
            import("./reconcile.mjs").then(module => {
              if (slot.isConnected) module.checkFile(slot, entries);
            }).catch(() => {
              slot.textContent = "Balance check unavailable. You can still review expenses.";
            });
          };
          reviewStatement(root, month, plan, money, (payload) => {
            if (signed || !root.isConnected || locked || state.months[month] !== plan) return;
            if (dirty) throw Error("Finish your budget edits before changing expenses.");
            if (payload) {
              [state, lastStatement] = postBatch(state, month, payload);
              const { releasedCents, impact } = lastStatement.receipt;
              render((payload.rows.some(row => row.corrected)
                ? "Statement updated. Available " + money(impact.after.available) + ". "
                : releasedCents
                ? "Bill matched. C" + money(releasedCents) + " moved from reserved to spent. Available " + money(impact.after.available) + ". "
                : "Added " + payload.rows.length + " to this guest budget. ") + "Open the CSV panel to undo or save a receipt.");
            } else if (previous && previous === lastStatement) {
              state = undoBatch(state, previous);
              lastStatement = null;
              render("Import undone. Edits and other entries were kept.");
            }
          }, previous, state.months, checkFile);
          for (const button of root.querySelectorAll("button[disabled]")) button.disabled = false;
        } catch {
          root.querySelector("[role=status]").textContent = "Couldn’t load the CSV reader. Close and reopen to retry.";
        }
      };
    }
    if (page === "activity" && !plan) {
      $("panel").innerHTML = `<div class="activity-welcome"><section class="sheet start-activity">
        <i class="round briefcase-business"><svg class="mf-icon" aria-hidden="true"><use href="#i-wallet"/></svg></i>
        <h2>Record your first expense</h2><p>Set a monthly plan to see each expense against its category limit and remaining cash.</p>
        <a class="cta" href="#budget/${month}">Set up ${monthText}</a><div id="monthChoices"></div></section>
        <section class="sheet start-activity">
        <i class="round"><svg class="mf-icon" aria-hidden="true"><use href="#i-receipt-text"/></svg></i>
        <h2>Check a statement</h2><p>Compare two local files or find the missing transfer in a sample. You can start without a budget.</p>
        <a class="check-link" href="#reconcile">Open statement check</a></section></div>`;
      for (const m of list) {
        const a = document.createElement("a");
        a.href = "#activity/" + m;
        a.textContent = "Review " + m;
        $("monthChoices").append(a);
      }
      return;
    }
    const forecast = document.createElement("div");
    forecast.id = "budgetFlow";
    const before = $("panel").querySelector(".new-month") || $("flowEditor");
    const scenario = document.createElement("div");
    if (plan) before.before(forecast,scenario);
    else {
      const grid = $("panel").querySelector(".budgetgrid");
      grid.after($("panel").querySelector(".new-month"),scenario,forecast);
    }
    if (page !== "activity") {
      import("./scenario.mjs").then(({mountScenario})=>{
        if (scenario.isConnected) mountScenario(scenario,month,plan,state.months,!signed);
      }).catch(()=>{
        scenario.textContent = "The optional comparison could not load. Your month is still available.";
      });
    }
    if (plan?.flow) forecastView(forecast, { state, month, compact: true });
    else {
      forecast.innerHTML =
        '<div class="pay-call"><div><b>Will rent clear before payday?</b><p>See how a one-week delay changes your lowest balance.</p></div><button id="tryLate" aria-expanded="false">Try a late paycheque</button></div><div id="lateDemo" hidden></div>';
      $("tryLate").onclick = () => {
        const box = $("lateDemo");
        box.hidden = !box.hidden;
        $("tryLate").setAttribute("aria-expanded", !box.hidden);
        $("tryLate").textContent = box.hidden
          ? "Try a late paycheque"
          : "Close example";
        if (!box.hidden)
          forecastView(box, {
            state,
            month,
            sample: true,
            late: true,
            compact: true,
          });
      };
    }
    if (plan)
      flowEditor($("flowEditor"), {
        month, plan, state, commit, ask, change, other,
      });
    planTools(state, month, today, { commit, ask, money, dirty: () => dirty });
    if (!plan)
      installImport({
        state,
        month,
        today,
        money,
        commit,
        ask,
        signed,
        dirty: () => dirty,
        active: () => !locked && !failed,
      });
    else
      wireEntry({
        plan,
        month,
        today,
        money,
        commit,
        ask,
        dirty: other,
        change,
      });
    $("income").required = $("amount").required = true;
    $("income").autocomplete = "off";
    $("income").min = $("amount").min = "0.01";
    for (const key of ["month", "saved"])
      $(key).onchange = (e) => {
        if (validMonth(e.target.value))
          location.hash = page + "/" + e.target.value;
      };
    $("edit").onclick = () => {
      if (dirty && $("plan").hidden) {
        status("Finish or clear your draft before editing the plan.");
        return;
      }
      $("plan").hidden = !$("plan").hidden;
      $("progress").hidden = !$("plan").hidden;
      $("add").querySelector("fieldset").disabled = !$("plan").hidden;
      put("edit", $("plan").hidden ? "Edit plan" : "Cancel");
      if (!$("plan").hidden) change("plan", true);
      if ($("plan").hidden) {
        dirty = false;
        render();
      }
    };
    const values = () => kinds.map((_, i) => amt("cap" + i));
    const draft = !signed && !plan;
    let example = false;
    const bar = document.createElement("section");
    bar.className = "allocation";
    bar.setAttribute("aria-label", "Planned allocation");
    bar.innerHTML =
      '<div class="allocation-track" aria-hidden="true"></div><div class="allocation-key"></div><p id="balanceHint" role="status"></p>';
    if (plan) $("buffer").parentElement.before(bar);
    else {
      const preview = $("add").parentElement;
      $("add").hidden = true;
      preview.querySelector("h2").textContent = "Month preview";
      const title = document.createElement("strong");
      title.id = "allocationAmount";
      const ring = document.createElement("div");
      ring.className = "allocation-circle";
      ring.append(title);
      preview.querySelector("h2").after(ring, bar);
      preview.querySelector(".caption").textContent =
        "After you save, reserve bills here and record expenses against your limits. Practice trades use separate USD funds.";
      $("budgetCSV").closest(".bar").hidden = true;
      $("budgetCSV").closest(".bar").nextElementSibling.hidden = true;
    }
    if (draft) {
      const button = document.createElement("button");
      button.id = "tryPlan";
      button.type = "button";
      button.textContent = "Try a sample month";
      $("edit").after(button);
      button.onclick = () => {
        if (dirty && !example) return;
        example = !example;
        const sample = [3500, 600, 1300, 400, 150, 160, 310, 280];
        ["income", "goal", ...kinds.map((_, i) => "cap" + i)].forEach(
          (key, i) => {
            $(key).value = example ? String(sample[i]) : "";
          },
        );
        change("plan", example);
        button.textContent = example ? "Clear sample" : "Try a sample month";
        compute();
      };
    }
    function compute() {
      const earnings = amt("income"),
        saving = amt("goal");
      const assigned = values().reduce((a, b) => a + b, 0);
      const left = earnings - saving - assigned;
      put("buffer", money(left));
      if (!plan) {
        put("allocationAmount", money(earnings - saving));
        $("allocationAmount").classList.toggle("loss", earnings < saving);
      }
      $("buffer").classList.toggle("over", left < 0);
      const parts = [
        ["Spending", assigned, "#8dbbff"],
        ["Savings", saving, "var(--accent)"],
        ["Buffer", Math.max(0, left), "#c7acf8"],
      ];
      const total = Math.max(1, earnings, saving + assigned);
      if (!plan) {
        const one = assigned / total * 100, two = (assigned+saving) / total * 100;
        $("allocationAmount").parentElement.style.background = earnings || assigned || saving
          ? `conic-gradient(#8dbbff ${one}%, var(--accent) 0 ${two}%, #c7acf8 0)`
          : "var(--line)";
      }
      bar.querySelector(".allocation-track").innerHTML = parts
        .map(
          ([, value, hue]) =>
            `<i style="width:${Math.max(0, (100 * value) / total)}%;background:${hue}"></i>`,
        )
        .join("");
      bar.querySelector(".allocation-key").innerHTML = parts
        .map(
          ([label, value, hue]) =>
            `<b style="--hue:${hue}">${label} <span>${money(value)}</span></b>`,
        )
        .join("");
      put(
        "balanceHint",
        left < 0
          ? "Over income by " +
              money(-left) +
              ". Reduce limits or the savings target."
          : earnings > 0
            ? (example ? "Sample only. " : "") +
              ((100 * saving) / earnings).toFixed(1) +
              "% of take-home pay goes to savings. " +
              (left > 0
                ? "The buffer covers unplanned expenses."
                : "Every dollar is assigned.")
            : "Enter income to preview your savings rate.",
      );
    }
    compute();
    $("plan").oninput = () => {
      example = false;
      if ($("tryPlan")) $("tryPlan").hidden = true;
      change("plan", true);
      compute();
    };

    $("plan").onsubmit = (e) => {
      e.preventDefault();
      if (other("plan")) return;
      commit(
        {
          type: "plan",
          month,
          income: amt("income"),
          goal: amt("goal"),
          limits: values(),
        },
        "Budget saved.",
      );
    };
    $("clearMonth").onclick = () =>
      !other("delete") &&
      ask(
        "Delete " + monthText + "?",
        "Permanently remove the monthly plan and all its expenses.",
        "Delete month",
        () => commit({ type: "clear", month }, "Month deleted."),
      );
    for (const el of document.querySelectorAll("[data-remove]"))
      el.onclick = () =>
        !other("delete") &&
        ask(
          "Remove expense?",
          "This will restore the amount to your remaining budget.",
          "Remove",
          () =>
            commit(
              { type: "remove", month, id: el.dataset.remove },
              "Expense removed.",
            ),
        );
    $("budgetCSV").onclick = () => csv(month, monthRows(month, plan));
    if (page === "activity") {
      const panel = $("panel"), form = $("add").parentElement;
      const rows = $("budgetCSV").closest(".bar").nextElementSibling;
      const statement = panel.querySelector(".statement");
      const dataRows = Array.from(rows.querySelectorAll(".row"));
      const filters = document.createElement("div");
      filters.className = "activity-filter";
      filters.innerHTML = '<label>Filter expenses<select id="activityKind"><option value="">All categories</option>' +
        kinds.map((k,i) => '<option value="' + i + '">' + k + '</option>').join("") +
        '</select></label><output id="activityTotal"></output>';
      const empty = document.createElement("p");
      rows.append(empty);
      const bars = document.createElement("div");
      bars.className = "activity-mix";
      bars.setAttribute("role","group");
      bars.setAttribute("aria-label","Filter recorded expenses by category");
      const totals = kinds.map((_,i)=>expenses.filter(e=>e.kind===i).reduce((sum,e)=>sum+e.amount,0));
      const sumAll = totals.reduce((sum,n)=>sum+n,0);
      if (sumAll) {
        bars.innerHTML = kinds.map((kind,i)=>totals[i] ? `<button data-category="${i}" type="button">
          <span>${kind}</span><b>${money(totals[i])}</b><i><i style="width:${totals[i]/sumAll*100}%"></i></i></button>`:"").join("");

        for(const b of bars.children) b.onclick=()=>{
          $("activityKind").value=b.getAttribute("aria-pressed")==="true" ? "" : b.dataset.category;
          showRows();
        };
      }
      let week = null;
      if (expenses.length) {
        const graph = document.createElement("div");
        rows.before(graph);
        import("./weekly.mjs").then(({weeklyView}) => {
          if (!graph.isConnected) return;
          weeklyView(graph, {
            start: month + "-01",
            length:new Date(Date.UTC(+month.slice(0,4), +month.slice(5), 0)).getUTCDate(),
            recorded:true, entries:expenses.map(e=>({date:e.day,amount:-e.amount})),
            select(selected) { week = selected; showRows(); }
          });
        }).catch(() => { graph.textContent = "Weekly view unavailable. All expenses are still listed."; });
      }
      const showRows = () => {
        let n=0, sum=0;
        const choice = $("activityKind").value;
        for (const b of bars.children) b.setAttribute("aria-pressed",String(b.dataset.category===choice));
        [...expenses].reverse().sort((a,b)=>b.day.localeCompare(a.day)).forEach((e,i) => {
          const show = (choice === "" || Number(choice) === e.kind) &&
            (!week || (e.day >= week.start && e.day <= week.end));
          dataRows[i].hidden = !show;
          if (show) { n++; sum += e.amount; }
        });
        empty.textContent = week ? "No expenses match these filters." : "No expenses in this category.";
        empty.hidden = !expenses.length || n > 0;
        $("activityTotal").textContent = n + (n === 1 ? " expense" : " expenses") + " · C" + money(sum);
      };
      rows.before(filters,bars);
      $("activityKind").onchange = showRows;
      showRows();
      $("panel").querySelector(".balance-card").hidden = true;
      forecast.hidden = scenario.hidden = $("flowEditor").hidden = $("planTools").hidden = true;
      panel.querySelector(".budgetgrid .sheet").hidden = true;
      panel.querySelector(".budgetgrid").classList.add("entry-only");
      const editor = document.createElement("details");
      editor.innerHTML = "<summary>Record spending</summary>";
      form.before(editor);
      editor.append(form);
      form.querySelector("h2").hidden = true;
      rows.addEventListener("click",(e)=>{if(e.target.closest("[data-adjust]")) editor.open=true;},true);
      if (statement && (lastStatement?.month === month || location.hash.endsWith("/review"))) statement.open = true;
    }
  }
  // Revalidate after returning from another device without overwriting a draft.
  document.addEventListener("visibilitychange", async () => {
    if (document.hidden || !signed || locked || $("reviewChanges")) return;
    const start = epoch,
      prior = revision;
    try {
      const result = await api();
      if (
        epoch !== start ||
        revision !== prior ||
        locked ||
        result.revision === prior
      )
        return;
      if (editing()) {
        status(
          "Your account changed on another device. Refresh before continuing.",
        );
        return;
      }
      revision = result.revision;
      state = result.state;
      failed = false;
      render("Loaded the latest account changes.");
    } catch (e) {
      if (epoch === start && e.status === 401) logout();
    }
  });
  window.addEventListener("hashchange", route);
  window.addEventListener("beforeunload", (e) => {
    if (dirty) {
      e.preventDefault();
      e.returnValue = true;
    }
  });
  window.addEventListener("pageshow", (e) => {
    if (e.persisted && signed && !dirty) session(true);
  });
  route();
  return { session };
}
