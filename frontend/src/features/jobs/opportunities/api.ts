// SPDX-License-Identifier: AGPL-3.0-or-later
// File: frontend/src/features/jobs/opportunities/api.ts

import { api } from "@/api/client";
import type { PaginatedResponse } from "@/types/pagination";

import type {
  CreateFields,
  ListParams,
  Opportunity,
  OpportunityEvent,
  OpportunityFields,
} from "./types";

const collection = "/v1/jobs/opportunities/";
const detail = (id: string) => `${collection}${encodeURIComponent(id)}/`;

export async function listOpportunities(
  params: ListParams,
  signal: AbortSignal,
) {
  return (
    await api.get<PaginatedResponse<Opportunity>>(collection, {
      params,
      signal,
    })
  ).data;
}

export async function getOpportunity(id: string, signal: AbortSignal) {
  return (await api.get<Opportunity>(detail(id), { signal })).data;
}

export async function getEvents(id: string, page: number, signal: AbortSignal) {
  return (
    await api.get<PaginatedResponse<OpportunityEvent>>(`${detail(id)}events/`, {
      params: { page, page_size: 10 },
      signal,
    })
  ).data;
}

export type WriteOpportunity =
  | { action: "create"; fields: CreateFields }
  | { action: "edit"; id: string; fields: Partial<OpportunityFields> }
  | { action: "archive" | "restore"; id: string };

export async function writeOpportunity(
  command: WriteOpportunity,
  signal: AbortSignal,
) {
  switch (command.action) {
    case "create":
      return (
        await api.post<Opportunity>(collection, command.fields, { signal })
      ).data;
    case "edit":
      return (
        await api.patch<Opportunity>(detail(command.id), command.fields, {
          signal,
        })
      ).data;
    default:
      return (
        await api.post<Opportunity>(
          `${detail(command.id)}${command.action}/`,
          {},
          { signal },
        )
      ).data;
  }
}

export async function deleteOpportunity(id: string, signal: AbortSignal) {
  await api.delete(detail(id), { signal });
}
