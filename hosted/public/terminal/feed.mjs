// A single read-only socket per tab. Credentials are held only by this closure.
import { iex } from "./engine.mjs";
export function stream(
  key,
  secret,
  symbols,
  onQuote,
  onStatus,
  Socket = WebSocket,
) {
  if (!/^PK[A-Za-z0-9]{8,64}$/.test(key) || secret.length < 16)
    throw Error("Use an Alpaca paper key");
  let socket,
    timeout,
    closed = false,
    attempt = 0;
  let sync = () => {};
  const latest = new Map();
  function open() {
    onStatus("Connecting");
    const ws = (socket = new Socket("wss://stream.data.alpaca.markets/v2/iex"));
    const watchdog = setTimeout(() => ws.close(), 12000);
    let authenticated = false;
    const sent = new Set();
    sync = () => {
      if (
        closed ||
        !authenticated ||
        socket !== ws ||
        (ws.readyState != null && ws.readyState !== 1)
      )
        return;
      const drop = [...sent].filter((s) => !symbols.includes(s)),
        add = symbols.filter((s) => !sent.has(s));
      for (const [action, list] of [
        ["unsubscribe", drop],
        ["subscribe", add],
      ])
        if (list.length) {
          for (const s of list)
            if (action === "subscribe") sent.add(s);
            else sent.delete(s);
          ws.send(JSON.stringify({ action, quotes: list, trades: list }));
        }
    };
    ws.onmessage = ({ data }) => {
      if (closed || socket !== ws) return;
      let batch;
      try {
        batch = JSON.parse(data);
      } catch {
        return;
      }
      if (!Array.isArray(batch)) return;
      for (const m of batch) {
        if (!m) continue;
        if (m.T === "error") {
          if ([407, 500].includes(m.code)) {
            ws.close();
            return;
          }
          stop();
          onStatus("Stream error " + Number(m.code));
          return;
        }
        if (m.T === "success" && m.msg === "connected")
          ws.send(JSON.stringify({ action: "auth", key, secret }));
        if (m.T === "success" && m.msg === "authenticated") {
          authenticated = true;
          sync();
        }
        if (!authenticated) continue;
        if (m.T === "subscription") {
          clearTimeout(watchdog);
          attempt = 0;
          onStatus("IEX");
        }
        if (m.T === "q" && symbols.includes(m.S)) {
          const q = iex(m);
          if (!q) {
            onQuote({ symbol: m.S, invalid: true });
            continue;
          }
          if (latest.has(m.S) && BigInt(latest.get(m.S)) >= BigInt(q.key))
            continue;
          latest.set(m.S, q.key);
          onQuote(q);
        }
        if (
          m.T === "t" &&
          symbols.includes(m.S) &&
          Number.isSafeInteger(m.s) &&
          m.s > 0 &&
          Number.isFinite(m.p) &&
          m.p > 0 &&
          Math.abs(Date.now() - Date.parse(m.t)) < 15000
        )
          onQuote({
            trade: true,
            symbol: m.S,
            volume: m.s,
            price: m.p,
            id: m.i,
          });
      }
    };
    ws.onclose = () => {
      clearTimeout(watchdog);
      if (closed || socket !== ws) return;
      onStatus("Reconnecting");
      timeout = setTimeout(
        open,
        Math.min(30000, 1000 * 2 ** Math.min(5, attempt++)),
      );
    };
  }
  function stop() {
    closed = true;
    clearTimeout(timeout);
    socket?.close();
    key = secret = "";
  }
  stop.subscribe = stop.sync = () => sync();
  open();
  return stop;
}
