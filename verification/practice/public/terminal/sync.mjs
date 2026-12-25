export function connectBooks({ snapshot, pause, load }) {
  const $ = (id) => document.getElementById(id);
  const open = $("book-account"),
    picker = $("book"),
    panel = document.createElement("dialog");
  panel.className = "sync-books";
  panel.setAttribute("aria-labelledby", "cloud-title");
  panel.innerHTML =
    '<div class="row"><h2 id="cloud-title">MyFinance account</h2><button id="closeCloud">Close</button></div><p id="cloud-info" role="status"></p><p>Synthetic books have their own balance. Restoring replaces the local copy, which stays on this device after sign-out.</p><div class="row"><button id="pushBook">Save book</button><button id="pullBook">Restore book</button><button id="eraseBook">Delete cloud copy</button></div><p><a href="https://aryansaini.dev/myfinance/#classic" target="_top">Account &amp; sign-in ↗</a> · <a href="/myfinance/#markets" target="_top">Live markets ↗</a></p>';
  panel.insertAdjacentHTML(
    "beforeend",
    '<div id="cloud-confirm" hidden><button id="cloud-yes">Confirm</button> <button id="cloud-no">Cancel</button></div>',
  );
  document.body.append(panel);
  let slot,
    version,
    remote,
    busy = false;
  const info = (t) => ($("cloud-info").textContent = t);
  function buttons(on) {
    $("pushBook").disabled = !on;
    $("pullBook").disabled = $("eraseBook").disabled = !on || !remote;
  }
  async function request(method = "GET") {
    if (busy || picker.selectedIndex !== slot) return;
    busy = true;
    buttons(false);
    info("Checking account…");
    try {
      const signal = AbortSignal.timeout(12000);
      if (method === "GET") {
        const status = await fetch("/api/practice/session", { cache: "no-store", signal });
        if (!status.ok) throw status.status;
        if (!(await status.json()).signedIn) {
          info("Sign in to MyFinance to save or restore a practice book.");
          return;
        }
        if (!panel.open || picker.selectedIndex !== slot) return;
      }
      const r = await fetch("/api/practice/classic" + slot, {
        method,
        headers: {
          "X-Practice": "1",
          "Content-Type": "application/json",
          "If-Match": '"' + version + '"',
        },
        cache: "no-store",
        body: method === "PUT" ? JSON.stringify(snapshot()) : undefined,
        signal,
      });
      if (!r.ok) throw r.status;
      const data = await r.json();
      if (!panel.open) return;
      version = data.version;
      remote = method === "PUT" ? snapshot() : data.events;
      info(
        (method === "PUT"
          ? "Saved · "
          : method === "DELETE"
            ? "Deleted · "
            : "") +
          "Practice " +
          (slot ? "B" : "A") +
          (remote
            ? " · " + new Date(data.updated).toLocaleString()
            : " · No cloud copy"),
      );
      buttons(true);
    } catch (e) {
      info(
        e === 401
          ? "Sign in to MyFinance first."
          : e === 412
            ? "Saved on another device. Close and reopen to refresh."
            : e === 422
              ? "This book couldn’t be replayed. Save up to 300 actions."
              : "Couldn’t reach your account. Close and try again.",
      );
    } finally {
      busy = false;
    }
  }
  open.disabled = false;
  open.onclick = () => {
    if (busy) return;
    pause();
    slot = picker.selectedIndex;
    remote = null;
    version = "new";
    panel.showModal();
    request();
  };
  $("closeCloud").onclick = () => panel.close();
  function check(message, action) {
    buttons(false);
    info(message);
    $("cloud-confirm").hidden = false;
    $("cloud-yes").onclick = () => {
      $("cloud-confirm").hidden = true;
      action();
    };
    $("cloud-no").onclick = () => {
      $("cloud-confirm").hidden = true;
      request();
    };
    $("cloud-no").focus();
  }
  $("pushBook").onclick = () =>
    remote
      ? check("Replace the saved cloud book with this session?", () =>
          request("PUT"),
        )
      : request("PUT");
  $("pullBook").onclick = () => {
    if (remote)
      check("Replace this local session with the saved book?", () => {
        load(remote);
        panel.close();
      });
  };
  $("eraseBook").onclick = () =>
    check("Permanently delete this cloud book?", () => request("DELETE"));
  panel.onclose = () => {
    $("cloud-confirm").hidden = true;
    $("cloud-yes").onclick = null;
    remote = null;
    buttons(false);
  };
  if (typeof BroadcastChannel !== "undefined") {
    const channel = new BroadcastChannel("mf-practice");
    channel.onmessage = (e) => {
      if (e.data === "identity") panel.close();
    };
  }
}
