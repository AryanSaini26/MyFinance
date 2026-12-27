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
  // The standalone terminal has no workspace stylesheet. Keep its inline
  // readout usable without placing an unstyled overlay on the story chart.
  const workspace = el.closest(".mf");
  if (!workspace)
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
  const canHud = workspace && !el.matches("svg");
  const hud = canHud ? doc.createElement("div") : null;
  if (hud) {
    hud.className = "range-hud";
    hud.style.cssText =
      "width:max-content;flex-wrap:wrap;justify-content:center;row-gap:0";
    hud.setAttribute("aria-hidden", "true");
    hud.hidden = true;
  }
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
      maximumFractionDigits: Math.abs(v) < 1 && v !== 0 ? 4 : 2,
    });
  const pct = (v) =>
    (v > 0 ? "+" : "") +
    v.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }) +
    "%";
  const signed = (v) => (v > 0 ? "+" : v < 0 ? "−" : "") + "$" + num(Math.abs(v));
  const formatElapsed = (ms) => {
    if (ms >= 86400000) {
      const days = ms / 86400000;
      return (Number.isInteger(days) ? String(days) : days.toFixed(1)) + "d";
    }
    if (ms >= 3600000 && ms % 3600000 === 0) return ms / 3600000 + "h";
    if (ms >= 60000) return Math.round(ms / 60000) + " min";
    return Math.round(ms / 1000) + "s";
  };
  function hideHud() {
    if (hud) hud.hidden = true;
  }
  function draw(pair, preview = false) {
    layer?.remove();
    start.setAttribute("aria-pressed", String(armed));
    clear.hidden = !(pair || armed);
    clear.style.display = clear.hidden ? "none" : "";
    out.setAttribute("aria-live", preview ? "off" : "polite");
    if (!pair) {
      hideHud();
      if (armed) out.textContent = "Choose the start";
      else
        out.innerHTML =
          'Drag chart to measure<span class="range-hint-kb"> · Shift + ← / →</span>';
      return;
    }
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
      hideHud();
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
      vbW = svg.viewBox.baseVal.width || 1,
      height = svg.viewBox.baseVal.height;
    const stroke = "var(--chart-band-stroke, #60a5fa)";
    layer = doc.createElementNS("http://www.w3.org/2000/svg", "g");
    layer.setAttribute("pointer-events", "none");
    layer.setAttribute("aria-hidden", "true");
    layer.setAttribute("data-range", "");
    layer.setAttribute("fill", stroke);
    layer.innerHTML =
      `<rect x="${x}" width="${Math.max(0, end - x)}" height="${height}" opacity=".16"/>` +
      [lo, hi]
        .map(
          (i) =>
            `<path d="M${pos(i)} 0V${height}" stroke="${stroke}" stroke-dasharray="3 3" vector-effect="non-scaling-stroke"/><circle cx="${pos(i)}" cy="${opt.y(i)}" r="4" stroke="var(--mf-surface, #fff)" stroke-width="1.6"/>`,
        )
        .join("");
    svg.append(layer);
    const elapsed = formatElapsed(duration);
    const stamp = (i) =>
      new Date(opt.times[i])
        .toISOString()
        .slice(0, opt.daily ? 10 : 19)
        .replace("T", " ");
    const deltaText = signed(change) + " (" + pct(rate * 100) + ")";
    const ddText = pct(drawdown * 100);
    if (hud) {
      if (!hud.isConnected) el.append(hud);
      const midPct = Math.max(18, Math.min(82, (((x + end) / 2) / vbW) * 100));
      const toneClass = change >= 0 ? "hud-gain" : "hud-loss";
      // Use the same fraction of the plot and pill widths. This positions
      // the pill within the available space even after resizing.
      hud.style.left = midPct + "%";
      hud.style.transform = "translateX(-" + midPct + "%)";
      // Strategy chart spans are positioned absolutely as axis labels.
      hud.innerHTML =
        `<bdi class="${toneClass}">${deltaText}</bdi>` +
        `<bdi>${elapsed} <bdi class="hud-sep">·</bdi> DD ${ddText}</bdi>`;
      hud.hidden = false;
    }
    out.textContent = [
      armed ? "Choose the end" : opt.label || "Closes",
      stamp(lo) + " → " + stamp(hi) + " UTC",
      deltaText,
      elapsed +
        " · " +
        (hi - lo) +
        (hi - lo === 1 ? " interval" : " intervals"),
      "Low $" + num(low) + " / high $" + num(high),
      "Drawdown " + ddText,
      excess !== null ? "vs benchmark " + (excess > 0 ? "+" : "") + (excess * 100).toFixed(2) + " pp" : "",
      annual !== null ? "CAGR (365d) " + pct(annual * 100) : "",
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
    if (armed) {
      reset();
      return;
    }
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
    if (pointer?.id === e.pointerId) {
      if (Math.abs(e.clientX - pointer.x) >= 6) pointer.drag = true;
      if (pointer.drag) {
        pointer.end = opt.times[index(e)];
        draw([pointer.t, pointer.end], true);
      }
      return;
    }
    if (armed && pins && !pointer && e.pointerType === "mouse") {
      draw([pins[0], opt.times[index(e)]], true);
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
      if (hud && !hud.isConnected) el.append(hud);
      draw(pointer?.drag ? [pointer.t, pointer.end] : pins, !!pointer?.drag);
    },
    dispose() {
      signal.abort();
      bar.remove();
      hud?.remove();
      layer?.remove();
    },
  };
}
