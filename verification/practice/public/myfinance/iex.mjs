let handle = null;
export function personalQuote(data, s, now = Date.now()) {
  const q = data?.quotes?.[s],
    at = Date.parse(q?.t);
  if (
    data?.feed !== "iex" ||
    !q ||
    !Number.isFinite(at) ||
    at > now + 3000 ||
    ![q.bp, q.ap].every(
      (n) => typeof n === "number" && Number.isFinite(n) && n > 0,
    ) ||
    q.ap < q.bp
  )
    throw Error("No valid two-sided quote for " + s);
  return { bid: q.bp, ask: q.ap, at, current: now - at <= 15000 };
}
export function attachIex(s) {
  const box = document.createElement("details");
  box.innerHTML =
    '<summary>Personal real-time IEX quotes</summary><p>Alpaca Basic covers IEX only. Use your own paper account on desktop Chromium. Your local helper requests bid and ask every five seconds. The app reads the quote file on this device. Your credentials stay with the helper. These quotes are for reference only.</p><ol><li><a href="/myfinance/iex.py.txt" download="myfinance-iex.py">Download Python helper</a> and review the code.</li><li>Set APCA_API_KEY_ID and APCA_API_SECRET_KEY locally, then run <code>python3 myfinance-iex.py</code> in a writable folder.</li><li>Choose the generated <code>myfinance-iex.json</code> file below. Stop the helper with Ctrl+C.</li></ol><div class="line"><button id="selectIex">Choose quote file</button><button id="forgetIex">Disconnect</button></div><p id="iexState"></p>';
  document.getElementById("widget").before(box);
  const input = box.querySelector("#selectIex"),
    disconnect = box.querySelector("#forgetIex"),
    state = box.querySelector("#iexState");
  let reading = false;
  const fmt = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 4,
  });
  async function refresh() {
    if (!box.isConnected || reading || document.hidden) return;
    disconnect.hidden = !handle;
    if (!handle) {
      state.textContent = window.showOpenFilePicker
        ? "No local feed connected."
        : "Local file access needs a desktop browser with the File System Access API.";
      return;
    }
    const h = handle;
    reading = true;
    try {
      const f = await h.getFile();
      if (f.name !== "myfinance-iex.json" || f.size > 12000) throw Error();
      const q = personalQuote(JSON.parse(await f.text()), s);
      if (h === handle)
        state.textContent =
          (q.current ? "Recent quote" : "Stale or market closed") +
          " · IEX " +
          s +
          " · Bid " +
          fmt.format(q.bid) +
          " · Ask " +
          fmt.format(q.ask) +
          " · " +
          new Date(q.at).toLocaleString();
    } catch {
      if (h === handle)
        state.textContent =
          "Quote unavailable. Check the helper and choose its JSON file again.";
    } finally {
      reading = false;
    }
  }
  input.disabled = !window.showOpenFilePicker;
  input.onclick = async () => {
    try {
      const [f] = await window.showOpenFilePicker({
        multiple: false,
        types: [
          {
            description: "IEX quotes",
            accept: { "application/json": [".json"] },
          },
        ],
      });
      if (f.name !== "myfinance-iex.json") {
        state.textContent = "Choose myfinance-iex.json only.";
        return;
      }
      handle = f;
      refresh();
    } catch (e) {
      if (e.name !== "AbortError")
        state.textContent = "Couldn’t read the quote file. Try again.";
    }
  };
  disconnect.onclick = () => {
    handle = null;
    state.textContent = "Disconnected.";
    disconnect.hidden = true;
  };
  box.open = !!handle;
  refresh();
  const timer = setInterval(() => {
    if (!box.isConnected) clearInterval(timer);
    else if (box.open) refresh();
  }, 2500);
}
