export const ROLES = ["owner", "recruiter", "approver", "viewer"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  owner: "Owner / Super Admin",
  recruiter: "Recruiter / Hiring Manager",
  approver: "Approver",
  viewer: "Viewer / Department Head",
};

export const PIPELINE_STAGES = [
  "new",
  "ai_review_ready",
  "shortlisted",
  "contacting",
  "interview_scheduled",
  "interview_completed",
  "selected",
  "offer_released",
  "offer_accepted",
  "joined",
  "on_hold",
  "rejected",
  "withdrawn",
] as const;
export type PipelineStage = (typeof PIPELINE_STAGES)[number];

export const STAGE_LABELS: Record<PipelineStage, string> = {
  new: "New",
  ai_review_ready: "AI Review Ready",
  shortlisted: "Shortlisted",
  contacting: "Contacting",
  interview_scheduled: "Interview Scheduled",
  interview_completed: "Interview Completed",
  selected: "Selected / Approval",
  offer_released: "Offer Released",
  offer_accepted: "Offer Accepted",
  joined: "Joined",
  on_hold: "On Hold",
  rejected: "Rejected",
  withdrawn: "Withdrawn",
};

/** Stages that close or pause an application and need a reason. */
export const REASON_STAGES: PipelineStage[] = ["on_hold", "rejected", "withdrawn"];
export const ACTIVE_STAGES = PIPELINE_STAGES.filter((s) => !REASON_STAGES.includes(s) && s !== "joined");

export const JOB_STATUSES = ["draft", "open", "on_hold", "closed", "filled"] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];
export const JOB_STATUS_LABELS: Record<JobStatus, string> = {
  draft: "Draft",
  open: "Open",
  on_hold: "On hold",
  closed: "Closed",
  filled: "Filled",
};

export const WORK_ARRANGEMENTS = { onsite: "On-site", hybrid: "Hybrid", remote: "Remote" } as const;
export const EMPLOYMENT_TYPES = {
  full_time: "Full-time",
  part_time: "Part-time",
  contract: "Contract",
  internship: "Internship",
  temporary: "Temporary",
} as const;
export const SALARY_UNITS = { LPA: "LPA (lakhs per annum)", annual: "Per year", monthly: "Per month" } as const;

export const RECORD_SOURCES = {
  manual: "Manual entry",
  careers_page: "Careers page",
  linkedin: "LinkedIn",
  outlook: "Outlook email",
  whatsapp: "WhatsApp",
  job_portal: "Job portal",
  referral: "Referral",
  chatgpt: "ChatGPT intake",
  other: "Other",
} as const;
export type RecordSource = keyof typeof RECORD_SOURCES;

export const VALUE_SOURCES = {
  unknown: "Unknown",
  resume_extracted: "From resume",
  candidate_confirmed: "Candidate confirmed",
  recruiter_entered: "Recruiter entered",
  inferred: "Inferred",
} as const;

export const CONSENT_STATUSES = { unknown: "Unknown", granted: "Granted", withdrawn: "Withdrawn" } as const;

export const TASK_PRIORITIES = { urgent: "Urgent", high: "High", medium: "Medium", low: "Low" } as const;
export type TaskPriority = keyof typeof TASK_PRIORITIES;
export const TASK_STATUSES = { open: "Open", in_progress: "In progress", done: "Done", cancelled: "Cancelled" } as const;

export const DOCUMENT_BUCKET = "candidate-documents";
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const ACCEPTED_UPLOAD_TYPES =
  ".pdf,.doc,.docx,.rtf,.txt,.png,.jpg,.jpeg,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export const POSTING_CHANNELS = {
  careers_page: "Company careers page",
  linkedin: "LinkedIn",
  job_portal: "Job portal",
} as const;
export type PostingChannel = keyof typeof POSTING_CHANNELS;

export const POSTING_STATUSES = {
  draft: "Draft",
  pending_approval: "Waiting for approval",
  approved: "Approved",
  published: "Published",
  unpublished: "Taken down",
  failed: "Failed",
} as const;
export type PostingStatus = keyof typeof POSTING_STATUSES;

export const INBOUND_STATUSES = {
  new: "New",
  processed: "Processed",
  needs_review: "Needs review",
  ignored: "Ignored",
  failed: "Failed",
} as const;
export type InboundStatus = keyof typeof INBOUND_STATUSES;

export const RECOMMENDATIONS: Record<string, { label: string; tone: "green" | "amber" | "red" | "slate" }> = {
  strong_yes: { label: "Strong yes", tone: "green" },
  yes: { label: "Yes", tone: "green" },
  undecided: { label: "Undecided", tone: "amber" },
  no: { label: "No", tone: "red" },
  strong_no: { label: "Strong no", tone: "red" },
};

/** Default scorecard when a vacancy has no interview criteria. Job-related only. */
export const DEFAULT_CRITERIA = ["Role-specific knowledge and skills", "Relevant experience", "Problem solving", "Communication"];
