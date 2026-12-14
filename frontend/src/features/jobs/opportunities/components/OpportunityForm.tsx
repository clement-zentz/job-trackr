// SPDX-License-Identifier: AGPL-3.0-or-later
// File: frontend/src/features/jobs/opportunities/components/OpportunityForm.tsx

import { useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";

import { InputField, SelectField, TextareaField } from "@/components/form";

import { changedFields, emptyFields } from "../form";
import {
  errorMessage,
  httpStatus,
  linkStyle,
  listPath,
  postingLink,
  primary,
  secondary,
  validationErrors,
} from "../presentation";
import { SessionCheckError, useWriteOpportunity } from "../queries";
import {
  type Opportunity,
  type OpportunityFields,
  statusLabels,
  workModes,
} from "../types";

type Props = (
  | { mode: "create"; item?: undefined; pending?: false }
  | { mode: "details" | "progress"; item: Opportunity; pending: boolean }
) & {
  onCancel: () => void;
  onSaved: (item: Opportunity) => void;
};

const statusOptions = Object.entries(statusLabels).map(([value, label]) => ({
  value,
  label,
}));
const modeOptions = Object.entries(workModes).map(([value, label]) => ({
  value,
  label,
}));
const otherInputs = [
  ["source", "Source"],
  ["location", "Location"],
  ["employment_terms", "Employment terms"],
  ["salary_text", "Salary"],
] as const;

export function OpportunityForm({
  mode,
  item,
  pending,
  onSaved,
  onCancel,
}: Props) {
  const [initial] = useState<OpportunityFields>(() => item ?? emptyFields);
  const [draft, setDraft] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const form = useRef<HTMLFormElement>(null);
  const focusInvalid = useRef(false);
  const write = useWriteOpportunity(item?.id);
  const busy = pending || write.isPending;
  const creating = mode === "create";
  const failureStatus = httpStatus(write.error);

  function reportErrors(messages: Record<string, string>) {
    focusInvalid.current = true;
    setErrors(messages);
  }

  // Reveal and focus errors on submission, never while correcting a field.
  useLayoutEffect(() => {
    if (!focusInvalid.current || busy) return;
    focusInvalid.current = false;
    const invalid = form.current?.querySelector<HTMLElement>(
      '[aria-invalid="true"]',
    );
    const section = form.current?.querySelector("details");
    if (section?.querySelector('[aria-invalid="true"]')) section.open = true;
    invalid?.focus();
  }, [errors, busy]);

  function change<K extends keyof OpportunityFields>(
    key: K,
    value: OpportunityFields[K],
  ) {
    setDraft((old) => ({ ...old, [key]: value }));
    if (errors[key]) {
      const remaining = { ...errors };
      delete remaining[key];
      setErrors(remaining);
      if (!Object.keys(remaining).length && failureStatus === 400)
        write.reset();
    }
  }
  const changes = changedFields(initial, {
    ...draft,
    applied_on: draft.status === "SAVED" ? null : draft.applied_on,
  });
  const canSave = creating || Object.keys(changes).length > 0;
  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy || !canSave) return;
    const invalid: Record<string, string> = {};
    if (!draft.title.trim()) invalid.title = "Enter a title.";
    if (
      (creating || changes.posting_url !== undefined) &&
      draft.posting_url.trim() &&
      !postingLink(draft.posting_url.trim())
    ) {
      invalid.posting_url =
        "Enter an absolute http:// or https:// URL with a host.";
    }
    if (Object.keys(invalid).length) {
      reportErrors({ ...errors, ...invalid });
      return;
    }
    const callbacks = {
      onSuccess: onSaved,
      onError: (error: Error) => reportErrors(validationErrors(error)),
    };
    if (creating) {
      setErrors({});
      write.mutate(
        { action: "create", fields: { ...changes, title: draft.title.trim() } },
        callbacks,
      );
      return;
    }
    const clearDate =
      changes.status === "SAVED" && (initial.applied_on || item.applied_on);
    if (
      clearDate &&
      !window.confirm(
        "Move this opportunity to Saved and clear its application date? A saved lead cannot have an application date.",
      )
    )
      return;
    setErrors({});
    write.mutate(
      {
        action: "edit",
        id: item.id,
        fields: clearDate ? { ...changes, applied_on: null } : changes,
      },
      callbacks,
    );
  }

  return (
    <form ref={form} onSubmit={submit} className="space-y-5">
      <fieldset disabled={busy} className="space-y-5">
        {mode !== "progress" && (
          <div className="grid gap-4 sm:grid-cols-2">
            <InputField
              id="title"
              label="Opportunity title"
              value={draft.title}
              required
              placeholder="e.g. Product designer"
              error={errors.title}
              onChange={(value) => change("title", value)}
            />
            <InputField
              id="employer_name"
              label="Employer (optional)"
              value={draft.employer_name}
              error={errors.employer_name}
              onChange={(value) => change("employer_name", value)}
            />
          </div>
        )}
        {mode !== "details" && (
          <div className="grid items-start gap-4 sm:grid-cols-2">
            <SelectField
              id="status"
              label="Recruitment status"
              value={draft.status}
              options={statusOptions}
              error={errors.status}
              onChange={(value) =>
                change("status", value as OpportunityFields["status"])
              }
            />
            {draft.status !== "SAVED" && (
              <InputField
                id="applied_on"
                type="date"
                label="Application date (optional)"
                value={draft.applied_on ?? ""}
                error={errors.applied_on}
                onChange={(value) => change("applied_on", value || null)}
              />
            )}
            {draft.status === "SAVED" && errors.applied_on && (
              <p className="text-sm text-rose-800">{errors.applied_on}</p>
            )}
          </div>
        )}
        {mode !== "progress" && (
          <details
            className="rounded-lg border border-slate-200"
            open={mode === "details"}
            onInvalid={(event) => {
              event.currentTarget.open = true;
            }}
          >
            <summary className="cursor-pointer rounded-lg bg-slate-50 px-4 py-3 text-sm font-semibold">
              <span>Role details and notes</span>{" "}
              <span className="font-normal text-slate-600">(optional)</span>
            </summary>
            <div className="grid gap-4 p-4 sm:grid-cols-2">
              <InputField
                id="posting_url"
                label="Posting URL"
                type="url"
                value={draft.posting_url}
                error={errors.posting_url}
                onChange={(value) => change("posting_url", value)}
              />
              {otherInputs.map(([key, label]) => (
                <InputField
                  key={key}
                  id={key}
                  label={label}
                  value={draft[key]}
                  error={errors[key]}
                  onChange={(value) => change(key, value)}
                />
              ))}
              <SelectField
                id="work_mode"
                label="Work mode"
                value={draft.work_mode}
                placeholder="Unspecified"
                options={modeOptions}
                error={errors.work_mode}
                onChange={(value) =>
                  change("work_mode", value as OpportunityFields["work_mode"])
                }
              />
              <div className="space-y-4 border-t border-slate-200 pt-4 sm:col-span-2">
                <TextareaField
                  id="description"
                  label="Role description"
                  value={draft.description}
                  error={errors.description}
                  onChange={(value) => change("description", value)}
                />
                <TextareaField
                  id="notes"
                  label="Personal notes"
                  value={draft.notes}
                  error={errors.notes}
                  onChange={(value) => change("notes", value)}
                />
              </div>
            </div>
          </details>
        )}
      </fieldset>
      {(write.isError || Object.keys(errors).length > 0) && (
        <div
          role="alert"
          className="rounded-lg bg-rose-50 p-3 text-sm text-rose-900"
        >
          {write.error instanceof SessionCheckError
            ? "Could not verify your session. No changes were sent. Check your connection and try again."
            : write.isError
              ? errorMessage(write.error, creating)
              : "Review the highlighted fields and try again."}
          {creating &&
            write.isError &&
            !(write.error instanceof SessionCheckError) &&
            (!failureStatus || failureStatus >= 500) && (
              <Link
                className={`${linkStyle} ml-2`}
                to={listPath}
                target="_blank"
                rel="noopener noreferrer"
              >
                Check active opportunities (opens in a new tab)
              </Link>
            )}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={primary} disabled={busy || !canSave}>
          {write.isPending
            ? "Saving…"
            : creating
              ? "Create opportunity"
              : "Save changes"}
        </button>
        <button
          type="button"
          className={secondary}
          disabled={busy}
          onClick={onCancel}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
