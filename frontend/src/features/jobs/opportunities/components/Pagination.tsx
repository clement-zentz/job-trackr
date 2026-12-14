// SPDX-License-Identifier: AGPL-3.0-or-later
// File: frontend/src/features/jobs/opportunities/components/Pagination.tsx

import { secondary } from "../presentation";

interface Props {
  page: number;
  previous: string | null;
  next: string | null;
  onPage: (page: number) => void;
  label: string;
}

export function Pagination({ page, previous, next, onPage, label }: Props) {
  if (!previous && !next) return null;
  return (
    <nav
      aria-label={label}
      className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-4 py-3"
    >
      <button
        className={secondary}
        disabled={!previous}
        onClick={() => onPage(page - 1)}
      >
        Previous
      </button>
      <span className="text-sm text-slate-600">Page {page}</span>
      <button
        className={secondary}
        disabled={!next}
        onClick={() => onPage(page + 1)}
      >
        Next
      </button>
    </nav>
  );
}
