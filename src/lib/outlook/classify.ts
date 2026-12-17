/**
 * Decides which inbox emails are job applications. Only those are imported:
 * newsletters, notifications, replies, meeting invites, invoices and internal
 * mail are skipped and nothing about them is stored.
 *
 * Plain rules, no imports, so it can be tested on its own (tests/classify.test.ts).
 * Emails the rules can't decide come back as "unsure"; the caller may ask the
 * AI about those, or import them for a person to review.
 */

export type MailForClassify = {
  subject: string | null;
  body: string | null;
  fromAddress: string | null;
  fromName?: string | null;
  mailbox: string;
  headers?: { name: string; value: string }[] | null;
  attachments?: { name: string; size: number; contentType?: string | null; isInline?: boolean }[] | null;
  /** Outlook's Focused/Other sorting, when known. */
  inference?: "focused" | "other" | null;
  /** True when the subject or body names an open vacancy or its reference code. */
  namesVacancy?: boolean;
};

export type Verdict = {
  decision: "application" | "unsure" | "skip";
  reason: string;
  /** Where the applicant came from: a job portal or LinkedIn forwards the application; otherwise the sender applied. */
  source: "outlook" | "linkedin" | "job_portal";
  /** False when the sender is a portal or a colleague forwarding someone else's resume. */
  senderIsApplicant: boolean;
  /** Attachments that look like resumes. */
  resumes: string[];
};

const RESUME_EXT = /\.(pdf|docx?|rtf|odt|txt|png|jpe?g)$/i;
const DOC_EXT = /\.(pdf|docx?|rtf|odt)$/i;
const RESUME_NAME = /(resume|résumé|\bcv\b|_cv|cv_|-cv|cv-|curriculum|bio-?data|profile|portfolio)/i;
const NOT_RESUME_NAME =
  /(invoice|receipt|\bbill\b|statement|brochure|catalog(ue)?|quotation|quote|purchase|\bpo[-_ ]?\d|agenda|minutes|report|proposal|contract|agreement|newsletter|ticket|itinerary|boarding|payslip|salary[-_ ]?slip|offer[-_ ]?letter|presentation|deck|price|order|challan|gst|tax)/i;

const APPLY_WORDS =
  /\b(apply|applying|applied|application|resume|résumé|\bcv\b|curriculum vitae|bio-?data|candidature|job (opening|opportunity|vacancy)|vacancy|openings?|position of|post of|for the (role|post|position)|interested in (the|this|your) (role|position|opening|job)|looking for (a )?(job|opportunity|role)|fresher|notice period|current ctc|expected ctc)\b/i;
const SUBJECT_APPLY =
  /\b(apply|applying|applied|application|resume|résumé|cv|curriculum vitae|bio-?data|candidature|job|vacancy|opening|position|role|post of|fresher|intern(ship)?)\b/i;

const REPLY = /^\s*(re|aw|sv|antw|rif|vs)\s*(\[\d+\])?\s*:/i;
const FORWARD = /^\s*(fw|fwd|tr|wg)\s*:/i;

const NOISE_SUBJECT = [
  [/\b(newsletter|digest|weekly (update|roundup)|webinar|unsubscribe|promo(tion)?|% off|sale ends|black friday|offer ends)\b/i, "Newsletter or promotion"],
  [/\b(invoice|receipt|payment (received|due|reminder)|order (confirmed|confirmation|#)|your order|statement|bill (is|for)|gst|tax invoice)\b/i, "Invoice, payment or order"],
  [/\b(otp|one[- ]time (password|code)|verification code|verify your|password reset|reset your password|sign[- ]in (attempt|alert)|security alert|login alert|2fa)\b/i, "Sign-in or security notice"],
  [/^\s*(accepted|declined|tentative|canceled|cancelled|updated invitation|invitation)\s*:/i, "Calendar invitation or response"],
  [/\b(automatic reply|auto[- ]?reply|out of (the )?office|ooo)\b/i, "Automatic reply"],
  [/\b(undeliverable|delivery (status )?notification|delivery has failed|mail delivery failed|returned mail)\b/i, "Bounce message"],
  [/^\s*read\s*:/i, "Read receipt"],
  [/\b(shared (a|the) (file|folder|document)|has shared|mentioned you|commented on|invited you to)\b/i, "Notification"],
] as const;

const AUTOMATED_LOCAL =
  /^(no-?reply|do-?not-?reply|donotreply|noreply[-.\w]*|notifications?|notify|alerts?|mailer-daemon|postmaster|bounces?|newsletters?|news|digest|marketing|promotions?|offers|updates|billing|invoices?|receipts?|accounts?|calendar|system|automated|auto|admin|support|help|hello|team|info|sales|service)([-+.].*)?$/i;

/** Job portals that send applications by email, often with the resume attached. */
const PORTALS: [RegExp, Verdict["source"]][] = [
  [/(^|\.)linkedin\.com$/i, "linkedin"],
  [/(^|\.)(naukri|naukrigulf|indeed|indeedemail|foundit|monsterindia|monster|shine|instahyre|iimjobs|hirist|apna|workindia|internshala|cutshort|wellfound|angel|glassdoor|timesjobs|freshersworld|updazz|hirect|quikr)\.(com|co|in|co\.in|net)$/i, "job_portal"],
];

const domainOf = (addr: string | null | undefined) => (addr?.split("@")[1] ?? "").toLowerCase().trim();
const localOf = (addr: string | null | undefined) => (addr?.split("@")[0] ?? "").toLowerCase().trim();

/** "linkedin" or "job_portal" when the address belongs to a job site. */
export function portalSource(address: string | null | undefined): Verdict["source"] | null {
  const d = domainOf(address);
  if (!d) return null;
  for (const [re, src] of PORTALS) if (re.test(d)) return src;
  return null;
}

function header(m: MailForClassify, name: string) {
  return m.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? null;
}

/** Bulk or machine-sent mail, from the message headers. */
function automatedHeader(m: MailForClassify): string | null {
  const auto = header(m, "Auto-Submitted");
  if (auto && auto.toLowerCase() !== "no") return "Sent automatically";
  const prec = header(m, "Precedence")?.toLowerCase();
  if (prec && /bulk|list|junk/.test(prec)) return "Bulk mail";
  if (header(m, "List-Unsubscribe") || header(m, "List-Id")) return "Mailing list or newsletter";
  if (header(m, "X-Autoreply") || header(m, "X-Autorespond")) return "Automatic reply";
  return null;
}

type Att = { name: string; size: number; isInline?: boolean };
export function resumeAttachments<A extends Att>(m: { attachments?: A[] | null }): A[] {
  return (m.attachments ?? []).filter((a) => {
    if (a.isInline) return false;
    if (!RESUME_EXT.test(a.name)) return false;
    if (a.size < 1_000 || a.size > 10 * 1024 * 1024) return false;
    if (NOT_RESUME_NAME.test(a.name)) return false;
    // Pictures count only when named as a resume (not signatures or logos).
    if (!DOC_EXT.test(a.name) && !/\.txt$/i.test(a.name)) return RESUME_NAME.test(a.name);
    return true;
  });
}

export function classifyEmail(m: MailForClassify): Verdict {
  const subject = (m.subject ?? "").trim();
  const body = (m.body ?? "").slice(0, 3000);
  const from = m.fromAddress?.toLowerCase().trim() ?? "";
  const mailbox = m.mailbox.toLowerCase().trim();
  const resumes = resumeAttachments(m).map((a) => a.name);
  const strongResume = resumes.some((n) => RESUME_NAME.test(n));
  const applyText = SUBJECT_APPLY.test(subject) || APPLY_WORDS.test(body);
  const out = (decision: Verdict["decision"], reason: string, extra: Partial<Verdict> = {}): Verdict => ({
    decision,
    reason,
    source: "outlook",
    senderIsApplicant: true,
    resumes,
    ...extra,
  });

  if (!from) return out("skip", "No sender address");
  if (from === mailbox) return out("skip", "Sent from the recruiting mailbox itself");

  // Job portals and LinkedIn: an application only when a resume is attached.
  const portal = portalSource(from);
  if (portal) {
    if (resumes.length && (applyText || strongResume)) {
      return out("application", portal === "linkedin" ? "Application forwarded by LinkedIn" : "Application forwarded by a job portal", { source: portal, senderIsApplicant: false });
    }
    return out("skip", portal === "linkedin" ? "LinkedIn notification" : "Job portal notification", { source: portal });
  }

  for (const [re, why] of NOISE_SUBJECT) if (re.test(subject)) return out("skip", why);

  const autoWhy = automatedHeader(m);
  if (autoWhy) return out("skip", autoWhy);
  if (AUTOMATED_LOCAL.test(localOf(from)) && !strongResume) return out("skip", "Sent from an automated or shared address");

  // Colleagues: only a forwarded resume counts (a referral).
  const internal = domainOf(from) === domainOf(mailbox) && !/^(gmail|outlook|hotmail|yahoo|live|icloud|rediffmail)\./.test(domainOf(mailbox));
  if (internal) {
    if (resumes.length && (strongResume || applyText)) return out("application", "Resume forwarded by a colleague", { senderIsApplicant: false });
    return out("skip", "Internal email");
  }

  if (REPLY.test(subject)) {
    if (resumes.length) return out("application", "Reply with a resume attached");
    return out("skip", "Reply in an existing conversation");
  }
  if (FORWARD.test(subject)) {
    if (resumes.length && (strongResume || applyText)) return out("application", "Forwarded resume", { senderIsApplicant: false });
    return out("skip", "Forwarded email without a resume");
  }

  if (resumes.length) {
    if (strongResume) return out("application", "Resume attached");
    if (applyText || m.namesVacancy) return out("application", "Application with an attached document");
    return out("unsure", "Has a document attached, but does not say it is an application");
  }

  // No resume attached.
  if (m.namesVacancy && applyText) return out("application", "Applies for an open vacancy (no resume attached)");
  if (SUBJECT_APPLY.test(subject) && /\b(apply|applying|application|resume|cv|bio-?data|candidature)\b/i.test(subject)) {
    return out("application", "Subject says it is an application (no resume attached)");
  }
  if (APPLY_WORDS.test(body) && m.inference !== "other") return out("unsure", "Mentions applying, but has no resume attached");
  return out("skip", "Not a job application");
}
