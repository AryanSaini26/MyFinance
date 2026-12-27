// Only the small, synthetic Go replay is exposed here. No account is queried.
export function readReceipt(value, now = Date.now()) {
  if (
    value?.mode !== "synthetic" ||
    !value.ok ||
    !/^[0-9a-f]{40}$/.test(value.sha) ||
    value.deliveries !== 2 ||
    value.transactions !== 2 ||
    value.ledger_events !== 2 ||
    value.duplicates !== 0 ||
    ![value.samples, value.p95_ms, value.uptime_seconds].every(
      (n) => Number.isSafeInteger(n) && n >= 0,
    ) ||
    value.samples < 2 ||
    value.samples > 128
  )
    return null;
  const at = Date.parse(value.checked_at);
  if (!Number.isFinite(at) || at > now + 60000) return null;
  return { ...value, at, stale: now - at > 960000 };
}

export async function showReplay(view, signal) {
  const box = document.createElement("div");
  const heading = document.createElement("h2");
  const text = document.createElement("p");
  const link = document.createElement("a");
  heading.textContent = "Go + PostgreSQL · Synthetic replay";
  text.setAttribute("role", "status");
  text.textContent = "Checking the latest replay…";
  link.textContent = "How the replay works ↗";
  link.href =
    "https://github.com/AryanSaini26/MyFinance/blob/main/docs/sync-pilot.md";
  box.className = "sheet";
  box.append(heading, text, link);
  view.prepend(box);
  const source = document.createElement("a");
  source.hidden = true;
  const note = document.createElement("p");
  note.className = "caption";
  box.append(source,note);
  let last = null;
  for (let attempt = 0; attempt < 2 && !signal.aborted; attempt++) {
    if (attempt) {
      // The worker caches a failed refresh for 15 seconds. Never poll while
      // idle, on other pages or after the user explicitly refreshes.
      if (document.hidden) return;
      note.textContent = "Waiting for the replay service. One more check in 16 seconds.";
      await new Promise(resolve => {
        const done = () => {
          clearTimeout(timer);
          signal.removeEventListener("abort",done);
          document.removeEventListener("visibilitychange",done);
          resolve();
        };
        const timer = setTimeout(done,16000);
        signal.addEventListener("abort",done,{once:true});
        document.addEventListener("visibilitychange",done,{once:true});
      });
      if (signal.aborted || !box.isConnected) return;
      if (document.hidden) {
        note.textContent = "Automatic retry paused. Refresh status when ready.";
        return;
      }
      note.textContent = "Rechecking the replay service…";
    }
    try {
      const response = await fetch("/api/sync-receipt", {
        credentials:"omit", cache:"no-store", signal:AbortSignal.any([signal,AbortSignal.timeout(7000)])
      });
      if (!response.ok) throw Error();
      const receipt = readReceipt(await response.json());
      if (signal.aborted) return;
      if (!receipt) throw Error();
      const {sha,samples,p95_ms,at} = receipt;
      const historical = receipt.stale || response.headers.get("X-Replay-State")==="historical";
      last = receipt;
      text.textContent = (historical ? "Historical check" : "Verified") + " · " + new Date(at).toLocaleString() +
        " · 2 page deliveries · 2 transactions · 2 ledger events · 0 duplicate IDs. " +
        (samples>=100 ? `p95 ${p95_ms} ms from ${samples} recent sync calls.` : `${samples} calls sampled. Latency shown after 100.`) +
        " Fictional data only.";
      source.href = "https://github.com/AryanSaini26/MyFinance/commit/"+sha;
      source.textContent = "Go source "+sha.slice(0,8);
      source.hidden = false;
      source.style.marginInlineStart="14px";
      if (!historical) {note.remove();return;}
    } catch {
      if (signal.aborted) return;
      if (!last) text.textContent = "No current replay receipt. The worker may be asleep or unavailable.";
    }
  }
  note.textContent = "Current verification unavailable. Refresh status to try again.";
}
