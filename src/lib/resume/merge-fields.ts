/** Fields a person can pick between when merging two records (must match merge_candidates()). */
export const MERGE_FIELDS = [
  "full_name", "email", "phone", "location", "current_title", "current_employer", "total_experience_years",
  "education", "department", "job_family", "summary", "current_ctc", "expected_ctc", "notice_period_days", "available_from",
] as const;

export const MERGE_FIELD_LABELS: Record<(typeof MERGE_FIELDS)[number], string> = {
  full_name: "Name", email: "Email", phone: "Phone", location: "Location", current_title: "Current title",
  current_employer: "Employer", total_experience_years: "Experience (years)", education: "Education",
  department: "Department", job_family: "Job family", summary: "Summary", current_ctc: "Current CTC",
  expected_ctc: "Expected CTC", notice_period_days: "Notice period (days)", available_from: "Available from",
};
