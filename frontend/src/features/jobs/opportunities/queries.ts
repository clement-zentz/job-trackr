// SPDX-License-Identifier: AGPL-3.0-or-later
// File: frontend/src/features/jobs/opportunities/queries.ts

import {
  queryOptions,
  useIsMutating,
  useQueryClient,
} from "@tanstack/react-query";
import { useState } from "react";

import { api } from "@/api/client";
import { getCurrentSession } from "@/features/auth/api/authApi";
import { useSessionBoundMutation } from "@/features/auth/hooks/useSessionBoundMutation";
import { authKeys } from "@/features/auth/keys";
import type { AuthUser } from "@/features/auth/types";

import {
  deleteOpportunity,
  getEvents,
  getOpportunity,
  listOpportunities,
  type WriteOpportunity,
  writeOpportunity,
} from "./api";
import { validationErrors } from "./presentation";
import type { ListParams } from "./types";

const lists = ["opportunities", "list"] as const;
const record = (id: string) => ["opportunities", "record", id] as const;

export const listQuery = (params: ListParams) =>
  queryOptions({
    queryKey: [...lists, params],
    queryFn: ({ signal }) => listOpportunities(params, signal),
    retry: false,
  });

export const detailQuery = (id: string) =>
  queryOptions({
    queryKey: [...record(id), "detail"],
    queryFn: ({ signal }) => getOpportunity(id, signal),
    retry: false,
  });

export const eventsQuery = (id: string, page: number) =>
  queryOptions({
    queryKey: [...record(id), "events", page],
    queryFn: ({ signal }) => getEvents(id, page, signal),
    retry: false,
  });

// A write can outlive its page. Only block competing actions for this record.
export function useRecordPending(id: string) {
  return useIsMutating({ mutationKey: record(id) }) > 0;
}

export class SessionCheckError extends Error {}

// Django rotates this cookie on login. A change during verification makes
// even a successful response stale. Axios still supplies the CSRF header.
function csrfCookie() {
  const prefix = `${api.defaults.xsrfCookieName}=`;
  return document.cookie
    .split(/;\s*/)
    .find((entry) => entry.startsWith(prefix));
}

export function useWriteOpportunity(id?: string) {
  const client = useQueryClient();
  const [draftOwner] = useState(
    () => client.getQueryData<AuthUser | null>(authKeys.session())?.id,
  );
  return useSessionBoundMutation({
    mutationKey: id ? record(id) : ["opportunities", "create"],
    networkMode: "always",
    retry: false,
    mutationFn: async (command: WriteOpportunity, signal) => {
      if (command.action === "create" || command.action === "edit") {
        // A tab may miss a logout or still be awaiting its focus refetch.
        // Verify the form's original account before sending any draft text.
        const before = csrfCookie();
        const session = await getCurrentSession(signal).catch(() => {
          throw new SessionCheckError();
        });
        signal.throwIfAborted();
        if (
          before !== csrfCookie() ||
          !session.meta.is_authenticated ||
          draftOwner === undefined ||
          session.data.user?.id !== draftOwner
        ) {
          void client.resetQueries({ queryKey: authKeys.session() });
          throw new SessionCheckError();
        }
      }
      return writeOpportunity(command, signal);
    },
    onError: (error, command) => {
      // A concurrent date edit can make a previously valid status change
      // fail. Refresh the stored date before asking the user to clear it.
      if (command.action === "edit" && validationErrors(error).applied_on) {
        void client.invalidateQueries({
          queryKey: detailQuery(command.id).queryKey,
        });
      }
    },
    onSuccess: (item, command) => {
      if (command.action !== "create") {
        void client.cancelQueries({ queryKey: record(item.id) });
        // Only update existing records. A late response cannot recreate
        // a cache entry that was removed by deletion.
        client.setQueriesData(
          { queryKey: detailQuery(item.id).queryKey },
          item,
        );
        void client.invalidateQueries({ queryKey: record(item.id) });
      }
      void client.cancelQueries({ queryKey: lists });
      void client.invalidateQueries({ queryKey: lists });
    },
  });
}

export function useDeleteOpportunity(id: string) {
  const client = useQueryClient();
  return useSessionBoundMutation({
    mutationKey: record(id),
    networkMode: "always",
    retry: false,
    mutationFn: deleteOpportunity,
    onSuccess: (_, id) => {
      client.removeQueries({ queryKey: record(id) });
      void client.cancelQueries({ queryKey: lists });
      void client.invalidateQueries({ queryKey: lists });
    },
  });
}
