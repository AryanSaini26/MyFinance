import {showReplay} from "./receipt.mjs";
const $ = name=>document.getElementById(name);

function coverageChart(slots, sampling) {
  if (!Array.isArray(slots) || slots.length!==96 || slots.some(n=>!Number.isInteger(n)||n<0||n>3)) return "";
  const count = code=>slots.filter(n=>n===code).length;
  const labels = ["Unsampled","Partial","All sampled","Error observed"];
  let summary = "";
  if (sampling && ["longestMinutes","trailingMinutes","partial","failed"].every(key =>
    Number.isInteger(sampling[key]) && sampling[key] >= 0 && sampling[key] <= 1425)) {
    const latest = Number.isSafeInteger(sampling.lastCompleteStart)
      ? new Date(sampling.lastCompleteStart).toLocaleString() : "none recorded";
    summary = `<p>Last 95 closed intervals · Longest gap ${sampling.longestMinutes} min · Current gap ${sampling.trailingMinutes} min</p>
    <p>Partial coverage in ${sampling.partial} · Server errors in ${sampling.failed}. These can overlap. Last interval with all routes started at ${latest}.</p>`;
  }
  return `<section class="sampling" aria-label="15-minute monitoring intervals, oldest first">
  <h3>Monitoring coverage</h3>
  <div class="observations" aria-hidden="true">${slots.map(n=>`<i class="state-${n}"></i>`).join("")}</div>
  <div class="health-key">${[2,1,3,0].map(n=>`<span><i class="state-${n}"></i>${labels[n]} · ${count(n)}</span>`).join("")}</div>
  <p>Each bar represents 15 minutes, oldest first. The last interval is still open. Missing observations leave availability unknown.</p>${summary}</section>`;
}

export async function statusPanel(signal) {
  const panel = $("panel"),
    checks = document.createElement("div"),
    view = document.createElement("section");
  view.className = "sheet";
  view.textContent = "Checking service health…";
  checks.append(view);
  panel.append(checks);
  // The replay has its own datastore, deadline and historical fallback.
  // Replacing the practice result must never erase a completed replay.
  const scope = new AbortController();
  const cancel = AbortSignal.any([signal,scope.signal]);
  void showReplay(checks,cancel);
  try {
    const r = await fetch("/api/practice-health", {
      cache: "no-store",
      credentials: "omit",
      signal: AbortSignal.any([cancel,AbortSignal.timeout(8000)]),
    });
    if (!r.ok) throw Error();
    const { routes, at, watch, replayOK, revision, coverage, intervals, sampling, diagnostics = [] } = await r.json();
    const probes = routes.filter((t) => t.route.startsWith("smoke_"));
    const total = probes.reduce((sum, t) => sum + t.requests, 0);
    const errors = probes.reduce((sum, t) => sum + t.errors, 0);
    const recent = ["smoke_books", "smoke_markets", "smoke_history"].every(
      key => probes.some(t => t.route === key && t.latest >= Math.floor(at / 900000) - 1),
    );
    const monitor = total
      ? `${((total - errors) * 100 / total).toFixed(2)}% of monitored requests avoided server errors (${total - errors} of ${total}). ${recent ? "All three routes sampled in the last two intervals." : "Recent coverage incomplete."}`
      : "Waiting for monitor requests.";
    const build = /^[0-9a-f]{40}$/.test(revision)
      ? ` · <a href="https://github.com/AryanSaini26/MyFinance/commit/${revision}" target="_blank" rel="noopener">Practice source ${revision.slice(0, 8)}</a>`
      : "";
    view.innerHTML =
      '<div class="line"><h2>Storage reachable</h2><button id="probe">Refresh status</button></div><p class="caption">Rolling day · Updated ' +
      new Date(at).toLocaleString() +
      build + "</p>" + coverageChart(intervals, sampling) + "<p>" +
      monitor +
      (Number.isInteger(coverage) ? ` ${coverage}/96 quarter-hours sampled across all three routes.` : "") +
      (diagnostics.length ? "</p><p>Provider signals · " + diagnostics
        .filter(d => /^[a-z_]+$/.test(d.route) && /^[a-z]+$/.test(d.outcome) && /^[a-z]+$/.test(d.cause) && Number.isInteger(d.count))
        .map(d => `${d.route} ${d.outcome} (${d.cause}) × ${d.count}`).join(" · ") : "") +
      " · Budget retry test · " +
      (replayOK === true ? "1 entry after 2 imports" : replayOK === false ? "Check failed" : "No result") +
      "</p><p>Background checks · " +
      watch.status +
      " · " +
      (watch.beat
        ? new Date(watch.beat).toLocaleString()
        : "Waiting for the first check") +
      " · " +
      (watch.waiting ?? 0) +
      " accounts due · Oldest wait " +
      Math.ceil((watch.oldestMs ?? 0) / 60000) +
      " min" +
      (watch.incident
        ? " · Incident since " + new Date(watch.incident).toLocaleString()
        : watch.recovered
          ? " · Recovered " + new Date(watch.recovered).toLocaleString()
          : "") +
      "</p>" +
      [
        "books",
        "markets",
        "history",
        "account",
        "smoke_books",
        "smoke_markets",
        "smoke_history",
      ]
        .map((key, i) => {
          const t = routes.find((r) => r.route === key);
          return (
            '<div class="row"><b>' +
            [
              "Order book snapshots",
              "Market series",
              "Daily history",
              "Account & sync",
              "Monitor · Order book",
              "Monitor · Charts",
              "Monitor · Daily history",
            ][i] +
            "</b>" +
            (t
              ? "<span>" +
                t.requests.toLocaleString() +
                (t.requests === 1 ? " request<br>" : " requests<br>") + t.errors + (t.errors === 1 ? " server error" : " server errors") + "</span><span>" +
                t.meanMs + " ms avg<br>" + t.slow + " over 2s</span><span>" +
                (t.samples
                  ? "p95 " + (t.p95UpperMs ? "≤ " + t.p95UpperMs : "&gt; 10000") +
                    " ms<br>" + t.samples.toLocaleString() + (t.samples === 1 ? " sample" : " samples")
                  : "Waiting for p95 samples") + "</span>"
              : "<span>No requests yet</span>") +
            "</div>"
          );
        })
        .join("") +
      '<p class="caption">API p95 shows the upper edge of a latency bucket. Monitor percentages cover sampled requests in 15-minute intervals. They do not measure continuous uptime. The retry test uses an isolated example budget. Empty periods have no samples. Counts exclude direct WebSocket and TradingView traffic. Client validation and expired sign-ins are excluded from the server error count.</p>';
  } catch {
    view.innerHTML =
      '<div class="line"><h2>Practice service</h2><button id="probe">Refresh status</button></div>' +
      '<p role="status">Status unavailable. Storage, market and order checks could not be read.</p>';
  }
  view.querySelector("#probe").onclick = () => {
    scope.abort();
    checks.remove();
    statusPanel(signal);
  };
}
