// SPDX-License-Identifier: AGPL-3.0-or-later
// File: frontend/src/features/jobs/opportunities/presentation.ts

import axios from "axios";

import type { ListParams, Status } from "./types";
import { statusLabels } from "./types";

export const listPath = "/jobs/opportunities";
export const primary =
  "inline-flex items-center justify-center rounded-lg bg-teal-800 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-900 disabled:opacity-50";
export const secondary =
  "inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50";
export const linkStyle =
  "text-sm font-semibold text-teal-800 underline-offset-4 hover:underline disabled:opacity-50";
export const panel = "rounded-xl border border-slate-200 bg-white";
export const heading = "text-3xl font-semibold tracking-tight text-slate-950";

export function readListParams(query: URLSearchParams): ListParams {
  const status = query.get("status");
  const page = Number(query.get("page"));
  return {
    archived: query.get("archived") === "true",
    status:
      status && Object.hasOwn(statusLabels, status)
        ? (status as Status)
        : undefined,
    search: query.get("search")?.trim() || undefined,
    ordering:
      query.get("ordering") === "updated_at" ? "updated_at" : "-updated_at",
    page: Number.isSafeInteger(page) && page > 0 ? page : 1,
  };
}

export function postingLink(value: string) {
  // URL() also repairs malformed inputs such as "https:///path".
  if (!/^https?:\/\/[^/\\\s?#]/i.test(value) || /[\s\\]/.test(value))
    return null;
  try {
    const url = new URL(value);
    return url.hostname ? url.href : null;
  } catch {
    return null;
  }
}

const dateFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeZone: "UTC",
});
const timestampFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

export const calendarDate = (value: string) =>
  dateFormat.format(new Date(`${value}T00:00:00Z`));
export const timestamp = (value: string) =>
  timestampFormat.format(new Date(value));

export function httpStatus(error: unknown) {
  return axios.isAxiosError(error) ? error.response?.status : undefined;
}

export function validationErrors(error: unknown): Record<string, string> {
  if (!axios.isAxiosError(error) || error.response?.status !== 400) return {};
  const data = error.response.data;
  if (!data || typeof data !== "object") return {};
  return Object.fromEntries(
    Object.entries(data).flatMap(([key, value]) => {
      const message = Array.isArray(value)
        ? value.filter((v) => typeof v === "string").join(" ")
        : value;
      return typeof message === "string" ? [[key, message]] : [];
    }),
  );
}

export function errorMessage(error: unknown, creating = false) {
  const status = httpStatus(error);
  if (status === 404)
    return "This opportunity is no longer available to this account.";
  if (status === 401 || status === 403)
    return "Access could not be verified. Refresh the page and check that you are signed in.";
  if (status === 400) {
    const errors = validationErrors(error);
    return (
      errors.non_field_errors ||
      errors.detail ||
      "Review the highlighted fields and try again."
    );
  }
  if (creating)
    return "Creation could not be confirmed. Check your active opportunities before submitting again to avoid creating a duplicate.";
  return "Could not complete the request. Check your connection and try again.";
}
