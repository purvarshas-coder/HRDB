import type { ReactNode } from "react";

type Block = { kind: "h"; text: string } | { kind: "ul"; items: string[] } | { kind: "p"; text: string };

/** Posts are plain text with "## " headings and "- " bullets: the same text pastes cleanly into any platform. */
export function parsePostText(body: string): Block[] {
  const blocks: Block[] = [];
  for (const chunk of body.replace(/\r/g, "").split(/\n{2,}/)) {
    const lines = chunk.split("\n").filter((l) => l.trim());
    let para: string[] = [];
    let list: string[] = [];
    const flush = () => {
      if (para.length) blocks.push({ kind: "p", text: para.join("\n") });
      if (list.length) blocks.push({ kind: "ul", items: list });
      para = [];
      list = [];
    };
    for (const line of lines) {
      const t = line.trim();
      if (/^#{1,3}\s+/.test(t)) {
        flush();
        blocks.push({ kind: "h", text: t.replace(/^#{1,3}\s+/, "") });
      } else if (/^[-*•]\s+/.test(t)) {
        if (para.length) {
          blocks.push({ kind: "p", text: para.join("\n") });
          para = [];
        }
        list.push(t.replace(/^[-*•]\s+/, ""));
      } else {
        if (list.length) {
          blocks.push({ kind: "ul", items: list });
          list = [];
        }
        para.push(t);
      }
    }
    flush();
  }
  return blocks;
}

/** Text as it will be pasted into a platform that has no formatting: headings plain, bullets as "•". */
export function plainPostText(body: string) {
  return body
    .split("\n")
    .map((l) => l.replace(/^\s*#{1,3}\s+/, "").replace(/^\s*[-*]\s+/, "• "))
    .join("\n");
}

export function PostBody({ body, headingClass = "text-sm font-semibold text-slate-900", className = "" }: { body: string; headingClass?: string; className?: string }): ReactNode {
  const blocks = parsePostText(body);
  return (
    <div className={`space-y-3 text-sm leading-relaxed text-slate-700 ${className}`}>
      {blocks.map((b, i) =>
        b.kind === "h" ? (
          <h4 key={i} className={`pt-1 ${headingClass}`}>{b.text}</h4>
        ) : b.kind === "ul" ? (
          <ul key={i} className="list-disc space-y-1 pl-5">
            {b.items.map((it, j) => <li key={j}>{it}</li>)}
          </ul>
        ) : (
          <p key={i} className="whitespace-pre-line">{b.text}</p>
        ),
      )}
    </div>
  );
}

/**
 * Salary figures in a post that the vacancy does not have. AI is told not to
 * invent pay, and this double-checks it before anything is published.
 */
export function salaryWarnings(body: string, job: { salary_min: number | null; salary_max: number | null }) {
  const found = [...body.matchAll(/(?:₹|rs\.?|inr)\s*([\d.,]+)|([\d.]+)\s*(?:-|–|to)?\s*([\d.]+)?\s*(?:lpa|lakhs?|lacs?)\b/gi)];
  const allowed = new Set([job.salary_min, job.salary_max].filter((x): x is number => x !== null).map(Number));
  const bad: string[] = [];
  for (const m of found) {
    const nums = [m[1], m[2], m[3]].filter(Boolean).map((x) => Number(String(x).replace(/,/g, "")));
    if (nums.some((n) => Number.isFinite(n) && !allowed.has(n) && !allowed.has(n / 100000))) bad.push(m[0].trim());
  }
  return bad;
}
