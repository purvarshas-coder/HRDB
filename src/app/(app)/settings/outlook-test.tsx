"use client";

import { RunButton } from "@/components/intelligence/run-button";
import { testOutlookConnection } from "../leads/actions";

export function OutlookTestButton() {
  return <RunButton action={testOutlookConnection} label="Test connection" pendingLabel="Checking…" />;
}
