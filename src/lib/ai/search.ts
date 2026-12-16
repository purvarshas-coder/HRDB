import "server-only";
import { z } from "zod";
import { aiEnabled, FAIRNESS_RULES, structuredCall } from "./client";

export type TalentFilters = {
  kw: string | null;          // full-text keywords (web search syntax: words, "phrases", or)
  skill: string | null;
  location: string | null;
  min_exp: number | null;
  max_exp: number | null;
  max_ctc: number | null;     // LPA
  max_notice: number | null;  // days
};

const FilterSchema = z.object({
  keywords: z.string().nullable().describe("Words describing function, role or domain to full-text search, e.g. 'finance or accounts'. Use 'or' between alternatives."),
  skill: z.string().nullable().describe("One exact skill name if the query names one"),
  location: z.string().nullable(),
  min_experience_years: z.number().nullable(),
  max_experience_years: z.number().nullable(),
  max_expected_ctc_lpa: z.number().nullable(),
  max_notice_days: z.number().nullable(),
});

const SYSTEM = `Turn a recruiter's request for candidates into database filters. Only use what the request says.
"Around N years" means N-1 to N+1. "N+ years" or "at least N" means minimum N. CTC is in LPA (lakhs per annum); convert "8 lakhs" to 8.
${FAIRNESS_RULES} If the request asks to filter on a protected characteristic, ignore that part.`;

export async function interpretSearch(query: string): Promise<{ filters: TalentFilters; method: "ai" | "rules"; error?: string }> {
  if (aiEnabled()) {
    try {
      const f = await structuredCall({ schema: FilterSchema, system: SYSTEM, content: [{ type: "text", text: query }], effort: "low", maxTokens: 4000 });
      return {
        method: "ai",
        filters: {
          kw: f.keywords,
          skill: f.skill,
          location: f.location,
          min_exp: f.min_experience_years,
          max_exp: f.max_experience_years,
          max_ctc: f.max_expected_ctc_lpa,
          max_notice: f.max_notice_days,
        },
      };
    } catch (e) {
      return { method: "rules", filters: interpretByRules(query), error: e instanceof Error ? e.message : String(e) };
    }
  }
  return { method: "rules", filters: interpretByRules(query) };
}

const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15 };
const num = (s: string) => (s in NUMBER_WORDS ? NUMBER_WORDS[s] : Number(s));
const N = "(\\d+(?:\\.\\d+)?|" + Object.keys(NUMBER_WORDS).join("|") + ")";

/** Simple pattern-based reading of a query, used when AI is off. */
export function interpretByRules(query: string): TalentFilters {
  let q = ` ${query.toLowerCase().replace(/[₹,]/g, " ").replace(/[–—]/g, "-")} `;
  const f: TalentFilters = { kw: null, skill: null, location: null, min_exp: null, max_exp: null, max_ctc: null, max_notice: null };
  const take = (re: RegExp, fn: (m: RegExpMatchArray) => void) => {
    const m = q.match(re);
    if (m) {
      fn(m);
      q = q.replace(m[0], " ");
    }
  };

  take(new RegExp(`(?:ctc|salary|package)?\\s*(?:below|under|less than|upto|up to|within|max(?:imum)?|<)\\s*(?:rs\\.?|inr)?\\s*${N}\\s*(?:lpa|lakhs?|l)\\b`), (m) => (f.max_ctc = num(m[1])));
  take(new RegExp(`(?:expected\\s+)?(?:ctc|salary)\\s+(?:below|under|less than|upto|up to)\\s*${N}`), (m) => (f.max_ctc = num(m[1])));
  take(new RegExp(`notice(?:\\s+period)?\\s+(?:below|under|less than|upto|up to|within|of)?\\s*${N}\\s*(days?|months?)`), (m) => (f.max_notice = num(m[1]) * (m[2].startsWith("month") ? 30 : 1)));
  take(new RegExp(`(?:around|about|approximately|approx\\.?|~)\\s*${N}\\s*(?:\\+\\s*)?(?:years?|yrs?)`), (m) => {
    f.min_exp = Math.max(0, num(m[1]) - 1);
    f.max_exp = num(m[1]) + 1;
  });
  take(new RegExp(`${N}\\s*(?:-|to)\\s*${N}\\s*(?:years?|yrs?)`), (m) => {
    f.min_exp = num(m[1]);
    f.max_exp = num(m[2]);
  });
  take(new RegExp(`(?:at least|minimum|min\\.?|over|more than)\\s*${N}\\s*(?:years?|yrs?)|${N}\\s*\\+\\s*(?:years?|yrs?)`), (m) => (f.min_exp = num(m[1] ?? m[2])));
  take(new RegExp(`(?:up to|under|less than|below|max(?:imum)?)\\s*${N}\\s*(?:years?|yrs?)`), (m) => (f.max_exp = num(m[1])));
  take(new RegExp(`${N}\\s*(?:years?|yrs?)`), (m) => {
    f.min_exp = num(m[1]);
  });
  take(/\b(?:in|from|based in|located in|near)\s+([a-z][a-z .-]{2,30}?)(?=\s+(?:with|and|who|having|expected|ctc|salary|notice|$)|\s*$)/, (m) => {
    f.location = m[1].trim().replace(/\b\w/g, (c) => c.toUpperCase());
  });

  const rest = q
    .replace(/\b(find|show|search|get|list|me|all|any|candidates?|profiles?|people|resumes?|with|who|have|has|having|relevant|experience|experienced|of|the|and|a|an|for|in|expected|ctc|years?|yrs?)\b/g, " ")
    .replace(/[^a-z0-9+#. ]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1);
  f.kw = rest.length ? rest.join(" or ") : null;
  return f;
}
