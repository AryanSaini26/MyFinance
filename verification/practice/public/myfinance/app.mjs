import { mountDesk } from "./desk.mjs?v=64";
import { trendChoices } from "./closes.mjs";
import { validateSeries } from "../terminal/strategy.mjs";
import { initial, replay, tape } from "./replay.mjs";
const $ = (id) => document.getElementById(id),
  show = (k, v) => ($(k).textContent = v);
const usd = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }),
  money = (n) => usd.format(n / 100);
const pct = (n) => (n > 0 ? "+" : "") + (100 * n).toFixed(2) + "%";
const date = (s) =>
  new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(s));
let state = initial(),
  equity = false,
  remote = null,
  signed = false,
  busy = false,
  callback;
const chart = (first, second) => {
  const union = [...first, ...second],
    lo = Math.min(...union),
    span = Math.max(0.01, Math.max(...union) - lo);
  const path = (arr) =>
    arr
      .map(
        (n, i) =>
          (i ? "L" : "M") +
          ((i * 680) / (arr.length - 1)).toFixed(1) +
          " " +
          (203 - (188 * (n - lo)) / span).toFixed(2),
      )
      .join(" ");
  const d = path(first);
  return (
    '<svg aria-hidden="true" viewBox="0 0 680 218" preserveAspectRatio="none"><defs><linearGradient id="fill" x2="0" y2="1"><stop stop-color="var(--mf-action)" stop-opacity=".22"/><stop offset="1" stop-color="var(--mf-action)" stop-opacity="0"/></linearGradient></defs>' +
    [16, 63, 110, 157, 204]
      .map(
        (y) =>
          '<path d="M0 ' +
          y +
          'H680" stroke="var(--chart-grid)" stroke-dasharray="3 5"/>',
      )
      .join("") +
    '<path d="' +
    d +
    'L680 218H0Z" fill="url(#fill)"/><path d="' +
    path(second) +
    '" stroke="var(--mf-amber)" stroke-width="2" stroke-dasharray="5 4" fill="none"/><path d="' +
    d +
    '" stroke="var(--mf-action)" stroke-width="2.5" fill="none" stroke-linejoin="round" vector-effect="non-scaling-stroke"/><circle cx="680" cy="' +
    (203 - (188 * (first.at(-1) - lo)) / span) +
    '" r="4.5" fill="var(--mf-action)" stroke="var(--mf-surface)" stroke-width="2"/></svg>'
  );
};
let instrument = "sample",
  series = tape,
  loading = false;
function setSeries(id, prices) {
  instrument = id;
  series = prices;
  $("tape").value = id;
  $("save").hidden = id !== "sample";
  show(
    "mode",
    id === "sample"
      ? "Investing practice  /  Simulated prices"
      : "Investing practice  /  Historical prices",
  );
}
async function market(id) {
  if (loading || busy) return;
  loading = true;
  account();
  show("chartTitle", "Loading completed days…");
  try {
    let next = tape;
    if (id !== "sample") {
      const res = await fetch("/api/closes/" + id, {
        credentials: "omit",
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) throw Error();
      const data = await res.json();
      next = validateSeries(data.rows);
      if (
        data.symbol !== id ||
        next.length !== 204 ||
        Date.parse(next.at(-1).d) !==
          Math.floor(Date.now() / 86400000) * 86400000 - 86400000
      )
        throw Error();
    }
    setSeries(id, next);
    state = initial();
    equity = false;
    draw();
    show(
      "message",
      id === "sample"
        ? "Sample loaded · Save progress with Google."
        : "Historical exercise · Local only. Export the journal to keep a record.",
    );
  } catch {
    $("tape").value = instrument;
    draw();
    show(
      "message",
      id + " history unavailable. Your previous run is unchanged. Retry later.",
    );
  } finally {
    loading = false;
    account();
  }
}
$("tape").onchange = () => {
  const id = $("tape").value;
  $("tape").value = instrument;
  if (state[0])
    ask(
      "Change price history?",
      "This will replace the run in this tab. Export your journal first to keep it.",
      "Change",
      () => market(id),
    );
  else market(id);
};
function draw() {
  const [step, mask, fee] = state,
    r = replay(state, series),
    end = step === 6;
  $("cost").value = fee;
  $("cost").disabled = !!step;
  show("costlabel", fee + " bps · " + (fee / 100).toFixed(2) + "%");
  document.querySelector(".meter").innerHTML = Array.from(
    { length: 6 },
    (_, i) => '<i class="' + (i < step ? "on" : "") + '"></i>',
  ).join("");
  $("actions").hidden = end;
  $("end").hidden = !end;
  show("stage", end ? "Run complete" : "Decision " + (step + 1) + " of 6");
  show("invest", r.invested ? "Stay invested" : "Invest");
  show("wait", r.invested ? "Sell" : "Stay in cash");
  show(
    "question",
    end ? "How did you do?" : r.invested ? "Hold or sell?" : "Invest or wait?",
  );
  show(
    "reason",
    end
      ? "You finished " +
          (r.account === r.hold
            ? "level with"
            : money(Math.abs(r.account - r.hold)) +
              (r.account > r.hold ? " ahead of" : " behind")) +
          " buy & hold after fees."
      : date(r.latest.d) +
          " · The price is " +
          Math.abs((r.latest.p / r.average - 1) * 100).toFixed(2) +
          "% " +
          (r.latest.p >= r.average ? "above" : "below") +
          " its 21-day average of " +
          usd.format(r.average) +
          ". You’re " +
          (r.invested ? "invested." : "in cash."),
  );
  show(
    "timing",
    end
      ? "Try again with different costs or decisions."
      : "Orders fill at the next close. Trading costs lock after your first choice.",
  );
  for (const id of ["export", "reset", "equity"]) $(id).disabled = !step;
  for (const [id, val] of Object.entries({
    hold: r.hold,
    balance: r.account,
    fees: r.fees,
  }))
    show(id, money(val));
  show("dip", pct(r.dip));
  $("price").setAttribute("aria-pressed", !equity);
  $("equity").setAttribute("aria-pressed", equity);
  const a = r.series.slice(-64),
    v = a.map((x) => x.p),
    avg = v.map(
      (_, i) =>
        r.series
          .slice(
            r.series.length - v.length + i - 20,
            r.series.length - v.length + i + 1,
          )
          .reduce((s, row) => s + row.p, 0) / 21,
    );
  const days = equity ? r.series.slice(83) : a,
    change = equity ? r.account / 1e6 - 1 : r.change;
  show(
    "chartTitle",
    (instrument === "sample"
      ? "Synthetic USD"
      : instrument + " / USD · Kraken") +
      " · Through " +
      r.latest.d,
  );
  $("trend").hidden = !step;
  if (step) {
    const rule = replay(
      [step, trendChoices(series, step), fee],
      series,
    ).account;
    show(
      "trend",
      "21-day trend rule  ·  " +
        money(rule) +
        "  ·  " +
        (rule === r.account
          ? "Level with your result"
          : money(Math.abs(r.account - rule)) +
            (r.account > rule ? " behind you" : " ahead of you")) +
        " after the same fees.",
    );
  }
  $("quote").innerHTML =
    '<span class="big">' +
    (equity ? money(r.account) : usd.format(r.latest.p)) +
    '</span><span class="' +
    (change >= 0 ? "up" : "down") +
    '">' +
    pct(change) +
    (equity ? " since start" : " past 20 days") +
    "</span>";
  $("figure").innerHTML = equity ? chart(r.values, r.passive) : chart(v, avg);
  $("dates").innerHTML = [0, 0.33, 0.66, 1]
    .map(
      (f) =>
        "<span>" + date(days[Math.round((days.length - 1) * f)].d) + "</span>",
    )
    .join("");
  show("legend", equity ? "━ Your balance" : "━ Daily close");
  show("compare", equity ? "┄ Buy & hold" : "┄ 21-day average");
  const last = r.history.at(-1);
  show(
    "summary",
    last
      ? "Round " +
          step +
          " · " +
          last.action +
          " · " +
          money(last.change) +
          " after fees. " +
          (end ? "Final portfolio " : "Current portfolio ") +
          money(r.account) +
          "."
      : "Your first decision will show up here with its fill price and cost.",
  );
  $("records").innerHTML = r.history
    .map(
      (h, i) =>
        '<div class="entry"><strong>' +
        (i + 1) +
        " · " +
        h.action +
        "</strong><span>" +
        date(h.decision) +
        "</span><span>" +
        (h.fill
          ? date(h.execution) +
            " fill " +
            usd.format(h.fill) +
            " · " +
            money(h.fee) +
            " fee"
          : "No trade · no fee") +
        "</span><span>" +
        money(h.change) +
        "</span></div>",
    )
    .join("");
}
function decide(yes) {
  const [n, m, b] = state;
  if (n === 6) return;
  state = [n + 1, m + (yes ? 2 ** n : 0), b];
  equity = n === 5;
  draw();
  show(
    "message",
    instrument === "sample"
      ? "Unsaved run · Save progress to continue on another device."
      : "Local market replay · Export your journal to keep it.",
  );
  if (innerWidth < 881)
    document.querySelector(".chart").scrollIntoView({ block: "start" });
  if (n === 5) $("end").focus({ preventScroll: true });
}
$("invest").onclick = () => decide(true);
$("wait").onclick = () => decide(false);
$("price").onclick = () => {
  equity = false;
  draw();
};
$("equity").onclick = () => {
  equity = true;
  draw();
};
$("cost").oninput = (e) => {
  state[2] = Number(e.target.value);
  draw();
};
$("end").onclick = () => $("review").focus();
function ask(title, context, action, fn) {
  callback = fn;
  show("dialogtitle", title);
  show("context", context);
  show("notice", "");
  $("gis").replaceChildren();
  $("confirm").hidden = !fn;
  show("confirm", action);
  $("modal").showModal();
}
$("close").onclick = () => $("modal").close();
$("confirm").onclick = () => {
  $("modal").close();
  callback?.();
};
$("reset").onclick = () =>
  ask(
    "Restart this run?",
    "Unsaved decisions will be lost. Any saved copy stays online.",
    "Restart",
    () => {
      state = initial();
      equity = false;
      draw();
      show("message", "Run restarted.");
      $("invest").focus();
    },
  );
$("export").onclick = () => {
  const rows = replay(state, series).history,
    fields = Object.keys(rows[0]);
  const csv = [
    "decision_date,next_close_date,action,fill_usd,fee_cents,change_cents,balance_cents",
    ...rows.map((h) => fields.map((k) => h[k]).join(",")),
  ].join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  a.download = "myfinance-" + instrument + "-" + series[83].d + ".csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
function account() {
  for (const id of ["invest", "wait", "tape", "reset", "cost"]) {
    $(id).disabled =
      loading ||
      (id === "tape" && busy) ||
      (id === "reset" && !state[0]) ||
      (id === "cost" && !!state[0]);
  }
  $("signin").hidden = signed;
  $("logout").hidden = !signed;
  $("restore").hidden = $("remove").hidden = !signed || !remote?.state;
  for (const id of ["save", "signin", "logout", "remove", "restore"])
    $(id).disabled = busy || loading;
}
async function request(endpoint, method = "GET", data, version) {
  const headers = { "X-Practice": "1", "Content-Type": "application/json" };
  if (version) headers["If-Match"] = '"' + version + '"';
  const res = await fetch("/api/practice/" + endpoint, {
    method,
    headers,
    cache: "no-store",
    signal: AbortSignal.timeout(12000),
    body: data ? JSON.stringify(data) : undefined,
  });
  if (!res.ok) throw res.status;
  return res.json();
}
async function refresh(after = false) {
  try {
    if (!after && !(await request("session")).signedIn) {
      remote = null;
      signed = false;
      account();
      await desk.session(false, false);
      return;
    }
    remote = await request("replay");
    signed = true;
    show(
      "message",
      remote.state
        ? "Signed in · Load your saved run or save this one."
        : "Signed in · Save to continue on another device.",
    );
  } catch (e) {
    remote = null;
    signed = false;
    if (after || e !== 401)
      show(
        "message",
        "Account unavailable. Guest play still works. Retry sign-in.",
      );
  }
  account();
  await desk.session(signed, after);
}
async function signIn(saveAfter) {
  if (location.hostname === "myfinance.aryansaini.dev") {
    ask("Continue to your account",
      "Sign-in stays on aryansaini.dev. Leaving this page clears guest budgets and trades. Export them first if you want a copy.",
      "Continue to sign-in", () => location.assign("https://aryansaini.dev/myfinance/?account=signin" + location.hash));
    return;
  }
  ask(
    "Sign in to MyFinance",
    "Sign in for 24 hours to load your budget and paper portfolio. This replaces guest data. Export your month and history first. You can restore a budget CSV to an empty month after signing in.",
    "",
    null,
  );
  show("notice", "Loading Google sign-in…");
  try {
    const { nonce, client } = await request("challenge", "POST");
    if (!window.google?.accounts?.id)
      await new Promise((ok, fail) => {
        const script = document.createElement("script");
        script.src = "https://accounts.google.com/gsi/client";
        script.async = true;
        const timer = setTimeout(fail, 12000);
        script.onload = () => {
          clearTimeout(timer);
          ok();
        };
        script.onerror = fail;
        document.head.append(script);
      });
    if (!$("modal").open || callback) return;
    google.accounts.id.initialize({
      client_id: client,
      nonce,
      auto_select: false,
      callback: async ({ credential }) => {
        if (!$("modal").open || callback) return;
        try {
          show("notice", "Checking your account…");
          await request("google", "POST", { credential });
          $("modal").close();
          await refresh(true);
          if (signed && saveAfter) save();
        } catch {
          show(
            "notice",
            "Couldn’t verify sign-in. Close and start again. Your run is still here.",
          );
        }
      },
    });
    google.accounts.id.renderButton($("gis"), {
      theme: "outline",
      size: "large",
      type: "standard",
      text: "signin_with",
      width: Math.min(320, $("context").clientWidth),
    });
    show(
      "notice",
      "Your monthly plans, spending and paper trades save automatically. Sample replays save on request.",
    );
  } catch {
    show(
      "notice",
      "Google sign-in could not load. Check your connection and try again.",
    );
  }
}
async function write(method) {
  busy = true;
  account();
  const snap = state.slice();
  try {
    if (method === "logout") {
      await request("logout", "POST");
      remote = null;
      signed = false;
      desk.session(false, true);
      setSeries("sample", tape);
      state = initial();
      equity = false;
      draw();
      show("message", "Signed out. You can continue as a guest.");
      return;
    }
    const saved = await request(
      "replay",
      method,
      method === "PUT" ? snap : null,
      remote?.revision || "new",
    );
    remote =
      method === "DELETE" ? null : { state: snap, revision: saved.revision };
    show(
      "message",
      method === "DELETE"
        ? "Saved run deleted. The current run is still here."
        : snap.join() === state.join()
          ? "Progress saved to your account."
          : "Saved the earlier view. New changes are still in this tab.",
    );
  } catch (e) {
    if (e === 401) {
      signed = false;
      desk.session(false, true);
      remote = null;
    }
    if (e === 412) {
      await refresh();
      show(
        "message",
        "Another device changed your save. Review the saved run before replacing it.",
      );
    } else
      show(
        "message",
        e === 401
          ? "Session expired. Sign in again."
          : "Request failed. Your run is still here. Please retry.",
      );
  } finally {
    busy = false;
    account();
  }
}
function save() {
  if (!signed) return signIn(true);
  if (remote?.state)
    return ask(
      "Replace saved progress?",
      "Your previous saved run will be replaced by this one.",
      "Replace",
      () => write("PUT"),
    );
  return write("PUT");
}
$("signin").onclick = () => signIn(false);
$("save").onclick = save;
$("logout").onclick = () =>
  ask(
    "Sign out?",
    "This clears the current view, including unsaved choices.",
    "Sign out",
    () => write("logout"),
  );
$("remove").onclick = () =>
  ask(
    "Delete saved run?",
    "Your saved copy will be permanently removed from your account.",
    "Delete",
    () => write("DELETE"),
  );
$("restore").onclick = () =>
  ask(
    "Load saved run?",
    "This replaces the decisions in this tab.",
    "Load",
    () => {
      setSeries("sample", tape);
      state = remote.state.slice();
      equity = state[0] === 6;
      draw();
      show("message", "Loaded your saved progress.");
    },
  );
const desk = mountDesk({
  readReplay: () => ({ state: state.slice(), series, instrument }),
  ask,
  expire: () => {
    signed = false;
    remote = null;
    state = initial();
    equity = false;
    setSeries("sample", tape);
    draw();
    account();
  },
});
draw();
busy = true;
account();
refresh().finally(() => {
  if (!signed && location.origin === "https://aryansaini.dev" &&
      new URLSearchParams(location.search).get("account") === "signin") {
    history.replaceState(null, "", location.pathname + location.hash);
    signIn(false);
  }
  busy = false;
  account();
});
