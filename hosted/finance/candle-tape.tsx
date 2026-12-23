"use client";
import { ema20 } from "@/lib/chart-study";
import { useState } from "react";
import type { practice } from "@/lib/execution";
import { fmt } from "./instruments";

type Session = Pick<ReturnType<typeof practice>, "audit" | "active"> & {
  visible: (ReturnType<typeof practice>["current"] & {
    volume?: number | null;
  })[];
};
const up = "var(--mx-mint, #70e5c2)",
  down = "var(--negative, #fe94a2)",
  amber = "var(--warn, #ffce8c)";

export function CandleTape({
  session,
  market = false,
}: {
  session: Session;
  market?: boolean;
}) {
  const [period, setPeriod] = useState(60);
  const [trend, showTrend] = useState(false);
  const [average, toggle] = useState(true);
  const [cursor, point] = useState<string>();
  const { visible, audit, active } = session;
  const rows = market ? visible : visible.slice(-period);
  const n = rows.length;
  const pick = rows.findIndex((bar) => bar.day === cursor);
  const current = pick < 0 ? n - 1 : pick;
  const focus = rows[current];
  const fills = new Map(
    audit.filter((r) => r.price !== null).map((r) => [r.day, r]),
  );
  const prices = rows.flatMap((row) => [row.high!, row.low!]);
  if (active) prices.push(active.target, active.stop);
  const means = rows.map((_, i) => {
    const end = visible.length - n + i + 1;
    if (end < 10) return null;
    return visible.slice(end - 10, end).reduce((s, p) => s + p.close / 10, 0);
  });
  if (average)
    means.forEach((m) => {
      if (m !== null) prices.push(m);
    });
  const trendValues = trend ? ema20(visible).slice(-n) : [];
  for (const v of trendValues) {
    if (v !== null) prices.push(v);
  }
  const top = Math.max(...prices);
  const bottom = Math.min(...prices);
  const spread = Math.max(0.02, top - bottom);
  const ceiling = Math.max(top, bottom + 0.02);
  const step = 580 / n;
  const w = Math.min(28, step * 0.67);
  const x = (i: number) => 8 + (i + 0.5) * step;
  const y = (price: number) => 24 + (212 * (ceiling - price)) / spread;
  const line = means
    .flatMap((v, i) => (v === null ? [] : [x(i) + "," + y(v)]))
    .join(" ");
  const trendLine = trendValues
    .flatMap((v, i) => (v === null ? [] : [x(i) + "," + y(v)]))
    .join(" ");
  const index = visible.length - n + current;
  const previous = visible[index - 1]?.close;
  const change = previous ? (focus.close / previous - 1) * 100 : null;
  const delta =
    change === null ? "" : (change > 0 ? "+" : "") + change.toFixed(2) + "%";
  const trendValue = trendValues[current];
  const alt =
    focus.day +
    " · Open " +
    fmt(focus.open) +
    " · High " +
    fmt(focus.high!) +
    " · Low " +
    fmt(focus.low!) +
    " · Close " +
    fmt(focus.close) +
    (delta ? " · Change " + delta : "") +
    (average && means[current] !== null
      ? " · SMA 10 " + fmt(means[current])
      : "") +
    (trendValue != null ? " · EMA 20 " + fmt(trendValue) : "");
  return (
    <>
      <div className="mx-row" role="group" aria-label="Chart window">
        {!market &&
          [20, 60, 120].map((p) => (
            <button
              key={p}
              aria-pressed={period === p}
              onClick={() => setPeriod(p)}
            >
              {p} bars
            </button>
          ))}
        <button aria-pressed={average} onClick={() => toggle(!average)}>
          SMA 10
        </button>
        <button aria-pressed={trend} onClick={() => showTrend(!trend)}>
          EMA 20
        </button>
      </div>
      <div
        style={{
          background: "var(--wash, #08141e)",
          border: "1px solid var(--mx-line)",
          borderRadius: 12,
          padding: 10,
        }}
      >
        <div
          className="mx-row"
          style={{ fontFamily: "ui-monospace, monospace", fontSize: 12 }}
        >
          <strong>{focus.day}</strong>
          <span>O {fmt(focus.open)}</span>
          <span>H {fmt(focus.high!)}</span>
          <span>L {fmt(focus.low!)}</span>
          <span style={{ color: focus.close >= focus.open ? up : down }}>
            C {fmt(focus.close)}
          </span>
          {delta && <span>{delta} vs prior close</span>}
          {trend && (
            <span style={{ color: "var(--contrast-purple, #9ebcff)" }}>
              EMA 20{" "}
              {trendValue == null ? "· needs 20 closes" : fmt(trendValue)}
            </span>
          )}
          {focus.volume != null && (
            <span>Vol {focus.volume.toLocaleString("en-US")}</span>
          )}
          {average && means[current] !== null && (
            <span style={{ color: amber }}>SMA {fmt(means[current])}</span>
          )}
        </div>
        <svg
          role="slider"
          aria-label="Revealed daily prices"
          aria-valuemin={1}
          aria-valuemax={n}
          aria-valuenow={current + 1}
          aria-valuetext={alt}
          aria-orientation="horizontal"
          tabIndex={0}
          viewBox="0 0 690 270"
          style={{
            display: "block",
            width: "100%",
            margin: "8px 0",
            cursor: "crosshair",
            touchAction: "pan-y",
          }}
          onPointerMove={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            const pos = ((event.clientX - rect.left) * 690) / rect.width;
            point(
              rows[Math.max(0, Math.min(n - 1, Math.floor((pos - 8) / step)))]
                .day,
            );
          }}
          onPointerLeave={() => point(undefined)}
          onBlur={() => point(undefined)}
          onKeyDown={(e) => {
            const i =
              e.key === "ArrowLeft"
                ? current - 1
                : e.key === "ArrowRight"
                  ? current + 1
                  : e.key === "Home"
                    ? 0
                    : e.key === "End"
                      ? n - 1
                      : null;
            if (i === null) return;
            e.preventDefault();
            point(rows[Math.max(0, Math.min(n - 1, i))].day);
          }}
        >
          {[0, 1, 2, 3, 4].map((k) => {
            const price = ceiling - (k * spread) / 4;
            return (
              <g key={k}>
                <path
                  d={"M8 " + y(price) + "h580"}
                  stroke="var(--mx-line, #263c48)"
                />
                <text
                  x={684}
                  textAnchor="end"
                  y={y(price) + 5}
                  fill="var(--mx-dim, #9eb4c5)"
                  fontSize={14}
                >
                  {price.toFixed(2)}
                </text>
              </g>
            );
          })}
          {active &&
            [active.stop, active.target].map((p, i) => (
              <path
                key={p}
                d={"M8 " + y(p) + "h580"}
                stroke={i ? up : down}
                strokeDasharray="8 5"
                strokeWidth={2}
              />
            ))}
          {rows.map((row, i) => {
            const color = row.close >= row.open ? up : down;
            const fill = fills.get(row.day);
            const buy = fill?.side === "Buy";
            return (
              <g key={row.day}>
                <line
                  x1={x(i)}
                  x2={x(i)}
                  y1={y(row.high!)}
                  y2={y(row.low!)}
                  stroke={color}
                  strokeWidth={1.6}
                />
                <rect
                  x={x(i) - w / 2}
                  y={Math.min(y(row.close), y(row.open))}
                  width={w}
                  height={Math.max(1.5, Math.abs(y(row.open) - y(row.close)))}
                  fill={color}
                  rx={1}
                />
                {fill && (
                  <path
                    fill={buy ? up : down}
                    d={buy ? "M-5 9L0 1L5 9Z" : "M-5 -9L0 -1L5 -9Z"}
                    transform={
                      "translate(" +
                      x(i) +
                      " " +
                      (buy ? y(row.low!) + 3 : y(row.high!) - 3) +
                      ")"
                    }
                  />
                )}
              </g>
            );
          })}
          {trendLine && (
            <polyline
              fill="none"
              points={trendLine}
              stroke="var(--contrast-purple, #9ebcff)"
              strokeWidth={2}
              strokeDasharray="6 3"
            />
          )}
          {average && line && (
            <polyline
              fill="none"
              points={line}
              stroke={amber}
              strokeWidth={2}
            />
          )}
          <path
            d={"M" + x(current) + " 6V252M8 " + y(focus.close) + "h580"}
            stroke="var(--slate, #d5e5ef)"
            strokeDasharray="4 5"
            opacity={0.66}
          />
          <text x={8} y={267} fill="var(--mx-dim, #a7bbc7)" fontSize={15}>
            {rows[0].day}
          </text>
          <text
            x={588}
            y={267}
            textAnchor="end"
            fill="var(--mx-dim, #a7bbc7)"
            fontSize={15}
          >
            {rows[n - 1].day}
          </text>
        </svg>
        <small>
          {!market && "▲ Buy · ▼ Sell · "}Hover or use ← → to inspect a bar
        </small>
        {fills.has(focus.day) && (
          <p>
            {fills.get(focus.day)!.side} {fills.get(focus.day)!.qty} at{" "}
            {fmt(fills.get(focus.day)!.price!)} · {fills.get(focus.day)!.reason}
          </p>
        )}
      </div>
    </>
  );
}
