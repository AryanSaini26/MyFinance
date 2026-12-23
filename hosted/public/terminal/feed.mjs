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
  function open() {
    onStatus("Connecting");
    const ws = (socket = new Socket("wss://stream.data.alpaca.markets/v2/iex"));
    const watchdog = setTimeout(() => ws.close(), 12000);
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
        if (m.T === "error") {
          stop();
          onStatus("Stream error " + Number(m.code));
          return;
        }
        if (m.T === "success" && m.msg === "connected")
          ws.send(JSON.stringify({ action: "auth", key, secret }));
        if (m.T === "success" && m.msg === "authenticated")
          ws.send(
            JSON.stringify({
              action: "subscribe",
              quotes: symbols,
              trades: symbols,
            }),
          );
        if (m.T === "subscription") {
          clearTimeout(watchdog);
          attempt = 0;
          onStatus("IEX");
        }
        if (m.T === "q" && symbols.includes(m.S)) {
          const q = iex(m);
          if (q) onQuote(q);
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
  stop.subscribe = (name) => {
    if (!closed && socket?.readyState === 1)
      socket.send(
        JSON.stringify({ action: "subscribe", quotes: [name], trades: [name] }),
      );
  };
  open();
  return stop;
}
