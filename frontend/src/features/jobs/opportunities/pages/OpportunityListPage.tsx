// SPDX-License-Identifier: AGPL-3.0-or-later
// File: frontend/src/features/jobs/opportunities/pages/OpportunityListPage.tsx

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, Navigate, useLocation, useSearchParams } from "react-router-dom";

import { fieldClassName, labelClassName } from "@/components/form/formStyles";

import { Pagination } from "../components/Pagination";
import { RequestError } from "../components/RequestError";
import { StatusBadge } from "../components/StatusBadge";
import {
  heading,
  httpStatus,
  linkStyle,
  listPath,
  panel,
  primary,
  readListParams,
  secondary,
  timestamp,
} from "../presentation";
import { listQuery } from "../queries";
import { statusLabels } from "../types";

function Search({
  initial,
  onSearch,
}: {
  initial: string;
  onSearch: (value: string) => void;
}) {
  const [term, setTerm] = useState(initial);
  return (
    <form
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        onSearch(term.trim());
      }}
    >
      <label htmlFor="opportunity-search" className={labelClassName}>
        Search opportunities
      </label>
      <div className="mt-1.5 flex gap-2">
        <input
          id="opportunity-search"
          type="search"
          className={fieldClassName}
          placeholder="Title, employer or location"
          value={term}
          onChange={(event) => setTerm(event.target.value)}
        />
        <button className={secondary}>Search</button>
      </div>
    </form>
  );
}

export function OpportunityListPage() {
  const [query, setQuery] = useSearchParams();
  const { search } = useLocation();
  const params = readListParams(query);
  const list = useQuery(listQuery(params));

  function change(key: string, value: string) {
    const next = new URLSearchParams(query);
    next.delete("page");
    if (value) next.set(key, value);
    else next.delete(key);
    setQuery(next);
  }
  if (params.page > 1 && httpStatus(list.error) === 404) {
    const first = new URLSearchParams(query);
    first.delete("page");
    return (
      <Navigate replace to={{ pathname: listPath, search: first.toString() }} />
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <h1 className={heading}>Opportunities</h1>
        <Link to={`${listPath}/new${search}`} className={primary}>
          New opportunity
        </Link>
      </header>
      <div
        role="group"
        aria-label="Opportunity visibility"
        className="inline-flex gap-1 rounded-lg bg-slate-200/70 p-1"
      >
        {["Active", "Archived"].map((label, index) => {
          const selected = params.archived === (index === 1);
          return (
            <button
              key={label}
              aria-pressed={selected}
              className={`rounded-md px-4 py-1.5 text-sm font-semibold ${selected ? "bg-white text-teal-900 shadow-sm" : "text-slate-600"}`}
              onClick={() => change("archived", index === 1 ? "true" : "")}
            >
              {label}
            </button>
          );
        })}
      </div>
      <section className={panel} aria-label="Opportunity results">
        <div className="grid gap-4 border-b border-slate-200 p-4 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr]">
          <Search
            key={params.search ?? ""}
            initial={params.search ?? ""}
            onSearch={(value) => change("search", value)}
          />
          <label className={labelClassName}>
            Recruitment status
            <select
              className={`${fieldClassName} mt-1.5`}
              value={params.status ?? ""}
              onChange={(event) => change("status", event.target.value)}
            >
              <option value="">All statuses</option>
              {Object.entries(statusLabels).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className={labelClassName}>
            Sort by
            <select
              className={`${fieldClassName} mt-1.5`}
              value={params.ordering}
              onChange={(event) => change("ordering", event.target.value)}
            >
              <option value="-updated_at">Recently updated</option>
              <option value="updated_at">Oldest update first</option>
            </select>
          </label>
        </div>
        {list.isPending ? (
          <p role="status" className="p-5">
            Loading opportunities…
          </p>
        ) : list.isError ? (
          <RequestError error={list.error} retry={() => void list.refetch()} />
        ) : (
          <>
            <div className="grid items-center gap-2 bg-slate-50/60 px-5 py-3 sm:grid-cols-[minmax(0,1fr)_8rem_11rem]">
              <div className="flex flex-wrap items-center gap-3">
                <p role="status" className="text-sm font-medium text-slate-600">
                  {list.data.count}{" "}
                  {list.data.count === 1 ? "opportunity" : "opportunities"}
                </p>
                {(params.search || params.status) && (
                  <button
                    className={linkStyle}
                    onClick={() => {
                      const next = new URLSearchParams(query);
                      for (const key of ["status", "search", "page"])
                        next.delete(key);
                      setQuery(next);
                    }}
                  >
                    Clear filters
                  </button>
                )}
              </div>
              {!!list.data.results.length && (
                <>
                  <span className="hidden text-xs font-medium text-slate-600 sm:block">
                    Status
                  </span>
                  <span className="hidden text-right text-xs font-medium text-slate-600 sm:block">
                    Last updated
                  </span>
                </>
              )}
            </div>
            {list.data.results.length === 0 ? (
              <div className="border-t border-slate-100 px-5 py-10 text-center">
                <h2 className="font-semibold">
                  {params.search || params.status
                    ? "No matching opportunities"
                    : params.archived
                      ? "No archived opportunities"
                      : "No active opportunities yet"}
                </h2>
                <p className="mt-2 text-sm text-slate-600">
                  {params.search || params.status
                    ? "Try another search or clear the filters."
                    : params.archived
                      ? "Opportunities you archive will appear here."
                      : "Choose New opportunity to record a lead or a recruitment process."}
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-slate-200 border-t border-slate-200">
                {list.data.results.map((item) => (
                  <li key={item.id}>
                    <Link
                      to={`${listPath}/${item.id}${search}`}
                      className="group grid gap-2 px-5 py-4 hover:bg-teal-50/40 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-teal-800 sm:grid-cols-[minmax(0,1fr)_8rem_11rem] sm:items-center"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold wrap-break-word text-teal-900 underline decoration-teal-800/35 underline-offset-4 group-hover:decoration-current">
                          {item.title}
                        </p>
                        <p className="text-sm wrap-break-word text-slate-600">
                          {[item.employer_name, item.location]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      </div>
                      <StatusBadge status={item.status} />
                      <span className="text-xs text-slate-600 sm:text-right">
                        <span className="sm:sr-only">Updated </span>
                        <time dateTime={item.updated_at}>
                          {timestamp(item.updated_at)}
                        </time>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            <Pagination
              label="Opportunity pages"
              page={params.page}
              previous={list.data.previous}
              next={list.data.next}
              onPage={(page) => change("page", page === 1 ? "" : String(page))}
            />
          </>
        )}
      </section>
    </div>
  );
}
