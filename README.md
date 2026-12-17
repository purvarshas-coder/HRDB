# Hiring Dashboard

A recruitment workspace for one business: vacancies, a searchable talent database with private resume storage, job pipelines, daily tasks, roles and an audit trail. It is being built in phases from the product brief: **Phase 1 (Foundation)**, **Phase 2 (Resume intelligence)** and **Phase 3 (Job & lead automation)** are in.

**Stack:** Next.js 16 (App Router, TypeScript, Tailwind CSS) on **Vercel**, and **Supabase** for sign-in, the Postgres database and file storage.

---

## What Phase 1 includes

| Area | What works now |
| --- | --- |
| Sign-in and roles | Email and password accounts. Four roles from the brief: **Owner**, **Recruiter**, **Approver**, **Viewer**. The first account becomes the Owner; later accounts start as Viewers until the Owner changes their role in Settings. |
| Access rules | Enforced in the database with row level security, not just hidden in the UI (see [Roles](#roles)). |
| Jobs / Vacancies | Create, edit, filter and search vacancies; status (draft, open, on hold, closed, filled); salary in LPA or other units; missing details (salary, location, experience…) are flagged instead of guessed. |
| Pipelines | Each vacancy has a board with the brief's stages (New → AI Review Ready → Shortlisted → … → Joined, plus On Hold / Rejected / Withdrawn). Moving to On Hold, Rejected or Withdrawn requires a reason. Every move is kept in a status history. |
| Talent Database | Add and edit candidates; filter by text, skill, location, experience, expected CTC and source. Salary and notice period carry a "where did this come from" label (from resume, candidate confirmed, …). Possible duplicates (same email or phone) are flagged before saving, never merged automatically. Consent status and a retention date (24 months by default) are stored for every profile. |
| Resumes | Upload PDF, Word, RTF, text or image files (max 10 MB) to a **private** storage bucket. New uploads become new versions; old versions are kept. Files open through short-lived signed links. |
| Today's Tasks | Tasks must link to a vacancy or candidate and can say why they exist; priority, due date, owner, reschedule, take, complete, reopen. |
| Incoming Leads | Applications awaiting first review, plus recently added candidates not linked to any vacancy. |
| Overview | The brief's overview cards: active vacancies, new applications, awaiting review, interviews, follow-ups due, offers awaiting approval, joining soon, talent pool growth, integration failures. |
| Analytics | Live counts by stage and by source. |
| Settings | Your name, team roles and activation (Owner), integration status, and the audit history (Owner and Approver). |
| Audit trail | Every insert, update and delete on the main records is written to an append-only audit log by the database itself. |

The database already holds the tables for later phases (interviews, offers, communications, approvals, integrations), with their access rules. For example, an offer cannot be marked released before an Owner or Approver has approved it, and approvers cannot approve their own requests.

### Interface

- **Light, dark and system themes**, switchable from the sidebar (remembered per browser).
- **Command palette:** press **Ctrl K** (⌘K on Mac) anywhere to search the talent pool or vacancies, jump to any page, or create a vacancy, candidate or task.
- **Overview:** greeting with today's workload, KPI cards with 30-day trends, applications per day, sources, hiring funnel with phase-to-phase conversion, and vacancy health (pipeline spread and age per vacancy).
- **Pipeline board:** drag candidates between stages (saved straight to the database, with the same permission checks), filter the board, hide empty stages, and see how long each candidate has been in a stage. On Hold, Rejected and Withdrawn still go through “Move…” so a reason is always recorded.
- **Jobs and Talent Database:** card or table view, sorting, status counts, quick source filters and advanced filters.
- **Candidate profile:** header with key facts and one-click Email, Call and WhatsApp (the WhatsApp button only opens a chat with the number; nothing is sent automatically).
- **Analytics:** weekly volume, stage and source breakdowns, source quality, paused and closed outcomes, and a per-vacancy table.
- Works on phones: the sidebar becomes a slide-out menu.

**Not in Phase 1 (on purpose):** LinkedIn, Outlook and WhatsApp are **not connected**. The Settings page shows them as "not connected" rather than pretending. Follow-ups, Interviews, Offers & Joining and Communications are placeholder pages that say which phase brings them.

---

## What Phase 2 adds: resume intelligence

| Area | What works now |
| --- | --- |
| Resume reading | Every uploaded resume (PDF, Word .docx, text, RTF, scanned PDF or photo) is read automatically. Claude fills the profile's empty fields: name, contacts, location, title, employer, experience, skills, education, work history, a short summary, and CTC / notice period **only if the resume states them**. Old `.doc` files can't be read; the page says so. |
| Source labels | Each value shows where it came from: *From resume*, *Inferred* (for example department or experience calculated from dates), *Recruiter entered*, *Candidate confirmed* or *Unknown*. Values a person typed are never overwritten: if the resume says something different, the file shows the difference with a **Use resume value** button. |
| Add from a resume | **Talent Database → Add candidate → Add from a resume**: upload the file, optionally pick a vacancy, and the profile is created and filled from it. |
| Duplicates | Checked whenever a candidate is added, edited or a resume is read: same email, same phone (last 10 digits), or a similar name with the same employer, location or several shared skills. Suggestions appear on the profile and under **Talent Database → Possible duplicates**, where a person picks which record to keep and, field by field, which value wins, or marks them as different people. Nothing is merged automatically; the removed record is kept as a snapshot in the merge history and the audit log. |
| Natural-language search | **Ask the talent pool**, e.g. *"Finance candidates in Chennai with around four years of experience and expected CTC below 8 LPA"*. The request is turned into the normal filters (keywords over profile and resume text, skill, location, experience, CTC, notice period), which stay visible and editable. |
| Matching | On a vacancy, **Search the talent pool** compares every stored candidate who is not already in the pipeline. A quick keyword and range check ranks everyone, then Claude reviews the best 10 against the mandatory and preferred criteria, experience, location and budget. Each suggestion shows a score, strengths, gaps, missing information, things to check and a requirement-by-requirement table with evidence. On a candidate, **Check against open vacancies** does the reverse. When a resume is read, applications in *New* move to *AI Review Ready* with a fresh match score. |
| Safeguards | Scores never reject or hide anyone; a person adds suggestions to the pipeline. Prompts tell the model not to record or use age, gender, marital status, religion, caste, nationality, health, photos or other protected characteristics. Candidates who withdrew consent or are past their retention date are left out of matching. |

### Turning on AI (Claude)

AI features need an Anthropic API key. Create one in the [Claude Console](https://platform.claude.com/) (**API keys**), then add it to Vercel under **Project → Settings → Environment Variables** as `ANTHROPIC_API_KEY` (mark it *Sensitive*) and redeploy. Optionally set `ANTHROPIC_MODEL` (default `claude-opus-5-5`).

**Without a key the app still works:** resumes are stored and read for text and contact details, search uses simple patterns for place, years, CTC and notice period plus keyword search over resume text, and matching uses the keyword and range check. **Settings & Integrations** shows whether AI is connected.

Resumes are sent to Anthropic's API for reading and matching. Mention this in the privacy notice you give candidates.

### Database update for Phase 2

Run [`supabase/migrations/20261217000000_phase2_resume_intelligence.sql`](supabase/migrations/20261217000000_phase2_resume_intelligence.sql) once in the Supabase SQL Editor (or `supabase db push`). Existing resumes can be read with the **Read resume** button next to each file.

## What Phase 3 adds: job and lead automation

| Area | What works now |
| --- | --- |
| Requirement intake | **Jobs → New vacancy → Describe it**: type the requirement the way you'd say it (*"CA in Chennai, 3–5 yrs, 8–12 LPA"*). It becomes a structured draft vacancy you review and edit before saving. Missing details (salary, location, experience, work arrangement, must-haves), contradictions and anything read from context rather than stated are flagged. **Salary and experience figures are checked in code against the typed text**: a number that isn't in the requirement is removed and flagged, never invented. The original text and flags are kept on the vacancy. Without AI, simple rules pick out title, experience, salary and location. |
| Talent pool first | The intake checks every usable stored profile before anything is advertised and shows likely fits. The vacancy's **Advertise** page starts with the full talent-pool search (Phase 2 matching) as step 1. |
| JD and posts | **Advertise → Draft the job description and posts** writes a role summary, responsibilities, suggested screening questions and a post for the **careers page**, **LinkedIn** and **job portals** (add more portals by name). Choose tone, length, whether to show salary, and a disclosure to include word for word. Posts use only the vacancy's facts; benefits and company claims are never added, and a check flags any pay figure in a post that is not on the vacancy. Each post has an editor with a live preview, audience, duration and cost fields. Without AI, posts are filled from a plain template. |
| Publishing rules | Enforced in the database, not only the screen: **paid** posts need an approved spend request; **free** posts can be published by the Owner, or by Recruiters once the Owner turns on *Pre-approve free job posts* in Settings; otherwise they need an approval. Changing a post's text, cost, duration or audience after approval was asked for sends it back to draft. URL, platform, time, status, expiry and errors are recorded, and every change is in the audit history. |
| Approvals | New **Approvals** page: Owners and Approvers see the exact post, platform, audience, duration and estimated cost, and approve or decline (declining needs a reason). Approvers cannot approve their own requests. |
| Careers page | Public, no sign-in: `/careers` lists published careers-page posts for open vacancies, `/careers/<reference>` shows the full post and an apply form (resume upload, consent, basic spam limits). Applications create or reuse the candidate (same email), link them to the vacancy, keep the resume in private storage and add a review task. Visitors only reach two narrow database functions, never the tables. |
| LinkedIn and portals | Guided manual posting: copy buttons, step-by-step instructions, then record the live link. LinkedIn job posting through its API needs LinkedIn partner approval, so it is not automated. |
| Incoming Leads | One inbox for **Outlook emails** and **careers-page applications**. Each lead is linked to a vacancy by its reference code (e.g. `J-7KQ3M`, shown on every vacancy and post) or an exact title match in the subject; when unclear it waits for a person to link it. Resume attachments are stored, read (Phase 2), checked for duplicates and matched; a communication record and a review task are added. Emails with no resume and no vacancy are left as *Needs review*. |

### Connecting Outlook (needs the client's Microsoft 365 administrator)

The app reads one recruiting mailbox through Microsoft Graph with the **Mail.Read** application permission. It never sends, moves or deletes mail.

1. In the client's [Microsoft Entra admin center](https://entra.microsoft.com) → **App registrations → New registration** (single tenant). Add the redirect URI (Web) `https://<your-app>/auth/microsoft/consent`.
2. **API permissions → Add → Microsoft Graph → Application permissions → Mail.Read**. **Certificates & secrets → New client secret.**
3. In Vercel add `MS_GRAPH_TENANT_ID`, `MS_GRAPH_CLIENT_ID`, `MS_GRAPH_CLIENT_SECRET` (Sensitive) and `OUTLOOK_MAILBOX` (e.g. `careers@company.com`), then redeploy.
4. The administrator approves access: **Settings & Integrations** shows an approval link to send them. They should also restrict the app to that one mailbox with [Exchange Online RBAC for Applications](https://learn.microsoft.com/exchange/permissions-exo/application-rbac).
5. Press **Test connection** in Settings. From then on the inbox is checked whenever someone opens **Incoming Leads** (or presses *Check inbox now*), a few messages at a time. Use a dedicated recruiting mailbox: every email with a resume attachment becomes a lead.

Until then Settings and Incoming Leads show Outlook as *not set up* or *waiting for admin approval*.

### Database update for Phase 3

Run [`supabase/migrations/20261218000000_phase3_job_lead_automation.sql`](supabase/migrations/20261218000000_phase3_job_lead_automation.sql) once (SQL Editor or `supabase db push`). Existing vacancies get a reference code. Then, as Owner, set the company name and careers intro under **Settings → Workspace and publishing**.

### Connecting LinkedIn (share job posts)

LinkedIn's self-serve developer products let one person connect **their own LinkedIn profile** and post on it. The dashboard uses that to share an approved job post, with a link card to the vacancy's careers page application form. *Take down* deletes the LinkedIn post again.

What LinkedIn does **not** allow without partner approval: creating LinkedIn **Jobs** listings (Job Posting API, ATS partners only) and posting **as the company page** (Community Management API, needs an application and review). Those stay guided manual steps on the Job posts page.

1. At [linkedin.com/developers](https://www.linkedin.com/developers/apps/new) create an app. It must be linked to the company's LinkedIn page, and a page admin confirms the link.
2. Under **Products**, add *Sign In with LinkedIn using OpenID Connect* and *Share on LinkedIn* (both are instant).
3. Under **Auth**, add the redirect URL `https://YOUR-APP/auth/linkedin/callback` (Settings shows the exact one).
4. In Vercel add `LINKEDIN_CLIENT_ID` and `LINKEDIN_CLIENT_SECRET` (server-only), then redeploy.
5. As Owner, open **Settings → LinkedIn → Connect LinkedIn** and sign in with the profile to post from.

The access token is encrypted (AES-256-GCM, key derived from the client secret, or `LINKEDIN_TOKEN_KEY` if set) before it is stored, and only Owners and Recruiters can use it. LinkedIn tokens last 60 days with no automatic refresh for self-serve apps, so the Owner reconnects about every two months; Settings shows the date. Paid promotion is never bought through this connection, and the usual approval rules apply before anything is shared. Turn open access off before connecting a real profile, or every visitor could post on it.

Database update: run [`supabase/migrations/20261219000000_linkedin_share.sql`](supabase/migrations/20261219000000_linkedin_share.sql) once.

---

## Set it up

You need: a free [Supabase](https://supabase.com) account, a free [Vercel](https://vercel.com) account, and this GitHub repository.

### 1. Create the Supabase project

1. In Supabase, click **New project**. Pick a region close to the users (for Chennai: **Mumbai, ap-south-1**). Save the database password somewhere safe.
2. When it is ready, open **SQL Editor → New query**, paste the whole of [`supabase/migrations/20261216000000_phase1_foundation.sql`](supabase/migrations/20261216000000_phase1_foundation.sql) and click **Run**. This creates the tables, access rules, audit trail and the private `candidate-documents` storage bucket.
3. Optional: to try it with sample data, run [`supabase/seed.sql`](supabase/seed.sql) the same way. It adds three fictional vacancies, six fictional candidates, five applications and four tasks. Skip this for the real client workspace, or delete the sample records later.

> Prefer the command line? With the [Supabase CLI](https://supabase.com/docs/guides/cli): `supabase link --project-ref <ref>` then `supabase db push` (add `--include-seed` for sample data).

### 2. Configure sign-in

In Supabase **Authentication → URL Configuration**:

- **Site URL:** your Vercel URL, for example `https://hiring-dashboard.vercel.app` (use `http://localhost:3000` until you deploy).
- **Redirect URLs:** add `https://<your-vercel-url>/auth/confirm` and `http://localhost:3000/auth/confirm`.

Then:

1. Open the deployed app (or run it locally) and **create the Owner account first**. The very first account automatically becomes the Owner.
2. Add the rest of the team: either ask them to sign up, or invite them from **Authentication → Users → Invite user**. They start as Viewers; set their role in the app under **Settings & Integrations → Team**.
3. Once everyone has an account, turn off public sign-ups in **Authentication → Sign In / Providers → Allow new users to sign up**, so only invited people can join.
4. Recommended: turn on multi-factor authentication and leave email confirmation on.

### 3. Run it on your computer (optional)

Requires Node.js 20 or newer.

```bash
npm install
cp .env.example .env.local   # then fill in the two values below
npm run dev                  # http://localhost:3000
```

The two values are in Supabase under **Project Settings → API Keys**:

| Variable | Where to find it |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Project URL, like `https://abcd1234.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | The **publishable** key (`sb_publishable_…`). Older projects can set `NEXT_PUBLIC_SUPABASE_ANON_KEY` to the legacy anon key instead. |

**Open access (temporary, no login page).** Set `DEMO_AUTO_SIGNIN_EMAIL` and `DEMO_AUTO_SIGNIN_PASSWORD` (server-only, not `NEXT_PUBLIC_`) to an existing account, and every visitor is signed in as that account automatically. Access rules still apply with that account's role, but anyone with the link can see and change data, so use it only with sample data. Delete both variables and redeploy to bring the sign-in page back.

Never put the **secret** / service-role key in this app: it is not needed, and every request runs with the signed-in user's permissions.

### 4. Deploy on Vercel

1. In Vercel, **Add New → Project** and import the `HRDB` GitHub repository. The framework is detected as Next.js; keep the defaults.
2. Under **Environment Variables**, add `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (and optionally `NEXT_PUBLIC_SITE_URL` set to the Vercel URL).
3. Click **Deploy**. Copy the URL Vercel gives you into the Supabase Site URL and Redirect URLs (step 2).

Every push to `main` then redeploys automatically, and pull requests get preview links.

### Local Supabase for development (optional)

With Docker and the Supabase CLI installed, `supabase start` runs the whole backend locally and applies the migration and seed automatically. It prints a local URL and publishable key for `.env.local`.

---

## Roles

| Role | Can do |
| --- | --- |
| **Owner / Super Admin** | Everything: all vacancies and candidates, team roles, vacancy assignment, deleting candidates, integrations, audit history. At least one active Owner is always kept. |
| **Recruiter / Hiring Manager** | Sees all vacancies and the whole talent database. Adds candidates, uploads resumes, creates vacancies. Moves candidates through the pipeline of vacancies they own or are assigned to. |
| **Approver** | Sees vacancies, candidates, documents and the audit history. Decides approvals and approves offers (the screens for these come in Phase 5). |
| **Viewer / Department Head** | Read-only, and only for vacancies the Owner assigns to them (and the candidates in those pipelines). No access to resume files. |

The Owner assigns people to a vacancy on the vacancy page (**Team** card).

---

## Project layout

```
src/
  app/
    (app)/            signed-in screens: overview, jobs, posts, approvals, candidates, leads, tasks, settings…
    careers/          public careers page and apply form (no sign-in)
    auth/             email confirmation, sign-out, Microsoft admin-consent return
    documents/[id]/   opens a stored file through a signed link
    login/            sign in / create account
  components/         layout, sidebar and shared UI
  lib/                Supabase clients, auth helpers, constants, formatting
  proxy.ts            keeps the session fresh and redirects signed-out visitors
supabase/
  migrations/         database schema, access rules, audit trail, storage
  seed.sql            fictional sample data
```

Useful commands: `npm run dev`, `npm run build`, `npm run lint`, `npm run typecheck`.

---

## Next phases

1. **Foundation** (done)
2. **Resume intelligence** (done): resume parsing, natural-language talent search, duplicate review and merge, matching with explanations.
3. **Job and lead automation** (this release): requirement intake, AI job descriptions and post previews, approval-gated publishing, careers page, Outlook and careers lead capture. Still to come: a ChatGPT intake endpoint, and LinkedIn API posting once partner access exists.
4. **Daily operations:** automatic tasks, follow-ups, Outlook email and calendar, WhatsApp Business, interviews and feedback.
5. **Offers and analytics:** offer templates and approvals, joining checklists, reports and exports.
6. **Optimisation:** advanced matching, configurable workflows, monitoring, more integrations.
