// Kraken v2 checksum uses the original wire precision, including trailing zeroes.
const table = Uint32Array.from({ length: 256 }, (_, v) => {
  for (let n = 0; n < 8; n++) v = (v >>> 1) ^ (v & 1 ? 0xedb88320 : 0);
  return v >>> 0;
});
function checksum(text) {
  let crc = -1;
  for (let i = 0; i < text.length; i++)
    crc = (crc >>> 8) ^ table[(crc ^ text.charCodeAt(i)) & 255];
  return ~crc >>> 0;
}
function integer(raw, scale) {
  if (typeof raw !== "string" || !/^\d{1,12}(\.\d{1,12})?$/.test(raw))
    throw Error("Invalid depth");
  const [whole, f = ""] = raw.split(".");
  const n = Number(whole + f.slice(0, scale).padEnd(scale, "0"));
  if (!Number.isSafeInteger(n) || /[1-9]/.test(f.slice(scale)))
    throw Error("Unsupported precision");
  return n;
}
const digits = (s) => s.replace(".", "").replace(/^0+/, "");
function changes(rows, prior, dir) {
  const levels = new Map(prior?.map((v) => [v[0], v]));
  for (const { price, qty } of rows || []) {
    const p = integer(price, 6),
      q = integer(qty, 8);
    if (!p) throw Error("Missing price");
    if (!q) levels.delete(p);
    else levels.set(p, [p, q, digits(price) + digits(qty)]);
  }
  return [...levels.values()].sort((a, b) => dir * (a[0] - b[0])).slice(0, 10);
}
export function decode(raw, s, prev, now = Date.now()) {
  const msg = JSON.parse(
    raw.replace(
      /("(?:price|qty)"\s*:\s*)(\d+(?:\.\d+)?)(?=\s*[,}])/g,
      '$1"$2"',
    ),
  );
  if (
    msg.success === false ||
    (msg.channel === "status" && msg.data?.[0]?.system !== "online")
  )
    throw Error("Unavailable");
  if (msg.channel !== "book") return;
  const x = msg.data?.[0];
  if (msg.data?.length !== 1 || x.symbol !== s)
    throw Error("Unexpected market");
  if (msg.type === "snapshot") prev = null;
  else if (msg.type !== "update" || !prev || prev.q.s !== s)
    throw Error("Missing snapshot");
  const asks = changes(x.asks, prev?.asks, 1),
    bids = changes(x.bids, prev?.bids, -1);
  if (!asks.length || !bids.length || asks[0][0] <= bids[0][0])
    throw Error("Invalid spread");
  if (checksum([...asks, ...bids].map((r) => r[2]).join("")) !== x.checksum)
    throw Error("Checksum mismatch");
  const stamp = x.timestamp ? Date.parse(x.timestamp) : prev ? NaN : now;
  if (
    !Number.isSafeInteger(stamp) ||
    stamp > now + 2000 ||
    now - stamp > 5000 ||
    (prev && stamp < prev.q.time)
  )
    throw Error("Stale depth");
  return {
    asks,
    bids,
    q: { s, bid: bids[0][0], ask: asks[0][0], time: Math.min(stamp, now) },
    received: now,
  };
}
// Limit UI updates without dropping intermediate exchange deltas. Never carry depth across sockets.
export function stream(s, signal, display, Socket = globalThis.WebSocket) {
  if (signal.aborted || !["BTC/USD", "SOL/USD", "ETH/USD"].includes(s)) return;
  let ws,
    timer,
    watch,
    paint,
    tries = 0,
    book,
    lastFrame,
    started;
  function clear() {
    clearTimeout(timer);
    clearTimeout(paint);
    clearInterval(watch);
    paint = null;
    book = null;
    const old = ws;
    ws = null;
    old?.close();
  }
  function retry(reason) {
    clear();
    if (signal.aborted) return;
    const seconds = Math.min(60, 5 * 2 ** Math.min(4, tries++));
    display(reason + " · retry in " + seconds + "s", null);
    timer = setTimeout(connect, 1000 * seconds);
  }
  function connect() {
    if (signal.aborted) return;
    display("Connecting to Kraken…", null);
    try {
      const socket = (ws = new Socket("wss://ws.kraken.com/v2"));
      lastFrame = started = Date.now();
      watch = setInterval(() => {
        const now = Date.now();
        if (
          now - lastFrame > 12000 ||
          (!book && now - started > 12000) ||
          (book && now - book.q.time > 5000)
        )
          retry("Depth paused");
      }, 500);
      socket.onopen = () => {
        if (ws === socket)
          socket.send(
            JSON.stringify({
              method: "subscribe",
              params: {
                channel: "book",
                symbol: [s],
                depth: 10,
                snapshot: true,
              },
            }),
          );
      };
      socket.onclose = socket.onerror = () => {
        if (ws === socket) retry("Kraken offline");
      };
      socket.onmessage = ({ data }) => {
        if (ws !== socket) return;
        lastFrame = Date.now();
        try {
          const next = decode(data, s, book, lastFrame);
          if (!next) return;
          book = next;
          tries = 0;
          if (!paint)
            paint = setTimeout(() => {
              paint = null;
              if (ws !== socket || !book) return;
              if (Date.now() - book.q.time > 5000) return retry("Depth paused");
              display(
                "Kraken · Verified · " +
                  new Date(book.received).toISOString().slice(11, 19) +
                  " UTC",
                book,
              );
            }, 160);
        } catch {
          retry("Resyncing depth");
        }
      };
    } catch {
      retry("Kraken unavailable");
    }
  }
  signal.addEventListener("abort", clear, { once: true });
  connect();
}
