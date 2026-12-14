// SPDX-License-Identifier: AGPL-3.0-or-later
// File: frontend/src/features/jobs/opportunities/components/RequestError.tsx

import { errorMessage, secondary } from "../presentation";

export function RequestError({
  error,
  retry,
}: {
  error: unknown;
  retry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="space-y-3 rounded-lg bg-rose-50 p-4 text-sm text-rose-900"
    >
      <p>{errorMessage(error)}</p>
      {retry && (
        <button className={secondary} onClick={retry}>
          Try again
        </button>
      )}
    </div>
  );
}
