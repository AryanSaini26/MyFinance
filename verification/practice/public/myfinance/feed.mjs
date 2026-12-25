import { chartHistory } from "./candles.mjs";
import { instrument, fresh, fromBook, isStock, venues } from "./ledger.mjs";
// Each visible market gets one stream. REST is used only at startup or on a gap.
export function stream(symbol, period, render, history, venue) {
  let socket,
    last,
    retry,
    timer,
    beat,
    backoff = 1200,
    active = true,
    polling = false,
    lastPoll = 0,
    tick = 0;
  const controller = new AbortController();
  async function get(key) {
    const res = await fetch(
      "/api/markets/" +
        symbol +
        "/" +
        key +
        (venue ? "?venue=" + encodeURIComponent(venue) : ""),
      {
        credentials: "omit",
        signal: AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(10500),
        ]),
      },
    );
    if (!res.ok) throw Error();
    return res.json();
  }
  async function candles() {
    try {
      const data = await chartHistory(symbol, period, controller.signal, Date.now(), venue);
      if (active) history(data);
    } catch {
      if (active) history(null);
    }
  }
  function update(q, mode) {
    if (
      !active ||
      !fresh(q) ||
      q.symbol !== symbol ||
      !venues.includes(q.source) ||
      isStock(symbol) !== (q.source === venues[2]) ||
      ![q.bid, q.ask, q.buySize, q.sellSize].every(n => Number.isSafeInteger(n) && n > 0) ||
      q.ask <= q.bid ||
      (venue && q.source !== venue)
    )
      return;
    if (mode !== "Stream" && last?.mode === "Stream" && fresh(last)) return;
    if (last?.source === q.source && last.at > q.at) return;
    const first = !last;
    last = { ...q, mode };
    if (first) render(last);
  }
  async function poll() {
    if (polling || Date.now() - lastPoll < 5500) return;
    lastPoll = Date.now();
    polling = true;
    try {
      update(await get("book"), "Snapshot");
    } catch {
    } finally {
      polling = false;
    }
  }
  function connect() {
    if (!active) return;
    try {
      socket = new WebSocket("wss://api.hyperliquid.xyz/ws");
      socket.onopen = () => {
        socket.send(
          JSON.stringify({
            method: "subscribe",
            subscription: { type: "l2Book", coin: instrument(symbol) },
          }),
        );
        beat = setInterval(() => {
          if (socket.readyState === 1)
            socket.send(JSON.stringify({ method: "ping" }));
        }, 25000);
      };
      socket.onmessage = (e) => {
        try {
          const msg = JSON.parse(e.data);
          if (msg.channel !== "l2Book") return;
          const q = fromBook(msg.data, symbol);
          if (!fresh(q)) return;
          backoff = 1200;
          tick = Date.now();
          update(q, "Stream");
        } catch {}
      };
      socket.onclose = () => {
        clearInterval(beat);
        again();
      };
    } catch {
      again();
    }
  }
  function again() {
    if (active) {
      retry = setTimeout(connect, backoff + Math.random() * 750);
      backoff = Math.min(30000, backoff * 2);
    }
  }
  if (venue !== "Kraken") connect();
  poll();
  candles();
  const refresh = setInterval(candles, 60000);
  timer = setInterval(() => {
    if (!fresh(last) || last.mode !== "Stream") poll();
    if (socket?.readyState === 1 && tick && Date.now() - tick > 16000) {
      tick = 0;
      socket.close();
    }
    render(fresh(last) ? last : null);
  }, 500);
  return () => {
    active = false;
    controller.abort();
    clearInterval(timer);
    clearInterval(refresh);
    clearTimeout(retry);
    clearInterval(beat);
    socket?.close();
  };
}
