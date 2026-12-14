// SPDX-License-Identifier: AGPL-3.0-or-later
// File: frontend/src/features/jobs/opportunities/pages/OpportunityDetailPage.tsx

import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";

import { History } from "../components/History";
import { OpportunityForm } from "../components/OpportunityForm";
import { OpportunityRecord } from "../components/OpportunityRecord";
import { RequestError } from "../components/RequestError";
import { StatusBadge } from "../components/StatusBadge";
import {
  calendarDate,
  heading,
  linkStyle,
  listPath,
  panel,
  postingLink,
  secondary,
  timestamp,
} from "../presentation";
import { useDeleteOpportunity, useWriteOpportunity } from "../queries";
import { type Opportunity, workModes } from "../types";

function OpportunityDetail({
  item,
  pending,
  onDelete,
}: {
  item: Opportunity;
  pending: boolean;
  onDelete: () => void;
}) {
  const { pathname, search, hash, state } = useLocation();
  const navigate = useNavigate();
  const write = useWriteOpportunity(item.id);
  const [editingProgress, setEditingProgress] = useState(false);
  const [notice, setNotice] = useState(state?.notice ?? "");
  const actionsDisabled = pending || editingProgress;

  // Consume the navigation notice once, including across delete cancellation.
  useEffect(() => {
    if (state?.notice)
      void navigate({ pathname, search, hash }, { replace: true });
  }, [hash, navigate, pathname, search, state]);
  const url = postingLink(item.posting_url);
  const facts = [
    ["Source", item.source],
    ["Location", item.location],
    ["Work mode", item.work_mode && workModes[item.work_mode]],
    ["Employment terms", item.employment_terms],
    ["Salary", item.salary_text],
  ].filter(([, value]) => value);

  function changeVisibility() {
    setNotice("");
    write.mutate(
      { action: item.archived_at ? "restore" : "archive", id: item.id },
      {
        onSuccess: (updated) =>
          setNotice(
            updated.archived_at
              ? "Opportunity archived."
              : "Opportunity restored.",
          ),
      },
    );
  }
  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          {item.archived_at && (
            <p className="mb-1 text-sm font-semibold text-slate-600">
              Archived opportunity
            </p>
          )}
          <h1 className={`${heading} wrap-anywhere`}>{item.title}</h1>
          {item.employer_name && (
            <p className="mt-1 wrap-anywhere text-slate-600">
              {item.employer_name}
            </p>
          )}
        </div>
        {!actionsDisabled && (
          <Link
            to={`${listPath}/${item.id}/edit${search}`}
            className={secondary}
          >
            Edit opportunity
          </Link>
        )}
      </header>
      {notice && (
        <p
          role="status"
          className="rounded-lg bg-teal-50 px-4 py-2 text-sm text-teal-900"
        >
          {notice}
        </p>
      )}
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(16rem,2fr)]">
        <div className="min-w-0 space-y-5">
          <section className={`${panel} space-y-4 p-5`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-semibold">Recruitment progress</h2>
              {!editingProgress && (
                <button
                  disabled={pending}
                  className={linkStyle}
                  onClick={() => {
                    setNotice("");
                    setEditingProgress(true);
                  }}
                >
                  Update progress
                </button>
              )}
            </div>
            {editingProgress ? (
              <OpportunityForm
                mode="progress"
                pending={pending}
                item={item}
                onCancel={() => setEditingProgress(false)}
                onSaved={() => {
                  setEditingProgress(false);
                  setNotice("Recruitment progress updated.");
                }}
              />
            ) : (
              <dl className="grid gap-4 sm:grid-cols-2">
                <div>
                  <dt className="mb-1 text-sm text-slate-600">
                    Recruitment status
                  </dt>
                  <dd>
                    <StatusBadge status={item.status} />
                  </dd>
                </div>
                <div>
                  <dt className="mb-1 text-sm text-slate-600">
                    Application date
                  </dt>
                  <dd>
                    {item.applied_on ? (
                      <time dateTime={item.applied_on}>
                        {calendarDate(item.applied_on)}
                      </time>
                    ) : (
                      "Not recorded"
                    )}
                  </dd>
                </div>
              </dl>
            )}
          </section>
          <section className={`${panel} space-y-4 p-5`}>
            <h2 className="text-lg font-semibold">Role details</h2>
            {facts.length > 0 && (
              <dl className="grid gap-4 sm:grid-cols-2">
                {facts.map(([label, value]) => (
                  <div key={label}>
                    <dt className="text-sm text-slate-600">{label}</dt>
                    <dd className="font-medium wrap-anywhere">{value}</dd>
                  </div>
                ))}
              </dl>
            )}
            {url && (
              <a
                className={linkStyle}
                href={url}
                target="_blank"
                rel="noopener noreferrer"
              >
                Open job posting ↗
              </a>
            )}
            {item.description && (
              <div className="border-t border-slate-200 pt-4">
                <h3 className="font-semibold">Role description</h3>
                <p className="mt-1 whitespace-pre-wrap wrap-anywhere">
                  {item.description}
                </p>
              </div>
            )}
            {item.notes && (
              <div className="border-t border-slate-200 pt-4">
                <h3 className="font-semibold">Personal notes</h3>
                <p className="mt-1 whitespace-pre-wrap wrap-anywhere">
                  {item.notes}
                </p>
              </div>
            )}
            {!facts.length && !url && !item.notes && !item.description && (
              <p className="text-sm text-slate-600">
                No role details or notes recorded.
              </p>
            )}
          </section>
          <section className={`${panel} p-5`}>
            <h2 className="text-lg font-semibold">Manage opportunity</h2>
            <p className="mt-1 text-sm text-slate-600">
              {item.archived_at
                ? "Restore this opportunity to your active list."
                : "Archiving moves this opportunity out of your active list and keeps its history."}
            </p>
            <div className="my-3 flex flex-wrap items-center gap-4">
              <button
                disabled={actionsDisabled}
                className={secondary}
                onClick={changeVisibility}
              >
                {item.archived_at
                  ? "Restore opportunity"
                  : "Archive opportunity"}
              </button>
              <button
                disabled={actionsDisabled}
                className="rounded px-2 py-2 text-sm font-semibold text-rose-800 hover:underline disabled:opacity-50"
                onClick={onDelete}
              >
                Permanently delete
              </button>
            </div>
            {write.isError && <RequestError error={write.error} />}
            <p className="text-xs text-slate-600">
              Last updated{" "}
              <time dateTime={item.updated_at}>
                {timestamp(item.updated_at)}
              </time>
            </p>
          </section>
        </div>
        <History key={item.updated_at} id={item.id} />
      </div>
    </div>
  );
}

function DetailView({ id }: { id: string }) {
  const { search } = useLocation();
  const navigate = useNavigate();
  const [deleteTitle, setDeleteTitle] = useState<string | null>(null);
  const removal = useDeleteOpportunity(id);
  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <Link to={listPath + search} className={linkStyle}>
        ← Back to opportunities
      </Link>
      {deleteTitle === null ? (
        <OpportunityRecord id={id}>
          {(item, pending) => (
            <OpportunityDetail
              item={item}
              pending={pending}
              onDelete={() => setDeleteTitle(item.title)}
            />
          )}
        </OpportunityRecord>
      ) : (
        <section
          aria-labelledby="delete-title"
          className={`${panel} max-w-xl space-y-4 p-6`}
        >
          <h1 id="delete-title" className="text-xl font-semibold">
            Permanently delete opportunity?
          </h1>
          <p className="wrap-break-word">
            “{deleteTitle}” and its entire lifecycle history will be removed.
            This cannot be undone.
          </p>
          <div className="flex flex-wrap gap-3">
            <button
              autoFocus
              className={secondary}
              disabled={removal.isPending}
              onClick={() => {
                removal.reset();
                setDeleteTitle(null);
              }}
            >
              Keep opportunity
            </button>
            <button
              className="rounded-lg bg-rose-800 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              disabled={removal.isPending}
              onClick={() =>
                removal.mutate(id, {
                  onSuccess: () =>
                    navigate(listPath + search, { replace: true }),
                })
              }
            >
              {removal.isPending
                ? "Deleting…"
                : "Delete opportunity and history"}
            </button>
          </div>
          {removal.isError && <RequestError error={removal.error} />}
        </section>
      )}
    </div>
  );
}

export function OpportunityDetailPage() {
  const { id = "" } = useParams();
  return <DetailView key={id} id={id.toLowerCase()} />;
}
