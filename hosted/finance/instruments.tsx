"use client";
import { useId, useState, type ReactNode } from "react";
export const fmt = (x: number | string) =>
  Number(x).toLocaleString("en-CA", {
    style: "currency",
    currency: "CAD",
    currencyDisplay: "narrowSymbol",
    minimumFractionDigits: Number.isInteger(Number(x)) ? 0 : 2,
    maximumFractionDigits: 2,
  });
export const pct = (x: number) => (100 * x).toFixed(1) + "%";
export function attempt<T>(fn: () => T) {
  try {
    return { ok: true as const, data: fn() };
  } catch (e) {
    return {
      ok: false as const,
      message: e instanceof Error ? e.message : "Check inputs",
    };
  }
}
export function download(file: string, data: unknown) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = file;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 500);
}
export function Metrics({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <div className="mx-metrics">
      {rows.map(([k, v]) => (
        <div key={k}>
          <small>{k}</small>
          <strong>{v}</strong>
        </div>
      ))}
    </div>
  );
}
export function Grid({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="mx-grid" tabIndex={0}>
      <table>
        <thead>
          <tr>
            {head.map((x) => (
              <th key={x}>{x}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((v, j) => (
                <td key={j}>{v}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export function Field({
  label,
  value,
  set,
  min = 0,
  max = 1e7,
  step = 0.01,
}: {
  label: string;
  value: number;
  set: (n: number) => void;
  min?: number;
  max?: number;
  step?: number;
}) {
  return (
    <label>
      {label}
      <input
        type="number"
        min={min}
        max={max}
        step={step}
        value={value}
        onFocus={(e) => e.target.select()}
        onChange={(e) => {
          const v = Number(e.target.value);
          if (Number.isFinite(v))
            set(
              Math.max(
                min,
                Math.min(
                  max,
                  step === 1 ? Math.round(v) : Math.round(v * 100) / 100,
                ),
              ),
            );
        }}
      />
    </label>
  );
}
export function FileInput({ set }: { set: (s: string) => void }) {
  const [error, fail] = useState("");
  return (
    <label>
      Load local CSV
      <input
        type="file"
        accept=".csv,.txt"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          fail("");
          if (file.size > 512000) return fail("Choose a file below 500 KB");
          try {
            set(await file.text());
          } catch {
            fail("Could not read file");
          }
        }}
      />
      {error}
    </label>
  );
}
export function Plot({
  series,
  labels,
  format = fmt,
}: {
  series: { name: string; values: number[] }[];
  labels: string[];
  format?: (value: number) => string;
}) {
  const id = useId(),
    [focus, hover] = useState<number | null>(null);
  const vs = series.flatMap((x) => x.values),
    low = Math.min(...vs),
    high = Math.max(...vs),
    n = labels.length - 1;
  const y = (v: number) =>
    high === low ? 50 : 94 - (88 * (v - low)) / (high - low);
  const at = Math.min(n, focus ?? n);
  const colors = [
    "var(--mx-mint, #71ebc0)",
    "var(--contrast-purple, #b6a5ff)",
    "var(--warn, #edb571)",
  ];
  return (
    <div className="mx-plot">
      <div className="mx-row">
        <b>{labels[at]}</b>
        {series.map((s, i) => (
          <span key={s.name} style={{ color: colors[i] }}>
            {s.name} {format(s.values[at])}
          </span>
        ))}
      </div>
      <div className="plot-frame">
        <svg
          role="slider"
          tabIndex={0}
          aria-valuemin={0}
          aria-valuemax={n}
          aria-valuenow={at}
          aria-valuetext={
            labels[at] +
            " · " +
            series.map((x) => x.name + " " + format(x.values[at])).join(", ")
          }
          onKeyDown={(e) => {
            const idx = (
              {
                ArrowLeft: at - 1,
                ArrowRight: at + 1,
                ArrowDown: at - 1,
                ArrowUp: at + 1,
                Home: 0,
                End: n,
              } as Record<string, number>
            )[e.key];
            if (typeof idx === "number") {
              e.preventDefault();
              hover(Math.min(n, Math.max(0, idx)));
            }
          }}
          aria-label={series.map((x) => x.name).join(" versus ")}
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          onPointerLeave={() => hover(null)}
          onPointerMove={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            hover(
              Math.max(0, Math.round((n * (e.clientX - box.left)) / box.width)),
            );
          }}
        >
          <defs>
            <linearGradient id={id} x2="0" y2="1">
              <stop stopColor="#60e6ba" stopOpacity=".23" />
              <stop offset="1" stopColor="#60e6ba" stopOpacity="0" />
            </linearGradient>
          </defs>
          {[6, 28, 50, 72, 94].map((h) => (
            <path
              key={h}
              d={"M0 " + h + "H100"}
              stroke="var(--mx-line, #30414d)"
              vectorEffect="non-scaling-stroke"
            />
          ))}
          {series.map((s, i) => {
            const d = s.values
              .map(
                (v, j) => (j ? "L" : "M") + (100 * j) / (n || 1) + " " + y(v),
              )
              .join(" ");
            return (
              <g key={s.name}>
                {i === 0 && (
                  <path d={d + "V100H0Z"} fill={"url(#" + id + ")"} />
                )}
                <path
                  d={d}
                  stroke={colors[i]}
                  vectorEffect="non-scaling-stroke"
                  strokeWidth="2"
                  strokeDasharray={i === 1 ? "5 4" : undefined}
                  fill="none"
                />
              </g>
            );
          })}
          <path
            d={"M" + (100 * at) / (n || 1) + " 0V100"}
            stroke="#bed6e3"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        {series.map((x, i) => (
          <i
            key={x.name}
            aria-hidden="true"
            style={{
              left: (100 * at) / (n || 1) + "%",
              top: y(x.values[at]) + "%",
              background: colors[i],
            }}
          />
        ))}
      </div>
      <div className="mx-row">
        <span>{labels[0]}</span>
        <small>
          Range {format(low)} to {format(high)}
        </small>
        <span>{labels[n]}</span>
      </div>
    </div>
  );
}
