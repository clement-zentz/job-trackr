// SPDX-License-Identifier: AGPL-3.0-or-later
// File: frontend/src/features/jobs/opportunities/components/OpportunityRecord.tsx

import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { httpStatus } from "../presentation";
import { detailQuery, useRecordPending } from "../queries";
import type { Opportunity } from "../types";
import { RequestError } from "./RequestError";

export function OpportunityRecord({
  id,
  children,
}: {
  id: string;
  children: (item: Opportunity, pending: boolean) => ReactNode;
}) {
  const query = useQuery(detailQuery(id));
  const pending = useRecordPending(id);
  if (query.isPending) return <p role="status">Loading opportunity…</p>;
  const failure = query.isError && (
    <RequestError error={query.error} retry={() => void query.refetch()} />
  );
  if (!query.data || [401, 403, 404].includes(httpStatus(query.error) ?? 0)) {
    return failure;
  }
  return (
    <>
      {failure}
      {children(query.data, pending)}
    </>
  );
}
