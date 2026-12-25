// All comparisons use aligned closes. Intrabar extremes are not executable prices.
export function measureRange(values, times, a, b, benchmark, step) {
  const lo = Math.min(a, b),
    hi = Math.max(a, b);
  if (![lo, hi].every(Number.isInteger) || lo < 0 || hi >= values.length)
    return null;
  const valid = (v) => Number.isFinite(v) && v > 0;
  let high = 0,
    low = Infinity,
    drawdown = 0,
    aligned = !!benchmark;
  for (let i = lo; i <= hi; i++) {
    const v = values[i];
    if (!valid(v) || !Number.isFinite(times[i])) return null;
    const delta = times[i] - times[i - 1];
    if (i > lo && (delta < 0 || (step && delta !== step))) return null;
    if (!valid(benchmark?.[i])) aligned = false;
    high = Math.max(high, v);
    low = Math.min(low, v);
    drawdown = Math.min(drawdown, v / high - 1);
  }
  const ratio = values[hi] / values[lo],
    duration = times[hi] - times[lo];
  const years = duration / 31536000000;
  return {
    lo,
    hi,
    high,
    low,
    drawdown,
    duration,
    change: values[hi] - values[lo],
    rate: ratio - 1,
    excess: aligned ? ratio - benchmark[hi] / benchmark[lo] : null,
    annual: years >= 1 ? ratio ** (1 / years) - 1 : null,
  };
}

const controllers = new WeakMap();
export function detachRange(el) {
  controllers.get(el)?.dispose();
  controllers.delete(el);
}
export function attachRange(el, options) {
  let controller = controllers.get(el);
  if (!controller) {
    controller = setup(el);
    controllers.set(el, controller);
  }
  controller.update(options);
}

function setup(el) {
  const doc = el.ownerDocument;
  const signal = new AbortController();
  const on = (type, fn) =>
    el.addEventListener(type, fn, { capture: true, signal: signal.signal });
  el.style.touchAction = "pan-y";
  if (!el.hasAttribute("tabindex")) el.tabIndex = 0;
  const bar = doc.createElement("div");
  bar.className = "range-measure";
  bar.style.cssText =
    "display:flex;gap:6px;align-items:center;flex-wrap:wrap;padding:6px 0;min-width:0;font:12px/1.45 system-ui;font-variant-numeric:tabular-nums";
  const button = (label) => {
    const b = doc.createElement("button");
    b.type = "button";
    b.textContent = label;
    bar.append(b);
    return b;
  };
  const start = button("Measure"),
    clear = button("Clear");
  const out = doc.createElement("span");
  out.style.cssText =
    "flex:1 1 170px;white-space:normal;overflow-wrap:anywhere";
  out.setAttribute("role", "status");
  bar.append(out);
  let opt,
    svg,
    layer,
    pins,
    pointer,
    armed = false,
    swallow = false;
  const pos = (i) =>
    opt.x
      ? opt.x(i)
      : (svg.viewBox.baseVal.width * i) / Math.max(1, opt.values.length - 1);
  const index = (e) => {
    const x = new DOMPoint(e.clientX, e.clientY).matrixTransform(
      svg.getScreenCTM().inverse(),
    ).x;
    let nearest = 0;
    for (let i = 1; i < opt.times.length; i++)
      if (Math.abs(pos(i) - x) < Math.abs(pos(nearest) - x)) nearest = i;
    return nearest;
  };
  const num = (v) =>
    v.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: Math.abs(v) < 1 ? 5 : 2,
    });
  const signed = (v) => (v > 0 ? "+" : "") + num(v);
  function draw(pair, preview = false) {
    layer?.remove();
    start.setAttribute("aria-pressed", String(armed));
    clear.hidden = !(pair || armed);
    clear.style.display = clear.hidden ? "none" : "";
    out.setAttribute("aria-live", preview ? "off" : "polite");
    out.textContent = armed
      ? pair
        ? "Choose the end"
        : "Choose the start"
      : "Drag or use Shift + ← / →";
    if (!pair) return;
    const [a, b] = pair.map((t) => opt.times.indexOf(t));
    const result = measureRange(
      opt.values,
      opt.times,
      a,
      b,
      opt.benchmark,
      opt.step,
    );
    if (!result) {
      out.textContent = "Range unavailable · Missing or invalid close";
      return;
    }
    const {
      lo,
      hi,
      change,
      rate,
      duration,
      high,
      low,
      drawdown,
      annual,
      excess,
    } = result;
    const x = pos(lo),
      end = pos(hi),
      height = svg.viewBox.baseVal.height;
    layer = doc.createElementNS("http://www.w3.org/2000/svg", "g");
    layer.setAttribute("pointer-events", "none");
    layer.setAttribute("aria-hidden", "true");
    layer.setAttribute("data-range", "");
    layer.setAttribute("fill", "#55b7ff");
    layer.innerHTML =
      `<rect x="${x}" width="${end - x}" height="${height}" opacity=".16"/>` +
      [lo, hi]
        .map(
          (i) =>
            `<path d="M${pos(i)} 0V${height}" stroke="#55b7ff" vector-effect="non-scaling-stroke"/><circle cx="${pos(i)}" cy="${opt.y(i)}" r="4" stroke="white"/>`,
        )
        .join("");
    svg.append(layer);
    const elapsed =
      duration >= 86400000
        ? num(duration / 86400000) + "d"
        : duration >= 60000
          ? Math.round(duration / 60000) + " min"
          : num(duration / 1000) + "s";
    const stamp = (i) =>
      new Date(opt.times[i])
        .toISOString()
        .slice(0, opt.daily ? 10 : 19)
        .replace("T", " ");
    out.textContent = [
      armed ? "Choose the end" : opt.label || "Closes",
      stamp(lo) + " → " + stamp(hi) + " UTC",
      signed(change) + " (" + signed(rate * 100) + "%)",
      elapsed +
        " · " +
        (hi - lo) +
        (hi - lo === 1 ? " interval" : " intervals"),
      "Low " + num(low) + " / high " + num(high),
      "Drawdown " + num(drawdown * 100) + "%",
      excess !== null ? "vs benchmark " + signed(excess * 100) + " pp" : "",
      annual !== null ? "CAGR (365d) " + signed(annual * 100) + "%" : "",
    ]
      .filter(Boolean)
      .join(" · ");
  }
  function reset() {
    armed = false;
    pins = pointer = null;
    draw(null);
  }
  function choose(i) {
    const t = opt.times[i];
    if (pins) {
      pins = [pins[0], t];
      armed = false;
    } else pins = [t, t];
    draw(pins);
  }
  start.onclick = () => {
    reset();
    armed = true;
    draw();
    el.focus({ preventScroll: true });
  };
  clear.onclick = () => {
    reset();
    el.focus({ preventScroll: true });
  };
  on("pointerdown", (e) => {
    if (e.button !== 0 || !e.isPrimary || pointer) return;
    swallow = false;
    pointer = { id: e.pointerId, x: e.clientX, t: opt.times[index(e)] };
    el.setPointerCapture(e.pointerId);
  });
  on("pointermove", (e) => {
    if (pointer?.id !== e.pointerId) return;
    if (Math.abs(e.clientX - pointer.x) >= 6) pointer.drag = true;
    if (pointer.drag) {
      pointer.end = opt.times[index(e)];
      draw([pointer.t, pointer.end], true);
    }
  });
  on("pointerup", (e) => {
    if (pointer?.id !== e.pointerId) return;
    const p = pointer;
    pointer = null;
    if (p.drag || Math.abs(e.clientX - p.x) >= 6) {
      swallow = true;
      armed = false;
      pins = [p.t, opt.times[index(e)]];
      draw(pins);
    }
  });
  for (const type of ["lostpointercapture", "pointercancel"])
    on(type, (e) => {
      if (pointer?.id === e.pointerId) {
        pointer = null;
        swallow = true;
        draw(pins);
      }
    });
  on("click", (e) => {
    if (!swallow && !armed && !pins) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (swallow) {
      swallow = false;
      return;
    }
    if (armed) choose(index(e));
    else reset();
  });
  on("keydown", (e) => {
    const delta = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
    if (e.key === "Escape" && (pins || armed || pointer)) reset();
    else if (e.shiftKey && delta) {
      const anchor =
        pins?.[0] ?? opt.times[opt.cursor?.() ?? opt.times.length - 1];
      const i = opt.times.indexOf(pins?.[1] ?? anchor);
      pins = [
        anchor,
        opt.times[Math.max(0, Math.min(opt.times.length - 1, i + delta))],
      ];
      armed = false;
      draw(pins);
    } else if (armed && e.key === "Enter")
      choose(opt.cursor?.() ?? opt.times.length - 1);
    else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  });
  return {
    update(next) {
      if (opt?.key !== next.key || pins?.some((t) => !next.times.includes(t))) {
        pins = pointer = null;
        armed = swallow = false;
      }
      opt = next;
      svg = el.matches("svg") ? el : el.querySelector("svg");
      if (!bar.isConnected) (opt.after || el).after(bar);
      draw(pointer?.drag ? [pointer.t, pointer.end] : pins, !!pointer?.drag);
    },
    dispose() {
      signal.abort();
      bar.remove();
      layer?.remove();
    },
  };
}
