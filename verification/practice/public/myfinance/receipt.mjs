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

export async function showReplay(view) {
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
  try {
    const response = await fetch("/api/sync-receipt", {
      credentials: "omit",
      cache: "no-store",
      signal: AbortSignal.timeout(7000),
    });
    if (!response.ok) throw Error();
    const receipt = readReceipt(await response.json());
    if (!receipt) throw Error();
    const { sha, samples, p95_ms, at, stale } = receipt;
    text.textContent =
      (stale ? "Last verified (delayed)" : "Verified") +
      " · " +
      new Date(at).toLocaleString() +
      " · 2 page deliveries · 2 transactions · 2 ledger events · 0 duplicate IDs. " +
      (samples >= 100
        ? `p95 ${p95_ms} ms from ${samples} recent sync calls.`
        : `${samples} calls sampled. Latency shown after 100.`) +
      " Fictional data only. This check covers replay, not queue health.";
    const source = document.createElement("a");
    source.href = "https://github.com/AryanSaini26/MyFinance/commit/" + sha;
    source.textContent = "Go source " + sha.slice(0, 8);
    box.append(" · ", source);
  } catch {
    text.textContent =
      "No current replay receipt. The worker may be asleep or unavailable. Refresh to retry.";
  }
}
