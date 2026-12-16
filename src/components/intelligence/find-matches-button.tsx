"use client";

import { findMatchesForJob, matchCandidateToOpenJobs } from "@/app/(app)/candidates/intelligence-actions";
import { RunButton } from "./run-button";

export function FindMatchesButton({ jobId, candidateId, again }: { jobId?: string; candidateId?: string; again?: boolean }) {
  return (
    <RunButton
      action={() => (jobId ? findMatchesForJob(jobId) : matchCandidateToOpenJobs(candidateId!))}
      label={jobId ? (again ? "Search the talent pool again" : "Search the talent pool") : again ? "Check open vacancies again" : "Check against open vacancies"}
      pendingLabel="Comparing… this can take a minute"
      describe={(o) => `${o.reviewed ?? 0} compared${o.method === "rules" ? " with keyword rules (AI off)" : " by AI"}.`}
    />
  );
}
