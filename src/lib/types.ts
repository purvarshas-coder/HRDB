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
