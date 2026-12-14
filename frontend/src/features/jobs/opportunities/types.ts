// SPDX-License-Identifier: AGPL-3.0-or-later
// File: frontend/src/features/jobs/opportunities/types.ts

export const statusLabels = {
  SAVED: "Saved",
  APPLIED: "Applied",
  INTERVIEWING: "Interviewing",
  OFFER: "Offer",
  ACCEPTED: "Accepted",
  REJECTED: "Rejected",
  WITHDRAWN: "Withdrawn",
} as const;

export type Status = keyof typeof statusLabels;
export const workModes = {
  ONSITE: "On-site",
  HYBRID: "Hybrid",
  REMOTE: "Remote",
} as const;

export interface OpportunityFields {
  title: string;
  employer_name: string;
  source: string;
  location: string;
  posting_url: string;
  work_mode: keyof typeof workModes | "";
  employment_terms: string;
  salary_text: string;
  notes: string;
  description: string;
  status: Status;
  applied_on: string | null;
}

export interface Opportunity extends OpportunityFields {
  id: string;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

export type CreateFields = Pick<OpportunityFields, "title"> &
  Partial<OpportunityFields>;
export type OpportunityEvent = { recorded_at: string } & (
  | { event_type: "CREATED"; previous_status: null; new_status: Status }
  | {
      event_type: "STATUS_CHANGED";
      previous_status: Status;
      new_status: Status;
    }
  | {
      event_type: "ARCHIVED" | "UNARCHIVED";
      previous_status: null;
      new_status: null;
    }
);

export interface ListParams {
  page: number;
  archived: boolean;
  status?: Status;
  search?: string;
  ordering: "updated_at" | "-updated_at";
}
