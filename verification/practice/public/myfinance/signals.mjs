// One anonymous event of each type per page load. No URL, price, account,
// order, free text, or identifier is sent. Respect the site-wide opt-out.
const sent = new Set();
const kinds = new Set([
  "sample",
  "shift",
  "compare",
  "chart",
  "fallback",
  "missing",
  "delayed",
]);
export function count(kind) {
  if (
    !kinds.has(kind) ||
    sent.has(kind) ||
    typeof navigator === "undefined" ||
    navigator.webdriver ||
    navigator.globalPrivacyControl ||
    navigator.doNotTrack === "1"
  )
    return;
  try {
    if (localStorage.getItem("skip-counts") === "yes") return;
    sent.add(kind);
    fetch("/count/mf_" + kind, {
      method: "POST",
      mode: "same-origin",
      credentials: "omit",
      referrerPolicy: "origin",
      headers: { "X-Site-Count": "1" },
      keepalive: true,
    }).catch(() => {});
  } catch {}
}
