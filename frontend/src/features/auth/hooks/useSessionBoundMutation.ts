// SPDX-License-Identifier: AGPL-3.0-or-later
// File: frontend/src/features/auth/hooks/useSessionBoundMutation.ts

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useLayoutEffect } from "react";

import {
  registerSessionBoundMutation,
  type SessionBoundMutationContext,
  subscribeToAuthGeneration,
} from "../cache";

interface SessionBoundCallbacks<TData, TVariables, TCallbackResult = unknown> {
  onSuccess?: (
    data: TData,
    variables: TVariables,
    session: SessionBoundMutationContext,
  ) => TCallbackResult;

  onError?: (
    error: Error,
    variables: TVariables,
    session: SessionBoundMutationContext,
  ) => TCallbackResult;

  onSettled?: (
    data: TData | undefined,
    error: Error | null,
    variables: TVariables,
    session: SessionBoundMutationContext,
  ) => TCallbackResult;
}

type SessionBoundMutationOptions<TData, TVariables> = SessionBoundCallbacks<
  TData,
  TVariables
> & {
  mutationFn: (variables: TVariables, signal: AbortSignal) => Promise<TData>;
  mutationKey?: readonly unknown[];
  retry?: false;
  networkMode?: "always";
};

type SessionBoundMutateOptions<TData, TVariables> = SessionBoundCallbacks<
  TData,
  TVariables,
  void
>;

interface MutationVariables<TVariables> {
  input: { value: TVariables } | undefined;
  registration: ReturnType<typeof registerSessionBoundMutation>;
}

function guardCallbacks<TData, TVariables, TCallbackResult>(
  callbacks: SessionBoundCallbacks<TData, TVariables, TCallbackResult>,
) {
  return {
    onSuccess: (
      data: TData,
      { input, registration }: MutationVariables<TVariables>,
    ) => {
      if (!registration.isCurrent() || !input) {
        return;
      }

      return callbacks.onSuccess?.(data, input.value, registration);
    },

    onError: (
      error: Error,
      { input, registration }: MutationVariables<TVariables>,
    ) => {
      if (!registration.isCurrent() || !input) {
        return;
      }

      return callbacks.onError?.(error, input.value, registration);
    },

    onSettled: (
      data: TData | undefined,
      error: Error | null,
      { input, registration }: MutationVariables<TVariables>,
    ) => {
      if (!registration.isCurrent() || !input) {
        return;
      }

      return callbacks.onSettled?.(data, error, input.value, registration);
    },
  };
}

/**
 * Session-bound mutations for protected application data.
 *
 * Callbacks are prevented from starting after their captured auth generation
 * becomes stale. Async callbacks also receive their session context so they can
 * recheck session.isCurrent() after their own await boundaries.
 *
 * QueryClient defaults apply unless the caller explicitly disables retry
 * or requests immediate delivery even when the browser reports offline.
 *
 * mutateAsync keeps normal promise semantics; use guarded callbacks for
 * session-dependent side effects.
 */
export function useSessionBoundMutation<TData, TVariables>(
  options: SessionBoundMutationOptions<TData, TVariables>,
) {
  const queryClient = useQueryClient();

  const callbacks = guardCallbacks<TData, TVariables, unknown>(options);

  const mutation = useMutation<TData, Error, MutationVariables<TVariables>>({
    ...options,
    meta: { sessionBound: true },
    mutationFn: ({ input, registration }) => {
      // Paused mutations and retries must keep their original session, too.
      if (registration.signal.aborted || !input)
        throw registration.signal.reason;

      return options.mutationFn(input.value, registration.signal);
    },

    ...callbacks,

    onSettled: async (data, error, variables) => {
      try {
        await callbacks.onSettled?.(data, error, variables);
      } finally {
        variables.registration.release();
        if (!variables.registration.isCurrent()) {
          const cache = queryClient.getMutationCache();
          const stale = cache.find({
            predicate: (m) => m.state.variables === variables,
          });
          if (stale) cache.remove(stale);
        }
      }
    },
  });

  const { reset } = mutation;

  useLayoutEffect(
    () => subscribeToAuthGeneration(queryClient, reset),
    [queryClient, reset],
  );

  // Capture per invocation, before TanStack Query can pause or await anything.
  // Keeping this in variables also isolates concurrent calls on the same hook.
  const prepare = (variables: TVariables) => {
    const registration = registerSessionBoundMutation(queryClient);
    const submission: MutationVariables<TVariables> = {
      input: { value: variables },
      registration,
    };
    // A paused invocation must remain resumable, but no longer needs its
    // private input. The signal and generation guards run before any use.
    registration.signal.addEventListener("abort", () => {
      submission.input = undefined;
    });
    return submission;
  };

  return {
    ...mutation,

    variables: mutation.variables?.input?.value,

    mutate: (
      variables: TVariables,
      mutateOptions?: SessionBoundMutateOptions<TData, TVariables>,
    ) =>
      mutation.mutate(
        prepare(variables),
        guardCallbacks<TData, TVariables, void>(mutateOptions ?? {}),
      ),

    mutateAsync: (
      variables: TVariables,
      mutateOptions?: SessionBoundMutateOptions<TData, TVariables>,
    ) =>
      mutation.mutateAsync(
        prepare(variables),
        guardCallbacks<TData, TVariables, void>(mutateOptions ?? {}),
      ),
  };
}
