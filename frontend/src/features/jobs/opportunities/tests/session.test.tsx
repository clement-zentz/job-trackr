// SPDX-License-Identifier: AGPL-3.0-or-later
// File: frontend/src/features/jobs/opportunities/tests/session.test.tsx

import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import * as auth from "@/features/auth/api/authApi";
import { subscribeToAuthSession } from "@/features/auth/cache";
import { authKeys } from "@/features/auth/keys";
import { router as appRouter } from "@/router";
import {
  createAuthenticatedAuthResponse,
  createAuthUser,
  createUnauthenticatedAuthResponse,
} from "@/tests/factories/auth";
import { createPaginatedResponse } from "@/tests/factories/paginatedResponse";
import {
  createDeferred,
  createTestQueryClient,
  renderWithQueryClient,
} from "@/tests/utils";

import * as opportunities from "../api";
import { emptyFields } from "../form";
import { listPath } from "../presentation";
import { detailQuery, eventsQuery } from "../queries";
import type { Opportunity, OpportunityEvent } from "../types";

const privateRecord: Opportunity = {
  ...emptyFields,
  id: "019715bf-90b3-7000-a123-201000000099",
  title: "First user's pursuit",
  notes: "Private",
  created_at: "2026-03-29T11:00:00Z",
  updated_at: "2026-03-29T11:00:00Z",
  archived_at: null,
};

describe("opportunity session isolation", () => {
  it("discards the open draft and aborts an in-flight check on another tab's logout", async () => {
    const first = createAuthenticatedAuthResponse();
    const session = vi
      .spyOn(auth, "getCurrentSession")
      .mockResolvedValue(first);
    const write = vi
      .spyOn(opportunities, "writeOpportunity")
      .mockResolvedValue(privateRecord);
    const router = createMemoryRouter(appRouter.routes, {
      initialEntries: [listPath + "/new"],
    });
    const { queryClient } = renderWithQueryClient(
      <RouterProvider router={router} />,
    );
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("Opportunity title"), "draft");
    const verification = createDeferred<typeof first>();
    session.mockClear().mockReturnValueOnce(verification.promise);
    await user.click(
      screen.getByRole("button", { name: "Create opportunity" }),
    );
    await waitFor(() => expect(session).toHaveBeenCalledOnce());
    const signal = session.mock.calls[0][0];
    const peer = createTestQueryClient();
    peer.setQueryData(authKeys.session(), first.data.user);
    const unsubscribe = subscribeToAuthSession(peer);
    try {
      session.mockResolvedValue(createUnauthenticatedAuthResponse());
      peer.setQueryData(authKeys.session(), null);
      await screen.findByRole("heading", { name: "Sign in" });
      expect(signal?.aborted).toBe(true);
      await act(async () => verification.resolve(first));
      expect(queryClient.getQueryData(authKeys.session())).toBeNull();
      expect(write).not.toHaveBeenCalled();
      expect(screen.queryByDisplayValue("draft")).toBeNull();
    } finally {
      unsubscribe();
    }
  });

  it("rejects a delayed session check if another login rotated the cookie meanwhile", async () => {
    const first = createAuthenticatedAuthResponse();
    const session = vi
      .spyOn(auth, "getCurrentSession")
      .mockResolvedValue(first);
    const write = vi
      .spyOn(opportunities, "writeOpportunity")
      .mockResolvedValue(privateRecord);
    const router = createMemoryRouter(appRouter.routes, {
      initialEntries: [listPath + "/new"],
    });
    const { queryClient } = renderWithQueryClient(
      <RouterProvider router={router} />,
    );
    const user = userEvent.setup();
    await user.type(
      await screen.findByLabelText("Opportunity title"),
      "private draft",
    );
    const verification = createDeferred<typeof first>();
    document.cookie = "csrftoken=synthetic-first";
    try {
      session.mockClear().mockReturnValueOnce(verification.promise);
      await user.click(
        screen.getByRole("button", { name: "Create opportunity" }),
      );
      await waitFor(() => expect(session).toHaveBeenCalledOnce());
      document.cookie = "csrftoken=synthetic-second";
      session.mockResolvedValue(
        createAuthenticatedAuthResponse({
          data: { user: createAuthUser({ id: 2 }) },
        }),
      );
      await act(async () => verification.resolve(first));
      await waitFor(() =>
        expect(queryClient.getQueryData(authKeys.session())).toMatchObject({
          id: 2,
        }),
      );
      expect(write).not.toHaveBeenCalled();
      expect(screen.queryByDisplayValue("private draft")).toBeNull();
    } finally {
      document.cookie = "csrftoken=; Max-Age=0";
    }
  });

  it("keeps history filters for their owner only, including after logout", async () => {
    const session = vi
      .spyOn(auth, "getCurrentSession")
      .mockResolvedValue(createAuthenticatedAuthResponse());
    const list = vi
      .spyOn(opportunities, "listOpportunities")
      .mockResolvedValue(createPaginatedResponse([]));
    const router = createMemoryRouter(appRouter.routes, {
      initialEntries: [listPath + "?search=alpha"],
    });
    const { queryClient } = renderWithQueryClient(
      <RouterProvider router={router} />,
    );
    const refresh = () =>
      act(() => queryClient.refetchQueries({ queryKey: authKeys.session() }));
    await screen.findByText("No matching opportunities");
    await act(() => router.navigate(listPath + "?search=second"));
    await act(() => router.navigate(listPath + "/new"));
    await act(() => router.navigate(-1));
    expect(await screen.findByLabelText("Search opportunities")).toHaveValue(
      "second",
    );
    await act(() => router.navigate(1));
    session.mockResolvedValue(
      createAuthenticatedAuthResponse({
        data: { user: createAuthUser({ id: 2 }) },
      }),
    );
    await refresh();
    list.mockClear();
    await act(() => router.navigate(-1));
    await screen.findByText("No active opportunities yet");
    expect(screen.getByLabelText("Search opportunities")).toHaveValue("");
    expect(router.state.location.search).toBe("");
    expect(list).toHaveBeenCalled();
    for (const [params] of list.mock.calls)
      expect(params.search).toBeUndefined();
    session.mockResolvedValue(createUnauthenticatedAuthResponse());
    await refresh();
    await screen.findByRole("heading", { name: "Sign in" });
    await act(() => router.navigate(-1));
    await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
    expect(JSON.stringify(router.state.location.state)).not.toContain("alpha");
  });

  it.each(["create", "edit"])(
    "blocks a stale %s draft even if a tab misses the account change",
    async (mode) => {
      const session = vi
        .spyOn(auth, "getCurrentSession")
        .mockResolvedValue(createAuthenticatedAuthResponse());
      const write = vi
        .spyOn(opportunities, "writeOpportunity")
        .mockResolvedValue(privateRecord);
      vi.spyOn(opportunities, "getOpportunity").mockResolvedValue(
        privateRecord,
      );
      vi.spyOn(opportunities, "getEvents").mockResolvedValue(
        createPaginatedResponse([]),
      );
      const path =
        mode === "create" ? "/new" : "/" + privateRecord.id + "/edit";
      const router = createMemoryRouter(appRouter.routes, {
        initialEntries: [listPath + path],
      });
      const { queryClient } = renderWithQueryClient(
        <RouterProvider router={router} />,
      );
      const user = userEvent.setup();
      await user.type(
        await screen.findByLabelText("Opportunity title"),
        "private draft",
      );
      session.mockResolvedValue(
        createAuthenticatedAuthResponse({
          data: { user: createAuthUser({ id: 2 }) },
        }),
      );
      await user.click(
        screen.getByRole("button", {
          name: mode === "create" ? "Create opportunity" : "Save changes",
        }),
      );
      await waitFor(() =>
        expect(queryClient.getQueryData(authKeys.session())).toMatchObject({
          id: 2,
        }),
      );
      expect(write).not.toHaveBeenCalled();
      expect(screen.queryByDisplayValue(/private draft/)).toBeNull();
    },
  );

  it("keeps the draft and sends no POST when the session check fails", async () => {
    const session = vi
      .spyOn(auth, "getCurrentSession")
      .mockResolvedValue(createAuthenticatedAuthResponse());
    const write = vi
      .spyOn(opportunities, "writeOpportunity")
      .mockResolvedValue(privateRecord);
    const router = createMemoryRouter(appRouter.routes, {
      initialEntries: [listPath + "/new"],
    });
    renderWithQueryClient(<RouterProvider router={router} />);
    const user = userEvent.setup();
    await user.type(
      await screen.findByLabelText("Opportunity title"),
      "private draft",
    );
    session.mockRejectedValue(new Error("offline"));
    await user.click(
      screen.getByRole("button", { name: "Create opportunity" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /could not verify your session/i,
    );
    expect(screen.queryByRole("link", { name: /Check active/ })).toBeNull();
    expect(write).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Opportunity title")).toHaveValue(
      "private draft",
    );
  });

  it("clears account-specific filters before requesting the next account's list", async () => {
    const session = vi
      .spyOn(auth, "getCurrentSession")
      .mockResolvedValue(createAuthenticatedAuthResponse());
    const list = vi
      .spyOn(opportunities, "listOpportunities")
      .mockResolvedValue(createPaginatedResponse([]));
    const router = createMemoryRouter(appRouter.routes, {
      initialEntries: [listPath + "?search=private&status=OFFER"],
    });
    const { queryClient } = renderWithQueryClient(
      <RouterProvider router={router} />,
    );
    await screen.findByText("No matching opportunities");
    expect(list.mock.calls[0][0].search).toBe("private");
    list.mockClear();
    session.mockResolvedValue(
      createAuthenticatedAuthResponse({
        data: { user: createAuthUser({ id: 2 }) },
      }),
    );
    await act(() =>
      queryClient.refetchQueries({ queryKey: authKeys.session() }),
    );
    await screen.findByText("No active opportunities yet");
    expect(router.state.location.search).toBe("");
    expect(screen.getByLabelText("Search opportunities")).toHaveValue("");
    expect(list).toHaveBeenCalled();
    for (const [params] of list.mock.calls) {
      expect(params.search).toBeUndefined();
      expect(params.status).toBeUndefined();
    }
  });

  it.each([
    ["sign out", "success"],
    ["switch accounts", "success"],
    ["switch accounts", "error"],
  ])(
    "discards drafts, pending reads and writes on %s with a late %s",
    async (action, outcome) => {
      const session = vi
        .spyOn(auth, "getCurrentSession")
        .mockResolvedValue(createAuthenticatedAuthResponse());
      const logout = vi
        .spyOn(auth, "logout")
        .mockResolvedValue(createUnauthenticatedAuthResponse());
      const pending = createDeferred<Opportunity>();
      const pendingEvents =
        createDeferred<
          ReturnType<typeof createPaginatedResponse<OpportunityEvent>>
        >();
      const write = vi
        .spyOn(opportunities, "writeOpportunity")
        .mockImplementation(async () => {
          const item = await pending.promise;
          if (outcome === "error") throw new Error("Old session failed");
          return item;
        });
      const read = vi
        .spyOn(opportunities, "getEvents")
        .mockReturnValue(pendingEvents.promise);
      const router = createMemoryRouter(appRouter.routes, {
        initialEntries: [listPath + "/new?search=private"],
      });
      const { queryClient } = renderWithQueryClient(
        <RouterProvider router={router} />,
      );
      const user = userEvent.setup();
      await user.type(
        await screen.findByLabelText("Opportunity title"),
        privateRecord.title,
      );
      queryClient.setQueryData(
        detailQuery(privateRecord.id).queryKey,
        privateRecord,
      );
      const historyRead = queryClient.prefetchQuery(
        eventsQuery(privateRecord.id, 1),
      );
      expect(read).toHaveBeenCalledOnce();
      await user.click(
        screen.getByRole("button", { name: "Create opportunity" }),
      );
      await waitFor(() => expect(write).toHaveBeenCalledOnce());
      if (action === "sign out") {
        session.mockResolvedValue(createUnauthenticatedAuthResponse());
        await user.click(screen.getByRole("button", { name: "Sign out" }));
        await screen.findByRole("heading", { name: "Sign in" });
        expect(logout).toHaveBeenCalledOnce();
        expect(JSON.stringify(router.state.location.state)).not.toContain(
          "private",
        );
      } else {
        const other = createAuthUser({ id: 2, username: "different" });
        session.mockResolvedValue(
          createAuthenticatedAuthResponse({ data: { user: other } }),
        );
        await act(() =>
          queryClient.refetchQueries({ queryKey: authKeys.session() }),
        );
        await waitFor(() =>
          expect(screen.getByLabelText("Opportunity title")).toHaveValue(""),
        );
        expect(
          screen.getByRole("button", { name: "Create opportunity" }),
        ).toBeEnabled();
        expect(router.state.location.search).toBe("");
      }
      expect(write.mock.calls[0][1].aborted).toBe(true);
      expect(read.mock.calls[0][2].aborted).toBe(true);
      await act(async () => {
        pending.resolve(privateRecord);
        pendingEvents.resolve(createPaginatedResponse([]));
        await historyRead;
      });
      expect(
        queryClient.getQueriesData({ queryKey: ["opportunities"] }),
      ).toEqual([]);
      expect(
        queryClient
          .getMutationCache()
          .findAll({ predicate: (m) => m.meta?.sessionBound === true }),
      ).toEqual([]);
      expect(router.state.location.pathname).toBe(
        action === "sign out" ? "/login" : listPath + "/new",
      );
      expect(screen.queryByText(privateRecord.title)).not.toBeInTheDocument();
      expect(screen.queryByRole("alert")).toBeNull();
    },
  );
});
