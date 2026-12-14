// SPDX-License-Identifier: AGPL-3.0-or-later
// File: frontend/src/features/jobs/opportunities/components/StatusBadge.tsx

import { type Status, statusLabels } from "../types";

const colors: Record<Status, string> = {
  SAVED: "bg-slate-100 text-slate-700",
  APPLIED: "bg-blue-50 text-blue-800",
  INTERVIEWING: "bg-violet-50 text-violet-800",
  OFFER: "bg-amber-50 text-amber-900",
  ACCEPTED: "bg-emerald-50 text-emerald-800",
  REJECTED: "bg-rose-50 text-rose-800",
  WITHDRAWN: "bg-stone-100 text-stone-700",
};

export function StatusBadge({ status }: { status: Status }) {
  return (
    <span
      className={`inline-flex w-fit items-center gap-2 rounded-full px-2.5 py-1 text-xs font-semibold ${colors[status]}`}
    >
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      {statusLabels[status]}
    </span>
  );
}
