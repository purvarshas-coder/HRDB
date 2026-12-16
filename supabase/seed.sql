-- =============================================================================
-- Sample data for trying out Phase 1. Safe to skip in production.
-- All people and companies below are fictional. No resume files are seeded;
-- upload real or test files from the candidate page.
-- =============================================================================

insert into public.jobs (
  id, title, department, hiring_manager, openings, location, work_arrangement, employment_type,
  experience_min, experience_max, salary_min, salary_max, salary_currency, salary_unit,
  summary, responsibilities, qualifications, mandatory_requirements, preferred_skills,
  notice_period_preference, target_joining_date, status, owner_id, created_by
) values
(
  '11111111-0000-4000-8000-000000000001',
  'Chartered Accountant', 'Accounts & Finance', 'Head of Accounts', 1, 'Chennai', 'onsite', 'full_time',
  3, 5, 8, 12, 'INR', 'LPA',
  'Own month-end close, statutory compliance and audit support for the accounting team.',
  E'Month-end and year-end closing\nGST and TDS compliance\nCoordinate statutory and internal audits\nPrepare MIS reports for management',
  'Chartered Accountant (ICAI)',
  E'CA qualified\n3+ years post-qualification experience\nHands-on GST and TDS filing',
  E'Tally / SAP experience\nManufacturing or trading industry exposure',
  'Up to 30 days', current_date + 45, 'open', null, null
),
(
  '11111111-0000-4000-8000-000000000002',
  'HR Executive', 'Human Resources', 'HR Manager', 2, 'Chennai', 'hybrid', 'full_time',
  1, 3, 3.5, 5, 'INR', 'LPA',
  'Support recruitment coordination, onboarding and employee records.',
  E'Coordinate interviews\nRun onboarding and joining formalities\nMaintain employee records',
  'Graduate; MBA (HR) preferred',
  E'1+ year in an HR or recruitment role\nGood written and spoken English and Tamil',
  E'Experience with HRMS tools',
  'Immediate to 15 days', current_date + 30, 'open', null, null
),
(
  '11111111-0000-4000-8000-000000000003',
  'Sales Manager - South', 'Sales', 'Director of Sales', 1, 'Bengaluru', 'onsite', 'full_time',
  6, 10, null, null, 'INR', 'LPA',
  'Grow B2B accounts across South India. Salary to be confirmed by the owner before publishing.',
  null, null,
  E'6+ years B2B sales\nTeam handling experience',
  null,
  null, null, 'draft', null, null
);

insert into public.candidates (
  id, full_name, email, phone, location, current_title, current_employer, total_experience_years,
  skills, education, department, job_family, current_ctc, expected_ctc, ctc_source,
  notice_period_days, notice_source, source, consent_status, created_by
) values
('22222222-0000-4000-8000-000000000001', 'Priya Raman', 'priya.raman@example.com', '+91 90000 00001', 'Chennai',
 'Senior Accountant', 'Example Traders Pvt Ltd', 4, array['GST', 'TDS', 'Tally', 'Audit'], 'CA (ICAI)', 'Accounts & Finance', 'Accounting',
 7.5, 10, 'candidate_confirmed', 30, 'candidate_confirmed', 'linkedin', 'granted', null),
('22222222-0000-4000-8000-000000000002', 'Arjun Krishnan', 'arjun.k@example.com', '+91 90000 00002', 'Chennai',
 'Audit Associate', 'Sample & Co. Chartered Accountants', 3, array['Statutory audit', 'Ind AS', 'Excel'], 'CA (ICAI)', 'Accounts & Finance', 'Accounting',
 null, 9, 'resume_extracted', null, 'unknown', 'outlook', 'unknown', null),
('22222222-0000-4000-8000-000000000003', 'Meena Subramanian', 'meena.s@example.com', '+91 90000 00003', 'Coimbatore',
 'Finance Executive', 'Demo Manufacturing Ltd', 5, array['SAP FICO', 'MIS', 'GST'], 'CA Inter, B.Com', 'Accounts & Finance', 'Accounting',
 6, 8, 'recruiter_entered', 60, 'recruiter_entered', 'careers_page', 'granted', null),
('22222222-0000-4000-8000-000000000004', 'Karthik Ravi', 'karthik.ravi@example.com', '+91 90000 00004', 'Chennai',
 'HR Coordinator', 'Example Services', 2, array['Recruitment', 'Onboarding', 'Excel'], 'MBA (HR)', 'Human Resources', 'HR',
 3.2, 4.5, 'candidate_confirmed', 15, 'candidate_confirmed', 'whatsapp', 'granted', null),
('22222222-0000-4000-8000-000000000005', 'Divya Natarajan', 'divya.n@example.com', null, 'Chennai',
 'HR Intern', 'Sample Startup', 0.5, array['Sourcing', 'Communication'], 'BBA', 'Human Resources', 'HR',
 null, null, 'unknown', null, 'unknown', 'manual', 'unknown', null),
('22222222-0000-4000-8000-000000000006', 'Suresh Babu', 'suresh.babu@example.com', '+91 90000 00006', 'Bengaluru',
 'Area Sales Manager', 'Demo Distributors', 8, array['B2B sales', 'Key accounts', 'Team management'], 'MBA (Marketing)', 'Sales', 'Sales',
 14, 18, 'resume_extracted', 90, 'resume_extracted', 'referral', 'granted', null);

insert into public.applications (id, candidate_id, job_id, source, stage, stage_reason, applied_at) values
('33333333-0000-4000-8000-000000000001', '22222222-0000-4000-8000-000000000001', '11111111-0000-4000-8000-000000000001', 'linkedin', 'shortlisted', null, now() - interval '6 days'),
('33333333-0000-4000-8000-000000000002', '22222222-0000-4000-8000-000000000002', '11111111-0000-4000-8000-000000000001', 'outlook', 'new', null, now() - interval '1 day'),
('33333333-0000-4000-8000-000000000003', '22222222-0000-4000-8000-000000000003', '11111111-0000-4000-8000-000000000001', 'careers_page', 'contacting', null, now() - interval '4 days'),
('33333333-0000-4000-8000-000000000004', '22222222-0000-4000-8000-000000000004', '11111111-0000-4000-8000-000000000002', 'whatsapp', 'interview_scheduled', null, now() - interval '8 days'),
('33333333-0000-4000-8000-000000000005', '22222222-0000-4000-8000-000000000005', '11111111-0000-4000-8000-000000000002', 'manual', 'on_hold', 'Less than 1 year of experience; revisit for junior role', now() - interval '3 days');

insert into public.tasks (title, reason, owner_id, job_id, candidate_id, application_id, priority, due_date, status, trigger, created_by) values
('Review new application: Arjun Krishnan', 'New application for Chartered Accountant arrived yesterday and has not been reviewed.',
 null, '11111111-0000-4000-8000-000000000001', '22222222-0000-4000-8000-000000000002', '33333333-0000-4000-8000-000000000002', 'high', current_date, 'open', 'new_application', null),
('Follow up with Meena Subramanian', 'Outreach sent 3 days ago with no reply yet.',
 null, '11111111-0000-4000-8000-000000000001', '22222222-0000-4000-8000-000000000003', '33333333-0000-4000-8000-000000000003', 'medium', current_date - 1, 'open', 'follow_up_due', null),
('Confirm interview with Karthik Ravi', 'Interview is scheduled; confirm time with the candidate and hiring manager.',
 null, '11111111-0000-4000-8000-000000000002', '22222222-0000-4000-8000-000000000004', '33333333-0000-4000-8000-000000000004', 'high', current_date, 'open', 'interview_upcoming', null),
('Confirm salary range for Sales Manager - South', 'The requirement has no salary range; it must be confirmed before the job is published.',
 null, '11111111-0000-4000-8000-000000000003', null, null, 'medium', current_date + 2, 'open', 'missing_job_detail', null);
