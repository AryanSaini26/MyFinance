// Read-only views. Replays never submit orders or modify the paper book.
export function risk(rows) {
  if (!rows.length || rows.some((x) => !Number.isFinite(x.p) || x.p <= 0))
    return null;
  let peak = 0,
    trough = 0,
    worst = 0,
    high = 0;
  const below = rows.map(({ p }, i) => {
    if (p >= rows[high].p) high = i;
    const dip = 100 * (p / rows[high].p - 1);
    if (dip < worst) {
      worst = dip;
      peak = high;
      trough = i;
    }
    return dip;
  });
  const recovered =
    worst === 0
      ? -1
      : rows.findIndex((x, i) => i > trough && x.p >= rows[peak].p);
  return {
    below,
    peak,
    trough,
    worst,
    recovered,
    change: 100 * (rows.at(-1).p / rows[0].p - 1),
  };
}

export function round(rows, random = Math.random) {
  if (rows.length < 61) return null;
  const start = Math.floor(random() * (rows.length - 60));
  const sample = rows.slice(start, start + 61);
  const after = risk(sample.slice(40));
  if (!after || !risk(sample.slice(0, 40))) return null;
  return { past: sample.slice(0, 40), sample, after };
}
const pct = (n) => (n > 0 ? "+" : "") + n.toFixed(2) + "%";
const node = (tag, text, cls) => {
  const x = document.createElement(tag);
  if (text !== undefined) x.textContent = text;
  if (cls) x.className = cls;
  return x;
};
function trace(values, width, height, count = values.length, area = false) {
  const lo = values.reduce((m, v) => Math.min(m, v), Infinity),
    hi = values.reduce((m, v) => Math.max(m, v), -Infinity);
  const line = values
    .map(
      (p, i) =>
        ((i * width) / Math.max(1, count - 1)).toFixed(2) +
        "," +
        (hi === lo
          ? area
            ? 0
            : height / 2
          : 3 + ((height - 6) * (hi - p)) / (hi - lo)
        ).toFixed(2),
    )
    .join(" ");
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 " + width + " " + height);
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("preserveAspectRatio", "none");
  svg.innerHTML =
    (area
      ? '<polygon fill="currentColor" opacity=".12" points="0,0 ' +
        line +
        " " +
        width +
        ',0"/>'
      : "") +
    '<polyline vector-effect="non-scaling-stroke" stroke="currentColor" stroke-width="1.7" fill="none" points="' +
    line +
    '"/>';
  return svg;
}
function panel(id, title) {
  const box = node("dialog", undefined, "lens");
  box.id = id;
  box.setAttribute("aria-labelledby", id + "-label");
  const head = node("div", undefined, "lens-head"),
    label = node("span", title);
  label.id = id + "-label";
  const close = node("button", "Close ×");
  close.onclick = () => box.close();
  head.append(label, close);
  const body = node("div");
  box.append(head, body);
  document.body.append(box);
  return { box, body };
}

export function showMap({ tickers, history, live, select, ready }) {
  const { box, body } = panel("breadth", "MyFinance   /   Market map");
  let lookback = 60;
  function paint() {
    const now = Date.now();
    const rows = tickers.map((name) => {
      const h = history[name] || [],
        seq = h.slice(-lookback).map((x) => x.bid);
      const age = now - h.at(-1)?.time;
      const valid =
        seq.length >= 2 &&
        (!live || (ready(name) && age >= -1000 && age <= 15000));
      return {
        name,
        seq,
        move: valid ? 100 * (seq.at(-1) / seq[0] - 1) : null,
      };
    });
    const valid = rows.filter((x) => x.move !== null),
      green = valid.filter((x) => x.move > 0).length;
    const title = node(
      "h2",
      valid.length
        ? green + " of " + valid.length + " symbols are up."
        : "Waiting for prices.",
    );
    const scale = node("div", undefined, "lens-range");
    for (const n of [20, 60, 300]) {
      const b = node("button", n + " quotes");
      b.setAttribute("aria-pressed", String(n === lookback));
      b.onclick = () => {
        lookback = n;
        paint();
        body.querySelector('[aria-pressed="true"]').focus();
      };
      scale.append(b);
    }
    const map = node("div", undefined, "ticker-map");
    for (const { name, move, seq } of rows) {
      const b = node(
        "button",
        undefined,
        move === null || move === 0 ? "flat" : move > 0 ? "up" : "down",
      );
      b.append(
        node("b", name),
        node("span", move === null ? "Unavailable" : pct(move)),
      );
      if (move !== null) {
        b.style.setProperty(
          "--weight",
          Math.min(34, 10 + Math.abs(move) * 16) + "%",
        );
        b.append(trace(seq, 150, 48));
      }
      b.onclick = () => {
        box.close();
        select(name);
        document.getElementById("chart").focus();
      };
      map.append(b);
    }
    const red = valid.filter((x) => x.move < 0).length;
    body.replaceChildren(
      title,
      node(
        "p",
        red +
          " down · " +
          (valid.length - green - red) +
          " flat · " +
          (rows.length - valid.length) +
          " unavailable",
      ),
      scale,
      map,
      node(
        "small",
        (live ? "IEX" : "Synthetic") +
          " snapshot at " +
          new Date(now).toISOString().slice(11, 19) +
          " UTC · Bid changes over up to " +
          lookback +
          " quotes per symbol. Choose a symbol to open its chart and ticket.",
      ),
    );
  }
  paint();
  box.onclose = () => box.remove();
  box.showModal();
}

function sampleTape() {
  let p = 100;
  return Array.from({ length: 360 }, (_, i) => {
    p *= 1 + (Math.random() - 0.5) * 0.044;
    return { p, d: "Step " + (i + 1) };
  });
}
export function practice(rows, label = "Synthetic path") {
  const { box, body } = panel("practice", "MyFinance   /   Blind replay");
  let count = 0,
    edge = 0,
    trial;
  function deal() {
    trial = round(rows || sampleTape());
    if (!trial) {
      body.replaceChildren(
        node("p", "Choose a longer period with at least 61 valid prices."),
      );
      return;
    }
    draw();
  }
  function draw(choice) {
    const { past, sample, after } = trial;
    const seen = choice ? sample : past;
    const plot = node("div", undefined, "blind-chart");
    plot.append(
      trace(
        seen.map((x) => x.p),
        660,
        185,
        61,
      ),
      node("span", choice ? "Entry" : "Future hidden"),
    );
    const title = node(
      "h2",
      choice
        ? choice === "buy"
          ? "You invested."
          : "You held cash."
        : "Invest or hold cash?",
    );
    const context = node(
      "p",
      choice
        ? label + " · " + sample[40].d + " – " + sample[60].d
        : "40 observations · " +
            pct(risk(past).change) +
            " so far · " +
            (rows ? "Selected history" : "Synthetic prices"),
    );
    const actions = node("div", undefined, "lens-range");
    const recap = node("div", undefined, "practice-recap");
    if (choice) {
      const unit = sample[40].p;
      for (const [name, value] of [
        ["Entry index", "100.00"],
        ["Exit index", ((100 * sample[60].p) / unit).toFixed(2)],
        ["Your return", pct(choice === "buy" ? after.change : 0)],
      ]) {
        const item = node("div");
        item.append(node("small", name), node("b", value));
        recap.append(item);
      }
    }
    const info = node(
      "p",
      "Invest at the next price and hold for 20 intervals, or keep cash at 0%. No fees, interest or orders.",
    );
    if (choice) {
      count++;
      const difference = choice === "buy" ? after.change : -after.change;
      if (difference > 0) edge++;
      info.textContent =
        "Investment " +
        pct(after.change) +
        " · Cash 0.00% · Worst drawdown " +
        pct(after.worst) +
        ". " +
        (difference > 0
          ? "Your choice finished ahead."
          : difference < 0
            ? "The other choice finished ahead."
            : "Both finished level.");
      const next = node("button", "Next round →", "lens-primary");
      next.onclick = deal;
      actions.append(
        next,
        node("small", edge + " of " + count + " ahead this session"),
      );
    } else {
      for (const key of ["buy", "wait"]) {
        const b = node(
          "button",
          key === "buy" ? "Invest" : "Hold cash",
          key === "buy" ? "lens-primary" : "",
        );
        b.onclick = () => draw(key);
        actions.append(b);
      }
    }
    body.replaceChildren(
      title,
      context,
      plot,
      recap,
      info,
      actions,
      node(
        "small",
        rows
          ? "Random windows may overlap. Uses the selected series and its adjustment basis."
          : "Generated for practice. The path is independent of market prices and your paper account.",
      ),
    );
    if (box.open) actions.querySelector("button").focus();
  }
  deal();
  box.onclose = () => box.remove();
  box.showModal();
}

export function riskView(container, rows, basis) {
  const stats = risk(rows);
  container.replaceChildren();
  if (!stats) return;
  const { worst, peak, trough, recovered, below } = stats;
  const detail = node("div");
  detail.append(
    node("small", "Maximum drawdown"),
    node("strong", pct(worst)),
    node(
      "span",
      worst
        ? rows[peak].d +
            " → " +
            rows[trough].d +
            (recovered < 0
              ? " · Unrecovered in period"
              : " · Recovered " + rows[recovered].d)
        : "No decline from a prior high",
    ),
  );
  detail.append(trace(below, 450, 54, below.length, true));
  const replay = node("button", "Try blind replay →");
  replay.onclick = () => practice(rows, basis);
  const action = node("div");
  action.append(
    replay,
    node("small", "Decide before the next 20 intervals are revealed."),
  );
  if (rows.length < 61)
    action.replaceChildren(
      node(
        "small",
        rows.length < 42
          ? "Select All to see the full history. Strategy comparison needs 42 closes and blind replay needs 61."
          : "Blind replay needs 61 closes.",
      ),
    );
  if (rows.length >= 42) {
    const launch = node("button", "Compare strategies →");
    launch.onclick = () => launchStudy(launch, rows, basis);
    action.append(launch);
  }
  container.append(detail, action);
}

// Keep the order ticket usable when the optional analysis chunk cannot load.
let sheet;
function loadStyle() {
  if (sheet) return sheet;
  sheet = new Promise((resolve, reject) => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = new URL("./story.css", import.meta.url).href;
    link.onload = resolve;
    link.onerror = () => {
      link.remove();
      sheet = null;
      reject(Error("Report styles unavailable."));
    };
    document.head.append(link);
  });
  return sheet;
}
export async function launchStudy(button, rows, label) {
  if (button.disabled) return;
  const title = button.dataset.studyTitle ?? button.textContent,
    owner = button.closest("dialog");
  button.dataset.studyTitle = title;
  button.disabled = true;
  button.textContent = "Loading…";
  let timeout;
  try {
    const [mod] = await Promise.race([
      Promise.all([import("./story.mjs"), loadStyle()]),
      new Promise((_, reject) => {
        timeout = setTimeout(() => reject(Error("Study timed out")), 10000);
      }),
    ]);
    button.textContent = title;
    if (
      !button.isConnected ||
      (owner && !owner.open) ||
      (!owner && document.querySelector("dialog[open]"))
    )
      return;
    button.removeAttribute("title");
    button.disabled = false;
    button.focus({ preventScroll: true });
    mod.openStory(rows, label);
  } catch {
    button.textContent = "Retry study";
    button.title =
      "The study could not load. Check connectivity and price history.";
    return;
  } finally {
    clearTimeout(timeout);
    button.disabled = false;
  }
  button.textContent = title;
}
