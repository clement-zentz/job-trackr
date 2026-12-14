// SPDX-License-Identifier: AGPL-3.0-or-later
// File: frontend/src/features/jobs/opportunities/form.ts

import type { OpportunityFields } from "./types";

export const emptyFields: OpportunityFields = {
  title: "",
  employer_name: "",
  source: "",
  location: "",
  posting_url: "",
  work_mode: "",
  employment_terms: "",
  salary_text: "",
  notes: "",
  description: "",
  status: "SAVED",
  applied_on: null,
};

// Compare with the values the user started editing, even if a refetch has
// delivered a newer record. Never send a server-owned or untouched field.
export function changedFields(
  initial: OpportunityFields,
  draft: OpportunityFields,
) {
  const changes: Partial<OpportunityFields> = {};
  function compare<K extends keyof OpportunityFields>(key: K) {
    if (initial[key] !== draft[key]) changes[key] = draft[key];
  }
  for (const key of Object.keys(emptyFields) as (keyof OpportunityFields)[])
    compare(key);
  return changes;
}
