export { watchlist } from "./watchlist.mjs";
import { attachRange, detachRange } from "../terminal/range-measure.mjs";
import { visualize } from "./studio.mjs?v=40";
export { detachRange };
let chartMode = "candles";
const $ = (id) => document.getElementById(id);
const put = (id, s) => {
  if ($(id) && $(id).textContent !== s) $(id).textContent = s;
};
const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});
const price = (n) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: n < 100e6 ? 5 : 2,
  }).format(n / 1e6);
export function graph(series) {
  const a = series.points.map((x) => x[1]);
  const date = (t) =>
    new Date(t).toLocaleString(
      [],
      series.points.length === 96
        ? { hour: "numeric", minute: "2-digit" }
        : { month: "short", day: "numeric" },
    );
  $("lineMode").disabled = false;
  const geometry = visualize(series, chartMode);
  $("candles").onclick = () => {
    chartMode = "candles";
    graph(series);
  };
  $("lineMode").onclick = () => {
    chartMode = "line";
    graph(series);
  };
  const view = $("plot");
  const cursor = document.createElement("div");
  cursor.className = "cursor";
  cursor.hidden = true;
  view.append(cursor);
  view.setAttribute("tabindex", "0");
  view.setAttribute("role", "slider");
  view.setAttribute("aria-label", "Explore historical closes");
  view.setAttribute("aria-valuemin", "1");
  view.setAttribute("aria-valuemax", a.length);
  let index = a.length - 1;
  function inspect(i, visible = true) {
    index = Math.min(a.length - 1, Math.max(0, i));
    const [t, v] = series.points[index];
    const description =
      new Date(t).toLocaleString([], {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      }) +
      " · " +
      price(v * 1e6) +
      (series.points[index].length === 6
        ? " · O " +
          usd.format(series.points[index][2]) +
          " H " +
          usd.format(series.points[index][3]) +
          " L " +
          usd.format(series.points[index][4])
        : "");
    view.setAttribute("aria-valuenow", index + 1);
    view.setAttribute("aria-valuetext", description);
    cursor.hidden = !visible;
    cursor.style.left = (100 * (index + 0.5)) / a.length + "%";
    cursor.style.setProperty("--point", 100 * geometry.y(index) / 236 + "%");
    put(
      "atPrice",
      visible
        ? description
        : "Completed intervals · " +
            (series.points[0].length === 6 ? "Volume below · " : "") +
            "Drag to inspect",
    );
  }
  inspect(index, document.activeElement === view);
  view.onpointermove = view.onpointerdown = (e) => {
    const r = view.getBoundingClientRect();
    inspect(Math.floor(((e.clientX - r.left) * a.length) / r.width));
  };
  attachRange(view, {
    key:[location.hash,series.source,a.length].join("/"), values:a, ...geometry,
    times:series.points.map(p=>p[0]), step:series.points[1][0]-series.points[0][0],
    after:$("ticks"), cursor:()=>index
  });
  view.onfocus = () => inspect(index);
  view.onblur = view.onpointerleave = () => inspect(index, false);
  view.onkeydown = (e) => {
    const jumps = {
      ArrowRight: index + 1,
      ArrowUp: index + 1,
      ArrowDown: index - 1,
      ArrowLeft: index - 1,
      Home: 0,
      End: a.length - 1,
    };
    if (Object.hasOwn(jumps, e.key)) {
      e.preventDefault();
      inspect(jumps[e.key]);
    }
  };
  $("ticks").innerHTML = [0, 0.33, 0.67, 1]
    .map(
      (r) =>
        "<span>" +
        date(series.points[Math.round((a.length - 1) * r)][0]) +
        "</span>",
    )
    .join("");
}
