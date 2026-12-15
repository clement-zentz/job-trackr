// SPDX-License-Identifier: AGPL-3.0-or-later
// File: frontend/src/features/auth/hooks/tests/useLogout.test.ts

import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { listQuery } from "@/features/jobs/opportunities/queries";
import {
  createAuthUser,
  createUnauthenticatedAuthResponse,
} from "@/tests/factories/auth";
import { createPaginatedResponse } from "@/tests/factories/paginatedResponse";
import {
  createDeferred,
  createTestQueryClient,
  createWrapperWithClient,
} from "@/tests/utils";

import { logout } from "../../api/authApi";
import { registerSessionBoundMutation } from "../../cache";
import { authKeys } from "../../keys";
import { useLogout } from "../useLogout";

vi.mock("../../api/authApi", () => ({
  logout: vi.fn(),
}));

const mockedLogout = vi.mocked(logout);
const opportunitiesKey = listQuery({
  page: 1,
  archived: false,
  ordering: "-updated_at",
}).queryKey;

describe("useLogout", () => {
  beforeEach(() => {
    mockedLogout.mockReset();
  });

  it("calls logout", async () => {
    const queryClient = createTestQueryClient();
    const response = createUnauthenticatedAuthResponse({
      status: 200,
    });

    mockedLogout.mockResolvedValueOnce(response);

    const { result } = renderHook(() => useLogout(), {
      wrapper: createWrapperWithClient(queryClient),
    });

    const resultData = await result.current.mutateAsync();

    expect(resultData).toEqual(response);
    expect(mockedLogout).toHaveBeenCalledOnce();
    expect(mockedLogout).toHaveBeenCalledWith();
  });

  it("clears the session query cache after successful logout", async () => {
    const queryClient = createTestQueryClient();
    const user = createAuthUser();
    const response = createUnauthenticatedAuthResponse({
      status: 200,
    });

    queryClient.setQueryData(authKeys.session(), user);

    mockedLogout.mockResolvedValueOnce(response);

    const { result } = renderHook(() => useLogout(), {
      wrapper: createWrapperWithClient(queryClient),
    });

    await result.current.mutateAsync();

    expect(queryClient.getQueryData(authKeys.session())).toBeNull();
  });

  it("removes non-auth queries after successful logout", async () => {
    const queryClient = createTestQueryClient();
    const mutation = registerSessionBoundMutation(queryClient);
    const response = createUnauthenticatedAuthResponse({
      status: 200,
    });

    queryClient.setQueryData(opportunitiesKey, createPaginatedResponse([]));

    mockedLogout.mockResolvedValueOnce(response);

    const { result } = renderHook(() => useLogout(), {
      wrapper: createWrapperWithClient(queryClient),
    });

    await result.current.mutateAsync();

    expect(queryClient.getQueryData(opportunitiesKey)).toBeUndefined();
    expect(mutation.signal.aborted).toBe(true);
    expect(mutation.isCurrent()).toBe(false);
  });

  it("preserves other auth queries after successful logout", async () => {
    const queryClient = createTestQueryClient();
    const response = createUnauthenticatedAuthResponse({
      status: 200,
    });
    const authQueryKey = [...authKeys.all, "other"] as const;
    const authQueryData = { value: "cached-auth-data" };

    queryClient.setQueryData(authQueryKey, authQueryData);

    mockedLogout.mockResolvedValueOnce(response);

    const { result } = renderHook(() => useLogout(), {
      wrapper: createWrapperWithClient(queryClient),
    });

    await result.current.mutateAsync();

    expect(queryClient.getQueryData(authQueryKey)).toEqual(authQueryData);
  });

  it("preserves cached queries when logout fails", async () => {
    const queryClient = createTestQueryClient();
    const mutation = registerSessionBoundMutation(queryClient);
    const user = createAuthUser();
    const cachedOpportunities = createPaginatedResponse([]);

    queryClient.setQueryData(authKeys.session(), user);
    queryClient.setQueryData(opportunitiesKey, cachedOpportunities);

    mockedLogout.mockRejectedValueOnce(new Error("Logout failed"));

    const { result } = renderHook(() => useLogout(), {
      wrapper: createWrapperWithClient(queryClient),
    });

    await expect(result.current.mutateAsync()).rejects.toThrow("Logout failed");

    expect(queryClient.getQueryData(authKeys.session())).toEqual(user);
    expect(queryClient.getQueryData(opportunitiesKey)).toEqual(
      cachedOpportunities,
    );
    expect(mutation.signal.aborted).toBe(false);
    expect(mutation.isCurrent()).toBe(true);
    mutation.release();
  });

  it("prevents an in-flight session query from restoring the authenticated user after logout", async () => {
    const queryClient = createTestQueryClient();
    const user = createAuthUser();
    const response = createUnauthenticatedAuthResponse({
      status: 200,
    });
    const deferredSession = createDeferred<typeof user>();

    const sessionQueryPromise = queryClient
      .fetchQuery({
        queryKey: authKeys.session(),
        queryFn: () => deferredSession.promise,
      })
      .catch(() => undefined);

    expect(
      queryClient.isFetching({
        queryKey: authKeys.session(),
      }),
    ).toBe(1);

    mockedLogout.mockResolvedValueOnce(response);

    const { result } = renderHook(() => useLogout(), {
      wrapper: createWrapperWithClient(queryClient),
    });

    await result.current.mutateAsync();

    deferredSession.resolve(user);
    await sessionQueryPromise;

    expect(queryClient.getQueryData(authKeys.session())).toBeNull();
  });
});
