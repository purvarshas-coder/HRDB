import type { ReactNode } from "react";

/** Tiny trend line for stat cards. One series, no axes. */
export function Sparkline({ values, color = "var(--series-1)", label }: { values: number[]; color?: string; label: string }) {
  const w = 120;
  const h = 32;
  const max = Math.max(1, ...values);
  const step = values.length > 1 ? w / (values.length - 1) : w;
  const pts = values.map((v, i) => [i * step, h - 3 - (v / max) * (h - 6)] as const);
  const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const id = `spark-${label.replace(/\W/g, "")}`;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-8 w-full" preserveAspectRatio="none" role="img" aria-label={label}>
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.25" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${line} L${w},${h} L0,${h} Z`} fill={`url(#${id})`} />
      <path d={line} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

/** Donut for part-to-whole with a legend that carries the values (identity never by color alone). */
export function Donut({
  data,
  centerLabel,
  centerValue,
}: {
  data: { label: string; value: number; color: string }[];
  centerLabel: string;
  centerValue: ReactNode;
}) {
  const total = data.reduce((s, d) => s + d.value, 0);
  const r = 52;
  const c = 2 * Math.PI * r;
  const gap = data.filter((d) => d.value > 0).length > 1 ? 3 : 0;
  let offset = 0;
  return (
    <div className="@container">
    <div className="flex flex-col items-center gap-5 @md:flex-row">
      <div className="relative size-40 shrink-0">
        <svg viewBox="0 0 140 140" className="size-40 -rotate-90" role="img" aria-label={`${centerLabel}: ${data.map((d) => `${d.label} ${d.value}`).join(", ")}`}>
          <circle cx="70" cy="70" r={r} fill="none" stroke="var(--color-slate-100)" strokeWidth="16" />
          {total > 0
            ? data.map((d) => {
                if (!d.value) return null;
                const len = (d.value / total) * c;
                const seg = (
                  <circle
                    key={d.label}
                    cx="70"
                    cy="70"
                    r={r}
                    fill="none"
                    stroke={d.color}
                    strokeWidth="16"
                    strokeDasharray={`${Math.max(0, len - gap)} ${c}`}
                    strokeDashoffset={-offset}
                    className="transition-opacity hover:opacity-80"
                  >
                    <title>{`${d.label}: ${d.value} (${Math.round((d.value / total) * 100)}%)`}</title>
                  </circle>
                );
                offset += len;
                return seg;
              })
            : null}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-2xl font-semibold text-slate-900 tabular-nums">{centerValue}</span>
          <span className="text-xs text-slate-500">{centerLabel}</span>
        </div>
      </div>
      <ul className="w-full space-y-2 text-sm">
        {data.map((d) => (
          <li key={d.label} className="flex items-center gap-2.5">
            <span className="size-2.5 shrink-0 rounded-sm" style={{ background: d.color }} aria-hidden />
            <span className="flex-1 truncate text-slate-600">{d.label}</span>
            <span className="font-medium text-slate-900 tabular-nums">{d.value}</span>
            <span className="w-9 shrink-0 text-right text-xs text-slate-500 tabular-nums">{total ? Math.round((d.value / total) * 100) : 0}%</span>
          </li>
        ))}
      </ul>
    </div>
    </div>
  );
}

/** Horizontal bars, one hue, labelled values. Used for funnels and rankings. */
export function BarList({ rows, color = "var(--series-1)" }: { rows: { label: ReactNode; value: number; hint?: ReactNode }[]; color?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-2.5">
      {rows.map((r, i) => (
        <li key={i} className="group">
          <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
            <span className="truncate text-slate-600">{r.label}</span>
            <span className="font-medium text-slate-900 tabular-nums">
              {r.value}
              {r.hint ? <span className="ml-1.5 text-xs font-normal text-slate-500">{r.hint}</span> : null}
            </span>
          </div>
          <div className="h-2 rounded-full bg-slate-100">
            <div
              className="h-2 rounded-full transition-[width] duration-500 group-hover:opacity-80"
              style={{ width: `${r.value ? Math.max(2, (r.value / max) * 100) : 0}%`, background: color }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** One stacked bar showing how a vacancy's candidates spread across the pipeline. */
export function StackedBar({ parts, height = "h-2" }: { parts: { label: string; value: number; color: string }[]; height?: string }) {
  const total = parts.reduce((s, p) => s + p.value, 0);
  if (!total) return <div className={`${height} rounded-full bg-slate-100`} />;
  return (
    <div className={`flex ${height} gap-0.5 overflow-hidden rounded-full`} role="img" aria-label={parts.map((p) => `${p.label} ${p.value}`).join(", ")}>
      {parts
        .filter((p) => p.value)
        .map((p) => (
          <div key={p.label} className="h-full first:rounded-l-full last:rounded-r-full" style={{ width: `${(p.value / total) * 100}%`, background: p.color }} title={`${p.label}: ${p.value}`} />
        ))}
    </div>
  );
}

export function Legend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-1.5">
          <span className="size-2 rounded-sm" style={{ background: i.color }} aria-hidden />
          {i.label}
        </li>
      ))}
    </ul>
  );
}
