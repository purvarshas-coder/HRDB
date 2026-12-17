/** Link an incoming email to a vacancy: reference code first, then the job title. Never guesses between two. */
export type OpenJob = { id: string; title: string; reference_code: string };

const STOP = new Set(["application", "applying", "apply", "for", "the", "a", "an", "of", "and", "post", "position", "role", "job", "resume", "cv", "re", "fw", "fwd", "opening", "vacancy", "in", "at", "to", "with"]);
const tokens = (s: string) => s.toLowerCase().replace(/[^a-z0-9+#]+/g, " ").split(" ").filter((w) => w.length > 1 && !STOP.has(w));

export function matchJob(subject: string, body: string, jobs: OpenJob[]): { job: OpenJob | null; reason: string } {
  const text = `${subject}\n${body}`;
  const codes = [...new Set([...text.toUpperCase().matchAll(/\bJ-[A-HJ-NP-Z2-9]{5}\b/g)].map((m) => m[0]))];
  const byCode = jobs.filter((j) => codes.includes(j.reference_code));
  if (byCode.length === 1) return { job: byCode[0], reason: `Reference code ${byCode[0].reference_code} in the email` };
  if (byCode.length > 1) return { job: null, reason: `Mentions several vacancies (${byCode.map((j) => j.reference_code).join(", ")}); link it by hand` };

  const subj = new Set(tokens(subject));
  const hits = jobs.filter((j) => {
    const t = tokens(j.title);
    return t.length > 0 && t.every((w) => subj.has(w) || subj.has(w.replace(/s$/, "")) || subj.has(`${w}s`));
  });
  if (hits.length === 1) return { job: hits[0], reason: `Subject mentions “${hits[0].title}”` };
  if (hits.length > 1) return { job: null, reason: `Subject could match ${hits.map((j) => `“${j.title}”`).join(" or ")}; link it by hand` };
  return { job: null, reason: "No open vacancy named in the subject or reference code" };
}
