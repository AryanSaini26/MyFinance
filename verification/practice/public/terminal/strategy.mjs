// A close-only study uses fractional exposure. The whole-share lab uses real opens.
export const rules = [
  {
    name: "Trend",
    text: "Invest when the 7-close average is above the 21-close average.",
  },
  {
    name: "Momentum",
    text: "Invest when the latest close exceeds the close 20 observations earlier.",
  },
  {
    name: "Reversal",
    text: "Invest when the latest close is below the 21-close average.",
  },
  { name: "Buy & hold", text: "Enter once after warm-up and stay invested." },
];
export function sampleSeries() {
  let seed = 1147,
    p = 100;
  const next = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296 - 0.5;
  return Array.from({ length: 360 }, (_, i) => {
    const open = Math.round(p * (1 + next() * 0.012) * 100) / 100;
    p =
      Math.round(
        open * (1 + 0.001 + 0.006 * Math.sin(i / 17) + next() * 0.035) * 100,
      ) / 100;
    return {
      d: new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10),
      p,
    };
  });
}
export function validateSeries(rows) {
  if (!Array.isArray(rows) || rows.length < 42 || rows.length > 10000)
    throw Error("Select between 42 and 10,000 closes to run this study.");
  let last = "";
  return rows.map(({ d, p }) => {
    if (
      typeof d !== "string" ||
      !/^\d{4}-\d\d-\d\d$/.test(d) ||
      !Number.isFinite(Date.parse(d)) ||
      new Date(d).toISOString().slice(0, 10) !== d ||
      d <= last ||
      !Number.isFinite(p) ||
      p <= 0 ||
      p > 1e10
    )
      throw Error(
        "Check the dates and prices. This study needs unique ascending dates and positive closes.",
      );
    last = d;
    return { d, p };
  });
}

export function study(rows, rule = 0, cost = 5, window = "full") {
  return prepareStudy(rows)(rule, cost, window);
}
export function prepareStudy(rows) {
  const data = validateSeries(rows);
  return function run(rule, cost, window) {
    if (
      !Number.isInteger(rule) ||
      !rules[rule] ||
      !Number.isInteger(cost) ||
      cost < 0 ||
      cost > 500 ||
      !["full", "early", "late"].includes(window)
    )
      throw Error("Invalid study settings.");
    const cut = Math.floor(data.length * 0.7);
    const first = window === "late" ? cut : 21;
    const end = window === "early" ? cut : data.length;
    const values = [100],
      dips = [0],
      events = [],
      dates = [data[first - 1].d];
    let equity = 100,
      invested = false,
      peak = 0,
      trough = 0,
      high = 0,
      low = 0,
      exposed = 0;
    for (let i = first; i < end; i++) {
      // Decisions only see [i-21,i). The old allocation earns today's price change.
      let slow = 0,
        fast = 0;
      for (let j = i - 21; j < i; j++) {
        slow += data[j].p;
        if (j >= i - 7) fast += data[j].p;
      }
      const prior = data[i - 1].p;
      const tolerance = slow * 1e-12;
      const target = [
        fast * 3 - slow > tolerance,
        prior > data[i - 21].p,
        slow - prior * 21 > tolerance,
        true,
      ][rule];
      if (invested) {
        equity *= data[i].p / prior;
        exposed++;
      }
      if (target !== invested) {
        const drag = (equity * cost) / 10000;
        equity -= drag;
        events.push({
          signal: data[i - 1].d,
          fill: data[i].d,
          side: target ? "Enter" : "Exit",
          index: values.length,
          level: equity,
          drag,
        });
        invested = target;
      }
      if (!Number.isFinite(equity) || equity > 1e12 || equity < 1e-8)
        throw Error(
          "This range exceeds the model limits. Try a shorter series and check adjustments.",
        );
      const k = values.length;
      values.push(equity);
      dates.push(data[i].d);
      if (equity >= values[peak]) peak = k;
      const dip = 100 * (equity / values[peak] - 1);
      dips.push(dip);
      if (dip < dips[trough]) {
        trough = k;
        low = peak;
      }
      if (equity > values[high]) high = k;
    }
    const recovery = trough
      ? values.findIndex((v, i) => i > trough && v >= values[low])
      : -1;
    return {
      values,
      dips,
      dates,
      events,
      exposed,
      peak: low,
      trough,
      recovery,
      high,
      change: equity - 100,
      invested,
    };
  };
}
