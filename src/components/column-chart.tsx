"use client";

import { useState } from "react";

/** Column chart over time with a hover tooltip. One series. */
export function ColumnChart({
  data,
  label,
  color = "var(--series-1)",
  unit = "",
}: {
  data: { key: string; label: string; value: number }[];
  label: string;
  color?: string;
  unit?: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...data.map((d) => d.value));
  const nice = max <= 4 ? 4 : Math.ceil(max / 4) * 4;
  const ticks = [0, nice / 2, nice];
  const h = 230;
  const total = data.reduce((s, d) => s + d.value, 0);

  return (
    <div>
      <div className="relative" style={{ height: h + 24 }}>
        {/* Grid */}
        <div className="absolute inset-x-0 top-0 ml-7" style={{ height: h }}>
          {ticks.map((t) => (
            <div key={t} className="absolute inset-x-0 border-t border-dashed" style={{ bottom: `${(t / nice) * 100}%`, borderColor: "var(--grid-line)" }}>
              <span className="absolute -top-2 -left-7 w-5 text-right text-[10px] text-slate-400 tabular-nums">{t}</span>
            </div>
          ))}
        </div>
        {/* Columns */}
        <div className="absolute inset-x-0 top-0 ml-7 flex items-end gap-[3px]" style={{ height: h }} role="img" aria-label={`${label}: ${total} in total`} onMouseLeave={() => setHover(null)}>
          {data.map((d, i) => (
            <div key={d.key} className="relative flex h-full flex-1 items-end justify-center" onMouseEnter={() => setHover(i)}>
              <div
                className="w-full max-w-7 rounded-t-[4px] transition-all duration-300"
                style={{
                  height: `${(d.value / nice) * 100}%`,
                  minHeight: d.value ? 3 : 0,
                  background: color,
                  opacity: hover === null || hover === i ? 1 : 0.45,
                }}
              />
              {hover === i ? (
                <div className="pointer-events-none absolute bottom-full z-10 mb-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs whitespace-nowrap shadow-lift" style={{ bottom: `${(d.value / nice) * 100}%` }}>
                  <p className="font-medium text-slate-900">{d.label}</p>
                  <p className="text-slate-500">
                    <span className="font-semibold text-slate-900 tabular-nums">{d.value}</span> {unit}
                  </p>
                </div>
              ) : null}
            </div>
          ))}
        </div>
        {/* X labels: first, middle, last */}
        <div className="absolute inset-x-0 bottom-0 ml-7 flex justify-between text-[10px] text-slate-400">
          <span>{data[0]?.label}</span>
          <span>{data[Math.floor(data.length / 2)]?.label}</span>
          <span>{data[data.length - 1]?.label}</span>
        </div>
      </div>
    </div>
  );
}
