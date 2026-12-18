import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowLeft, Inbox, Sparkles, type LucideIcon } from "lucide-react";
import { initials } from "./initials";
import { JOB_STATUS_LABELS, STAGE_LABELS, TASK_PRIORITIES, type JobStatus, type PipelineStage, type TaskPriority } from "@/lib/constants";

export function PageHeader({
  title,
  description,
  actions,
  eyebrow,
  back,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  eyebrow?: ReactNode;
  back?: { href: string; label: string };
}) {
  return (
    <div className="mb-5 animate-fade-up sm:mb-7">
      {back ? (
        <Link href={back.href} className="mb-3 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 transition hover:text-slate-900">
          <ArrowLeft className="size-4" aria-hidden /> {back.label}
        </Link>
      ) : null}
      <div className="flex flex-wrap items-end justify-between gap-3 sm:gap-4">
        <div className="min-w-0">
          {eyebrow ? <p className="mb-1 text-xs font-semibold tracking-wider text-indigo-600 uppercase">{eyebrow}</p> : null}
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-[28px]">{title}</h1>
          {description ? <div className="mt-1.5 max-w-2xl text-sm text-slate-500">{description}</div> : null}
        </div>
        {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
      </div>
    </div>
  );
}

export function Card({
  title,
  subtitle,
  icon: Icon,
  actions,
  children,
  className = "",
  bodyClassName = "p-4 sm:p-5",
}: {
  title?: ReactNode;
  subtitle?: ReactNode;
  icon?: LucideIcon;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section className={`card min-w-0 ${className}`}>
      {title ? (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 pt-4 pb-1 sm:px-5">
          <div className="flex min-w-0 flex-1 basis-48 items-center gap-2.5">
            {Icon ? (
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-700">
                <Icon className="size-4" aria-hidden />
              </span>
            ) : null}
            <div className="min-w-0">
              <h2 className="text-[15px] leading-snug font-semibold text-slate-900 sm:truncate">{title}</h2>
              {subtitle ? <p className="text-xs text-slate-500 sm:truncate">{subtitle}</p> : null}
            </div>
          </div>
          {actions}
        </div>
      ) : null}
      <div className={bodyClassName}>{children}</div>
    </section>
  );
}

type StatTone = "indigo" | "emerald" | "amber" | "sky" | "violet" | "rose" | "slate";
const STAT_TONES: Record<StatTone, string> = {
  indigo: "bg-indigo-50 text-indigo-700",
  emerald: "bg-emerald-50 text-emerald-700",
  amber: "bg-amber-50 text-amber-700",
  sky: "bg-sky-50 text-sky-700",
  violet: "bg-violet-50 text-violet-700",
  rose: "bg-red-50 text-red-700",
  slate: "bg-slate-100 text-slate-600",
};

export function StatCard({
  label,
  value,
  hint,
  href,
  icon: Icon,
  tone = "indigo",
  trend,
  alert = false,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  href?: string;
  icon?: LucideIcon;
  tone?: StatTone;
  trend?: ReactNode;
  alert?: boolean;
}) {
  const body = (
    <div className={`card group relative h-full overflow-hidden p-3.5 sm:p-4 transition duration-200 ${href ? "hover:-translate-y-0.5 hover:shadow-lift" : ""}`}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-[13px] leading-snug font-medium text-slate-500">{label}</p>
        {Icon ? (
          <span className={`flex size-7 shrink-0 items-center justify-center rounded-lg sm:size-8 ${STAT_TONES[tone]}`}>
            <Icon className="size-4" aria-hidden />
          </span>
        ) : null}
      </div>
      <p className={`mt-1 text-2xl leading-tight sm:text-[28px] font-semibold tracking-tight tabular-nums ${alert ? "text-amber-700" : "text-slate-900"}`}>{value}</p>
      {hint ? <p className="mt-0.5 text-xs text-slate-500">{hint}</p> : null}
      {trend ? <div className="mt-3">{trend}</div> : null}
    </div>
  );
  return href ? (
    <Link href={href} className="block rounded-2xl focus-visible:ring-4 focus-visible:ring-indigo-500/25 focus-visible:outline-none">
      {body}
    </Link>
  ) : (
    body
  );
}

type Tone = "slate" | "indigo" | "green" | "amber" | "red" | "blue" | "violet";
const TONES: Record<Tone, string> = {
  slate: "bg-slate-100 text-slate-700 ring-slate-200",
  indigo: "bg-indigo-50 text-indigo-700 ring-indigo-200",
  green: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  amber: "bg-amber-50 text-amber-800 ring-amber-200",
  red: "bg-red-50 text-red-700 ring-red-200",
  blue: "bg-sky-50 text-sky-700 ring-sky-200",
  violet: "bg-violet-50 text-violet-700 ring-violet-200",
};
const DOTS: Record<Tone, string> = {
  slate: "bg-slate-400",
  indigo: "bg-indigo-500",
  green: "bg-emerald-500",
  amber: "bg-amber-500",
  red: "bg-red-500",
  blue: "bg-sky-500",
  violet: "bg-violet-500",
};

export function Badge({ children, tone = "slate", dot = false }: { children: ReactNode; tone?: Tone; dot?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset ${TONES[tone]}`}>
      {dot ? <span className={`size-1.5 rounded-full ${DOTS[tone]}`} aria-hidden /> : null}
      {children}
    </span>
  );
}

export const STAGE_TONES: Record<PipelineStage, Tone> = {
  new: "blue",
  ai_review_ready: "violet",
  shortlisted: "indigo",
  contacting: "indigo",
  interview_scheduled: "amber",
  interview_completed: "amber",
  selected: "green",
  offer_released: "green",
  offer_accepted: "green",
  joined: "green",
  on_hold: "slate",
  rejected: "red",
  withdrawn: "slate",
};
export const STAGE_DOT: Record<PipelineStage, string> = Object.fromEntries(
  Object.entries(STAGE_TONES).map(([k, t]) => [k, DOTS[t]]),
) as Record<PipelineStage, string>;

export function StageBadge({ stage }: { stage: PipelineStage }) {
  return (
    <Badge tone={STAGE_TONES[stage]} dot>
      {STAGE_LABELS[stage]}
    </Badge>
  );
}

const JOB_TONES: Record<JobStatus, Tone> = { draft: "slate", open: "green", on_hold: "amber", closed: "slate", filled: "indigo" };
export function JobStatusBadge({ status }: { status: JobStatus }) {
  return (
    <Badge tone={JOB_TONES[status]} dot>
      {JOB_STATUS_LABELS[status]}
    </Badge>
  );
}

const PRIORITY_TONES: Record<TaskPriority, Tone> = { urgent: "red", high: "amber", medium: "blue", low: "slate" };
export function PriorityBadge({ priority }: { priority: TaskPriority }) {
  return <Badge tone={PRIORITY_TONES[priority]}>{TASK_PRIORITIES[priority]}</Badge>;
}

const AVATAR_GRADIENTS = [
  "from-indigo-500 to-violet-500",
  "from-sky-500 to-indigo-500",
  "from-emerald-500 to-teal-500",
  "from-amber-500 to-orange-500",
  "from-rose-500 to-pink-500",
  "from-violet-500 to-fuchsia-500",
  "from-cyan-500 to-sky-500",
];


export function Avatar({ name, size = "md" }: { name: string | null | undefined; size?: "sm" | "md" | "lg" | "xl" }) {
  const n = name ?? "?";
  let h = 0;
  for (let i = 0; i < n.length; i++) h = (h * 31 + n.charCodeAt(i)) >>> 0;
  const sizes = { sm: "size-7 text-[11px]", md: "size-9 text-xs", lg: "size-12 text-sm", xl: "size-16 text-lg" };
  return (
    <span
      aria-hidden
      className={`inline-flex shrink-0 items-center justify-center rounded-full bg-linear-to-br font-semibold text-on-accent shadow-sm ring-2 ring-white ${AVATAR_GRADIENTS[h % AVATAR_GRADIENTS.length]} ${sizes[size]}`}
    >
      {initials(n)}
    </span>
  );
}

export function EmptyState({ title, children, icon: Icon = Inbox }: { title: string; children?: ReactNode; icon?: LucideIcon }) {
  return (
    <div className="flex flex-col items-center rounded-2xl border border-dashed border-slate-300 bg-white/60 px-6 py-10 text-center">
      <span className="mb-3 flex size-11 items-center justify-center rounded-xl bg-slate-100 text-slate-500">
        <Icon className="size-5" aria-hidden />
      </span>
      <p className="text-sm font-semibold text-slate-900">{title}</p>
      {children ? <div className="mt-1 max-w-sm text-sm text-slate-500">{children}</div> : null}
    </div>
  );
}

export function Field({ label, htmlFor, hint, children, className = "" }: { label: string; htmlFor: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={className}>
      <label htmlFor={htmlFor} className="label">
        {label}
      </label>
      {children}
      {hint ? <p className="mt-1 text-xs text-slate-500">{hint}</p> : null}
    </div>
  );
}

export function FormMessage({ state }: { state?: { error?: string; ok?: string } }) {
  if (!state) return null;
  if (state.error)
    return <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200 ring-inset">{state.error}</p>;
  if (state.ok) return <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700 ring-1 ring-emerald-200 ring-inset">{state.ok}</p>;
  return null;
}

export function DefinitionList({ items }: { items: { label: string; value: ReactNode }[] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2">
      {items.map((it) => (
        <div key={it.label}>
          <dt className="text-xs font-medium text-slate-500">{it.label}</dt>
          <dd className="mt-0.5 text-sm whitespace-pre-line text-slate-900">{it.value ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

export function PhaseNotice({ phase, children }: { phase: number; children: ReactNode }) {
  return (
    <div className="relative overflow-hidden rounded-2xl border border-indigo-200 bg-indigo-50 px-5 py-4 text-sm text-indigo-900">
      <div className="flex gap-3">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-white text-indigo-600 shadow-xs">
          <Sparkles className="size-4" aria-hidden />
        </span>
        <p>
          <span className="font-semibold">Coming in Phase {phase}.</span> {children}
        </p>
      </div>
    </div>
  );
}

/** Pill-style link group used for filters and view switches. */
export function Segmented({ items, label }: { items: { href: string; label: ReactNode; active: boolean }[]; label: string }) {
  return (
    <nav aria-label={label} className="scroll-thin inline-flex max-w-full gap-1 overflow-x-auto rounded-xl bg-slate-100 p-1">
      {items.map((it) => (
        <Link
          key={it.href}
          href={it.href}
          aria-current={it.active ? "page" : undefined}
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium whitespace-nowrap transition ${
            it.active ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-900"
          }`}
        >
          {it.label}
        </Link>
      ))}
    </nav>
  );
}

/** Callout box for warnings and notices. */
export function Callout({ tone = "amber", children, icon: Icon }: { tone?: "amber" | "red" | "indigo"; children: ReactNode; icon?: LucideIcon }) {
  const cls = {
    amber: "border-amber-200 bg-amber-50 text-amber-900",
    red: "border-red-200 bg-red-50 text-red-800",
    indigo: "border-indigo-200 bg-indigo-50 text-indigo-900",
  }[tone];
  return (
    <div className={`mb-6 flex gap-3 rounded-xl border px-4 py-3 text-sm ${cls}`}>
      {Icon ? <Icon className="mt-0.5 size-4 shrink-0" aria-hidden /> : null}
      <div>{children}</div>
    </div>
  );
}
