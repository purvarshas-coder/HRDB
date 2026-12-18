import type { JobStatus, PipelineStage, RecordSource, Role, TaskPriority } from "./constants";

export type Profile = {
  id: string;
  email: string | null;
  full_name: string | null;
  role: Role;
  is_active: boolean;
  created_at: string;
};

export type Job = {
  id: string;
  title: string;
  department: string | null;
  hiring_manager: string | null;
  openings: number;
  location: string | null;
  work_arrangement: "onsite" | "hybrid" | "remote" | null;
  employment_type: string;
  experience_min: number | null;
  experience_max: number | null;
  salary_min: number | null;
  salary_max: number | null;
  salary_currency: string;
  salary_unit: "LPA" | "annual" | "monthly";
  summary: string | null;
  responsibilities: string | null;
  qualifications: string | null;
  mandatory_requirements: string | null;
  preferred_skills: string | null;
  notice_period_preference: string | null;
  target_joining_date: string | null;
  screening_questions: string | null;
  interview_criteria: string | null;
  status: JobStatus;
  reference_code: string;
  requirement_text: string | null;
  intake_flags: IntakeFlag[];
  intake_method: "ai" | "rules" | null;
  owner_id: string | null;
  created_at: string;
  updated_at: string;
};

export type Candidate = {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  location: string | null;
  current_title: string | null;
  current_employer: string | null;
  total_experience_years: number | null;
  skills: string[];
  education: string | null;
  department: string | null;
  job_family: string | null;
  current_ctc: number | null;
  expected_ctc: number | null;
  ctc_currency: string;
  ctc_unit: "LPA" | "annual" | "monthly";
  ctc_source: string;
  notice_period_days: number | null;
  notice_source: string;
  available_from: string | null;
  source: RecordSource;
  source_detail: string | null;
  consent_status: string;
  legal_basis: string | null;
  retention_until: string | null;
  notes: string | null;
  contact_opt_out: boolean;
  opted_out_at: string | null;
  opt_out_reason: string | null;
  summary: string | null;
  work_history: WorkHistoryItem[];
  field_sources: Record<string, string>;
  created_at: string;
  updated_at: string;
};

export type WorkHistoryItem = {
  employer: string;
  title: string | null;
  start: string | null;
  end: string | null;
  description: string | null;
};

export type Application = {
  id: string;
  candidate_id: string;
  job_id: string;
  source: RecordSource;
  stage: PipelineStage;
  stage_reason: string | null;
  stage_changed_at: string;
  match_explanation: string | null;
  applied_at: string;
};

export type DocumentRow = {
  id: string;
  candidate_id: string;
  kind: string;
  storage_path: string;
  file_name: string;
  mime_type: string | null;
  size_bytes: number | null;
  version: number;
  source: RecordSource;
  parse_status: "not_started" | "processing" | "parsed" | "text_only" | "failed" | "unsupported";
  parse_error: string | null;
  parsed_data: { conflicts?: { field: string; current: unknown; resume: unknown }[]; note?: string } | null;
  parse_model: string | null;
  extracted_at: string | null;
  created_at: string;
};

export type MatchPoint = { point: string; evidence: string };
export type RequirementCheck = { requirement: string; status: "met" | "partly_met" | "not_met" | "unknown"; evidence: string };

export type CandidateJobMatch = {
  id: string;
  candidate_id: string;
  job_id: string;
  score: number;
  fit: "strong" | "good" | "partial" | "weak";
  summary: string;
  strengths: MatchPoint[];
  gaps: MatchPoint[];
  missing_information: string[];
  concerns: string[];
  requirement_checks: RequirementCheck[];
  method: "ai" | "rules";
  model: string | null;
  updated_at: string;
};

export type Task = {
  id: string;
  title: string;
  reason: string | null;
  owner_id: string | null;
  job_id: string | null;
  candidate_id: string | null;
  priority: TaskPriority;
  due_date: string | null;
  status: "open" | "in_progress" | "done" | "cancelled";
  trigger: string;
  notes: string | null;
  created_at: string;
};

export type IntakeFlag = { type: "missing" | "contradiction" | "ambiguity" | "removed" | "inferred"; field: string; message: string };

export type JobPosting = {
  id: string;
  job_id: string;
  channel: import("./constants").PostingChannel;
  platform_name: string | null;
  title: string;
  body: string;
  audience: string | null;
  duration_days: number | null;
  is_paid: boolean;
  estimated_cost: number | null;
  cost_currency: string;
  cost_notes: string | null;
  publish_method: "direct" | "manual";
  status: import("./constants").PostingStatus;
  approval_id: string | null;
  external_url: string | null;
  external_id: string | null;
  published_at: string | null;
  expires_at: string | null;
  last_error: string | null;
  generated_by: "ai" | "template" | "manual";
  model: string | null;
  updated_at: string;
};

export type InboundMessage = {
  id: string;
  provider: "outlook" | "careers_page" | "manual";
  /** Where the applicant came from (LinkedIn, Outlook, careers page, manual...). */
  source: RecordSource;
  /** Why the inbox filter took the email in. */
  intake_reason: string | null;
  /** False when a job portal or a colleague sent someone else's resume. */
  sender_is_applicant: boolean;
  external_id: string;
  internet_message_id: string | null;
  from_email: string | null;
  from_name: string | null;
  subject: string | null;
  body_preview: string | null;
  received_at: string;
  has_attachments: boolean;
  attachment_names: string[];
  job_id: string | null;
  job_match_reason: string | null;
  candidate_id: string | null;
  application_id: string | null;
  document_ids: string[];
  status: import("./constants").InboundStatus;
  status_note: string | null;
  processed_at: string | null;
  attempts: number;
};
