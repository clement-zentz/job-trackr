// SPDX-License-Identifier: AGPL-3.0-or-later
// File: frontend/src/features/jobs/opportunities/components/History.tsx

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { panel, timestamp } from "../presentation";
import { eventsQuery } from "../queries";
import { type OpportunityEvent, statusLabels } from "../types";
import { Pagination } from "./Pagination";
import { RequestError } from "./RequestError";

function describeEvent(event: OpportunityEvent) {
  switch (event.event_type) {
    case "CREATED":
      return `Created as ${statusLabels[event.new_status]}`;
    case "STATUS_CHANGED":
      return `${statusLabels[event.previous_status]} → ${statusLabels[event.new_status]}`;
    case "ARCHIVED":
      return "Archived opportunity";
    case "UNARCHIVED":
      return "Restored to active opportunities";
  }
}

export function History({ id }: { id: string }) {
  const [page, setPage] = useState(1);
  const query = useQuery(eventsQuery(id, page));
  return (
    <section aria-labelledby="history-heading" className={panel}>
      <div className="p-5">
        <h2 id="history-heading" className="text-lg font-semibold">
          Lifecycle history
        </h2>
        <p className="mt-1 text-sm text-slate-600">
          When changes were recorded in JobTrackr, newest first.
        </p>
      </div>
      {query.isPending ? (
        <p role="status" className="px-5 pb-5">
          Loading history…
        </p>
      ) : query.isError ? (
        <RequestError error={query.error} retry={() => void query.refetch()} />
      ) : (
        <>
          <ol className="mx-5 mb-5 space-y-4 border-l-2 border-teal-100 pl-5">
            {query.data.results.map((event, index) => (
              <li key={index} className="relative">
                <span
                  aria-hidden="true"
                  className="absolute top-1.5 left-[-1.65rem] size-2.5 rounded-full border-2 border-white bg-teal-700"
                />
                <p className="text-sm font-semibold">{describeEvent(event)}</p>
                <time
                  className="text-xs text-slate-600"
                  dateTime={event.recorded_at}
                >
                  {timestamp(event.recorded_at)}
                </time>
              </li>
            ))}
          </ol>
          <Pagination
            label="History pages"
            page={page}
            next={query.data.next}
            previous={query.data.previous}
            onPage={setPage}
          />
        </>
      )}
    </section>
  );
}
