// SPDX-License-Identifier: AGPL-3.0-or-later
// File: frontend/src/features/auth/cache.ts

import type { QueryClient } from "@tanstack/react-query";

import { authKeys } from "./keys";
import type { AuthUser } from "./types";

export interface SessionBoundMutationContext {
  readonly signal: AbortSignal;
  isCurrent: () => boolean;
}

interface SessionBoundState {
  generation: number;
  controllers: Set<AbortController>;
  listeners: Set<() => void>;
}

interface SessionBoundMutationRegistration extends SessionBoundMutationContext {
  release: () => void;
}

const sessionBoundStates = new WeakMap<QueryClient, SessionBoundState>();

function getSessionBoundState(queryClient: QueryClient) {
  let state = sessionBoundStates.get(queryClient);

  if (!state) {
    state = {
      generation: 0,
      controllers: new Set(),
      listeners: new Set(),
    };

    sessionBoundStates.set(queryClient, state);
  }

  return state;
}

export function subscribeToAuthGeneration(
  queryClient: QueryClient,
  listener: () => void,
) {
  const state = getSessionBoundState(queryClient);
  state.listeners.add(listener);

  return () => {
    state.listeners.delete(listener);
  };
}

export function registerSessionBoundMutation(
  queryClient: QueryClient,
): SessionBoundMutationRegistration {
  const state = getSessionBoundState(queryClient);
  const generation = state.generation;
  const controller = new AbortController();

  state.controllers.add(controller);

  return {
    signal: controller.signal,

    isCurrent: () => state.generation === generation,

    release: () => {
      state.controllers.delete(controller);
    },
  };
}

export function resetSessionBoundState(queryClient: QueryClient) {
  const state = getSessionBoundState(queryClient);

  // Invalidate callbacks before aborting: cancellation is only best effort.
  state.generation += 1;

  // Detach mutation observers before abort can settle their old requests.
  [...state.listeners].forEach((listener) => listener());

  const controllers = [...state.controllers];
  state.controllers.clear();

  controllers.forEach((controller) => controller.abort());

  const mutations = queryClient.getMutationCache();
  for (const mutation of mutations.findAll({
    predicate: (m) => m.meta?.sessionBound === true,
  })) {
    // Only paused or retrying calls need the cache to resume and reject.
    // Their aborted registrations discard the payload and clean up on settle.
    if (
      mutation.state.status !== "pending" ||
      (!mutation.state.isPaused && !mutation.options.retry)
    ) {
      mutations.remove(mutation);
    }
  }

  queryClient.removeQueries({
    predicate: isSessionBoundQuery,
  });
}

export function subscribeToAuthSession(queryClient: QueryClient) {
  const sessionKey = authKeys.session();
  const channel =
    typeof BroadcastChannel === "undefined"
      ? null
      : new BroadcastChannel("job-trackr-session");
  if (channel) {
    channel.onmessage = () => {
      // Discard protected data immediately and let the server identify the
      // new session. No account data or credentials travel between tabs.
      resetSessionBoundState(queryClient);
      void queryClient.resetQueries({ queryKey: sessionKey });
    };
  }

  let previousUserId = queryClient.getQueryData<AuthUser | null>(
    sessionKey,
  )?.id;

  // Reset synchronously with session writes, before React renders the new user.
  const unsubscribe = queryClient.getQueryCache().subscribe((event) => {
    const key = event.query.queryKey;

    if (
      key.length !== sessionKey.length ||
      key[0] !== sessionKey[0] ||
      key[1] !== sessionKey[1] ||
      (event.type !== "removed" &&
        !(event.type === "updated" && event.action.type === "success"))
    ) {
      return;
    }

    const user = event.query.state.data as AuthUser | null | undefined;
    const userId = event.type === "removed" ? undefined : user?.id;

    if (userId !== previousUserId) {
      previousUserId = userId;
      resetSessionBoundState(queryClient);
      // Only explicit auth writes notify other tabs. Refetches must not echo.
      if (
        event.type === "updated" &&
        event.action.type === "success" &&
        event.action.manual
      ) {
        channel?.postMessage("changed");
      }
    }
  });
  return () => {
    unsubscribe();
    channel?.close();
  };
}

function isSessionBoundQuery(query: { queryKey: readonly unknown[] }) {
  return query.queryKey[0] !== authKeys.all[0];
}

export function invalidateSessionBoundQueries(queryClient: QueryClient) {
  return queryClient.invalidateQueries({
    predicate: isSessionBoundQuery,
  });
}
