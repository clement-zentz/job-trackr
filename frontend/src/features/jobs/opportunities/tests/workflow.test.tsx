// SPDX-License-Identifier: AGPL-3.0-or-later
// File: frontend/src/features/jobs/opportunities/tests/workflow.test.tsx

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AxiosError, type InternalAxiosRequestConfig } from "axios";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "@/api/client";
import * as auth from "@/features/auth/api/authApi";
import { authKeys } from "@/features/auth/keys";
import { createAuthenticatedAuthResponse } from "@/tests/factories/auth";
import { createPaginatedResponse as page } from "@/tests/factories/paginatedResponse";
import {
  createDeferred,
  createTestQueryClient,
  createWrapperWithClient,
} from "@/tests/utils";

import { emptyFields } from "../form";
import { listPath } from "../presentation";
import { detailQuery, eventsQuery } from "../queries";
import { opportunityRoutes } from "../routes";
import type { Opportunity, OpportunityEvent } from "../types";

const originalAdapter = api.defaults.adapter;
afterEach(() => {
  api.defaults.adapter = originalAdapter;
});
const collection = "/v1/jobs/opportunities/";
const item: Opportunity = {
  ...emptyFields,
  id: "019715bf-90b3-7000-a123-201000000001",
  title: "Designer",
  status: "INTERVIEWING",
  archived_at: null,
  created_at: "2026-03-30T12:00:00Z",
  updated_at: "2026-03-30T12:00:00Z",
};

function fail(
  config: InternalAxiosRequestConfig,
  status: number,
  data: unknown,
) {
  throw new AxiosError("Request failed", undefined, config, undefined, {
    config,
    status,
    statusText: "",
    headers: {},
    data,
  });
}

// Exercise the router, query cache, and Axios JSON serialization together.
// Each scenario supplies only the server responses relevant to the behavior.
function setup(
  path: string,
  respond: (config: InternalAxiosRequestConfig) => unknown,
) {
  const calls = vi.fn(respond);
  api.defaults.adapter = async (config) => ({
    data: await calls(config),
    status: 200,
    statusText: "OK",
    headers: {},
    config,
  });
  const router = createMemoryRouter(
    [{ path: "jobs", children: opportunityRoutes }],
    { initialEntries: [listPath + path] },
  );
  const session = createAuthenticatedAuthResponse();
  vi.spyOn(auth, "getCurrentSession").mockResolvedValue(session);
  const queryClient = createTestQueryClient();
  queryClient.setQueryData(authKeys.session(), session.data.user);
  render(<RouterProvider router={router} />, {
    wrapper: createWrapperWithClient(queryClient),
  });
  return { router, queryClient, calls, user: userEvent.setup() };
}

const detailEndpoint = `${collection}${item.id}/`;
const button = (name: string) => screen.getByRole("button", { name });

describe("opportunity workflow", () => {
  it.each(["SAVED", "INTERVIEWING"])(
    "creates a role directly at %s with only the known facts",
    async (status) => {
      const { user, calls } = setup("/new", (config) =>
        config.url?.endsWith("events/") ? page([]) : item,
      );
      await user.type(screen.getByLabelText("Opportunity title"), item.title);
      await user.selectOptions(
        screen.getByLabelText("Recruitment status"),
        status,
      );
      await user.click(button("Create opportunity"));
      await screen.findByRole("heading", { name: item.title });
      const writes = calls.mock.calls
        .map(([c]) => c)
        .filter((c) => c.method === "post");
      expect(writes).toHaveLength(1);
      expect(writes[0].url).toBe(collection);
      expect(JSON.parse(writes[0].data)).toEqual(
        status === "SAVED"
          ? { title: item.title }
          : { title: item.title, status },
      );
    },
  );

  it("allows independent pursuits with the same title and employer", async () => {
    let count = 0;
    let current = item;
    const { user, router } = setup("/new", (c) => {
      if (c.method === "post") {
        count++;
        current = {
          ...item,
          ...JSON.parse(c.data),
          id: count.toString().padStart(36, "0"),
        };
      }
      return c.url?.endsWith("events/") ? page([]) : current;
    });
    const ids = [];
    for (let i = 0; i < 2; i++) {
      if (i) await act(() => router.navigate(listPath + "/new"));
      await user.type(screen.getByLabelText("Opportunity title"), "Designer");
      await user.type(screen.getByLabelText(/Employer/), "Acme");
      await user.click(button("Create opportunity"));
      await screen.findByRole("heading", { name: "Designer" });
      ids.push(router.state.location.pathname);
    }
    expect(new Set(ids).size).toBe(2);
  });

  it("combines server filters and ordering, paginates, and restores the list location", async () => {
    const { user, router, calls } = setup("", (c) => {
      if (c.url === collection)
        return page([item], {
          count: 29,
          next: c.params.page === 1 ? "next" : null,
          previous: c.params.page === 2 ? "prev" : null,
        });
      return c.url?.endsWith("events/") ? page([]) : item;
    });
    await user.click(button("Archived"));
    await user.type(
      screen.getByLabelText("Search opportunities"),
      "PaRiS{Enter}",
    );
    await user.selectOptions(
      screen.getByLabelText("Recruitment status"),
      "INTERVIEWING",
    );
    await user.selectOptions(screen.getByLabelText("Sort by"), "updated_at");
    await user.click(await screen.findByRole("button", { name: "Next" }));
    await screen.findByText("Page 2");
    expect(calls.mock.calls.at(-1)?.[0].params).toEqual({
      page: 2,
      search: "PaRiS",
      status: "INTERVIEWING",
      ordering: "updated_at",
      archived: true,
    });
    expect(screen.getByText("29 opportunities")).toBeInTheDocument();
    const search = router.state.location.search;
    await user.click(screen.getByRole("link", { name: /Designer/ }));
    await user.click(
      await screen.findByRole("link", { name: /Back to opportunities/ }),
    );
    await screen.findByText("Page 2");
    expect(router.state.location.search).toBe(search);
    await user.click(button("Clear filters"));
    await screen.findByText("Page 1");
    expect(screen.getByLabelText("Search opportunities")).toHaveValue("");
  });

  it("recovers a list page removed by a mutation while retaining filters", async () => {
    const { router } = setup("?page=3&status=OFFER", (c) =>
      c.params.page === 3
        ? fail(c, 404, { detail: "Invalid page." })
        : page([]),
    );
    await screen.findByText("No matching opportunities");
    expect(router.state.location.search).toBe("?status=OFFER");
  });

  it("preserves drafts on validation failure and patches only changed information after a concurrent edit", async () => {
    let stored = { ...item, notes: "Before", employer_name: "Acme" };
    const patches: unknown[] = [];
    const { user, queryClient } = setup("/" + item.id + "/edit", (c) => {
      if (c.method === "patch") {
        const patch = JSON.parse(c.data);
        patches.push(patch);
        if (patches.length === 1)
          return fail(c, 400, { notes: ["Revise this note."] });
        stored = { ...stored, ...patch };
      }
      return c.url?.endsWith("events/") ? page([]) : stored;
    });
    const notes = await screen.findByLabelText("Personal notes");
    await user.clear(notes);
    await user.type(notes, "My new note");
    await user.clear(screen.getByLabelText(/Employer/));
    stored = { ...stored, status: "OFFER", salary_text: "$95k" };
    await act(() =>
      queryClient.refetchQueries({ queryKey: detailQuery(item.id).queryKey }),
    );
    await user.click(button("Save changes"));
    expect(await screen.findByText("Revise this note.")).toBeInTheDocument();
    expect(notes).toHaveValue("My new note");
    expect(notes).toHaveAccessibleDescription("Revise this note.");
    await user.click(button("Save changes"));
    await screen.findByRole("heading", { name: item.title });
    expect(screen.getByText("My new note")).toBeInTheDocument();
    expect(patches).toEqual(
      Array(2).fill({ notes: "My new note", employer_name: "" }),
    );
    expect(stored.status).toBe("OFFER");
    expect(screen.getByText("$95k")).toBeInTheDocument();
  });

  it("reopens a rejected role, sets and clears dates, and confirms a dated return to Saved", async () => {
    let stored: Opportunity = { ...item, status: "REJECTED" };
    const patches: unknown[] = [];
    const { user } = setup("/" + item.id, (c) => {
      if (c.method === "patch") {
        const patch = JSON.parse(c.data);
        patches.push(patch);
        stored = { ...stored, ...patch };
      }
      return c.url?.endsWith("events/") ? page([]) : stored;
    });
    async function edit() {
      await user.click(
        await screen.findByRole("button", { name: "Update progress" }),
      );
    }
    async function save() {
      await user.click(button("Save changes"));
      await screen.findByRole("button", { name: "Update progress" });
    }
    await edit();
    await user.selectOptions(
      screen.getByLabelText("Recruitment status"),
      "INTERVIEWING",
    );
    await save();
    await edit();
    fireEvent.change(screen.getByLabelText(/Application date/), {
      target: { value: "2026-03-29" },
    });
    await save();
    expect(
      document.querySelector('time[datetime="2026-03-29"]'),
    ).toBeInTheDocument();
    await edit();
    fireEvent.change(screen.getByLabelText(/Application date/), {
      target: { value: "" },
    });
    await save();
    await edit();
    fireEvent.change(screen.getByLabelText(/Application date/), {
      target: { value: "2026-03-28" },
    });
    await save();
    await edit();
    await user.selectOptions(
      screen.getByLabelText("Recruitment status"),
      "SAVED",
    );
    const confirm = vi
      .spyOn(window, "confirm")
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true);
    await user.click(button("Save changes"));
    expect(confirm).toHaveBeenCalledWith(
      expect.stringMatching(/clear its application date/i),
    );
    expect(patches).toHaveLength(4);
    await save();
    expect(patches).toEqual([
      { status: "INTERVIEWING" },
      { applied_on: "2026-03-29" },
      { applied_on: null },
      { applied_on: "2026-03-28" },
      { status: "SAVED", applied_on: null },
    ]);
  });

  it("shows tied timestamps in server recording order and reaches the creation event on an older page", async () => {
    const event = {
      recorded_at: item.created_at,
      previous_status: null,
      new_status: null,
    };
    const events: OpportunityEvent[] = [
      { ...event, event_type: "UNARCHIVED" },
      { ...event, event_type: "ARCHIVED" },
    ];
    const { user } = setup("/" + item.id, (c) => {
      if (!c.url?.endsWith("events/")) return item;
      return c.params.page === 1
        ? page(events, { next: "next", count: 3 })
        : page([{ ...event, event_type: "CREATED", new_status: "OFFER" }], {
            previous: "prev",
            count: 3,
          });
    });
    const history = await screen.findByRole("region", {
      name: "Lifecycle history",
    });
    await within(history).findByText("Archived opportunity");
    const rows = within(history).getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent("Restored to active opportunities");
    expect(rows[1]).toHaveTextContent("Archived opportunity");
    expect(rows[0].querySelector("time")).toHaveAttribute(
      "datetime",
      item.created_at,
    );
    await user.click(within(history).getByRole("button", { name: "Next" }));
    expect(
      await within(history).findByText("Created as Offer"),
    ).toBeInTheDocument();
  });

  it("archives, edits and restores without changing stage, then deletes and removes all record queries", async () => {
    let stored = item;
    const { user, queryClient, calls } = setup("/" + item.id, (c) => {
      if (c.url?.endsWith("/archive/"))
        stored = { ...stored, archived_at: item.created_at };
      if (c.url?.endsWith("/restore/"))
        stored = { ...stored, archived_at: null };
      if (c.method === "patch") stored = { ...stored, ...JSON.parse(c.data) };
      if (c.url === collection || c.url?.endsWith("events/")) return page([]);
      return stored;
    });
    await user.click(
      await screen.findByRole("button", { name: "Archive opportunity" }),
    );
    await screen.findByText("Archived opportunity");
    expect(stored.status).toBe("INTERVIEWING");
    await user.click(screen.getByRole("link", { name: "Edit opportunity" }));
    await user.type(
      await screen.findByLabelText("Personal notes"),
      "Keep this",
    );
    await user.click(button("Save changes"));
    await screen.findByRole("heading", { name: item.title });
    expect(screen.getByText("Keep this")).toBeInTheDocument();
    await user.click(button("Restore opportunity"));
    await screen.findByText("Opportunity restored.");
    expect(stored.archived_at).toBeNull();
    expect(stored.status).toBe("INTERVIEWING");
    // Previously visited history pages are also private data to discard.
    queryClient.setQueryData(eventsQuery(item.id, 2).queryKey, page([]));
    await user.click(button("Permanently delete"));
    expect(screen.getByText(/entire lifecycle history/)).toBeInTheDocument();
    await user.click(button("Keep opportunity"));
    expect(calls.mock.calls.some(([c]) => c.method === "delete")).toBe(false);
    expect(screen.queryByText("Opportunity updated.")).toBeNull();
    await user.click(
      await screen.findByRole("button", { name: "Permanently delete" }),
    );
    await user.click(button("Delete opportunity and history"));
    await screen.findByText("No active opportunities yet");
    expect(
      calls.mock.calls.some(
        ([c]) => c.method === "delete" && c.url === detailEndpoint,
      ),
    ).toBe(true);
    expect(
      queryClient.getQueryData(detailQuery(item.id).queryKey),
    ).toBeUndefined();
    for (const n of [1, 2])
      expect(
        queryClient.getQueryData(eventsQuery(item.id, n).queryKey),
      ).toBeUndefined();
  });

  it("refreshes a concurrently added date before confirming a return to Saved", async () => {
    let stored = item;
    const patches: unknown[] = [];
    const { user } = setup("/" + item.id, (c) => {
      if (c.method === "patch") {
        const changes = JSON.parse(c.data);
        patches.push(changes);
        if (changes.applied_on !== null) {
          stored = { ...stored, applied_on: "2026-03-29" };
          return fail(c, 400, {
            applied_on: [
              "A saved opportunity cannot have an application date.",
            ],
          });
        }
        stored = { ...stored, ...changes };
      }
      return c.url?.endsWith("events/") ? page([]) : stored;
    });
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    await user.click(
      await screen.findByRole("button", { name: "Update progress" }),
    );
    await user.selectOptions(
      screen.getByLabelText("Recruitment status"),
      "SAVED",
    );
    await user.click(button("Save changes"));
    await screen.findByText(
      "A saved opportunity cannot have an application date.",
    );
    expect(confirm).not.toHaveBeenCalled();
    await user.click(button("Save changes"));
    await screen.findByRole("button", { name: "Update progress" });
    expect(confirm).toHaveBeenCalledOnce();
    expect(patches).toEqual([
      { status: "SAVED" },
      { status: "SAVED", applied_on: null },
    ]);
  });

  it("groups optional role facts and submits a retrospective application with its supplied date", async () => {
    const { user, calls } = setup("/new", (c) =>
      c.url?.endsWith("events/") ? page([]) : item,
    );
    await user.type(screen.getByLabelText("Opportunity title"), item.title);
    await user.selectOptions(
      screen.getByLabelText("Recruitment status"),
      "ACCEPTED",
    );
    fireEvent.change(screen.getByLabelText(/Application date/), {
      target: { value: "2026-03-29" },
    });
    await user.click(screen.getByText("Role details and notes"));
    await user.type(screen.getByLabelText("Employment terms"), "Six months");
    await user.type(screen.getByLabelText("Salary"), "€50k");
    await user.selectOptions(screen.getByLabelText("Work mode"), "HYBRID");
    await user.type(
      screen.getByLabelText("Role description"),
      "First line{Enter}Second line",
    );
    await user.type(
      screen.getByLabelText("Posting URL"),
      "ftp://example.com/role",
    );
    await user.click(button("Create opportunity"));
    expect(await screen.findByText(/Enter an absolute/)).toBeInTheDocument();
    expect(calls).not.toHaveBeenCalled();
    await user.clear(screen.getByLabelText("Posting URL"));
    await user.type(
      screen.getByLabelText("Posting URL"),
      "https://example.com/role",
    );
    await user.click(button("Create opportunity"));
    await screen.findByRole("heading", { name: item.title });
    const write = calls.mock.calls.find(([c]) => c.method === "post");
    expect(JSON.parse(write![0].data)).toEqual({
      title: item.title,
      status: "ACCEPTED",
      applied_on: "2026-03-29",
      employment_terms: "Six months",
      salary_text: "€50k",
      work_mode: "HYBRID",
      description: "First line\nSecond line",
      posting_url: "https://example.com/role",
    });
  });

  it("recovers from a network failure and renders a filtered empty state", async () => {
    const deferred = createDeferred<void>();
    let tries = 0;
    const { user } = setup("?search=engineer", async () => {
      if (++tries === 1) {
        await deferred.promise;
        throw new Error("Offline");
      }
      return page([]);
    });
    expect(screen.getByText("Loading opportunities…")).toBeInTheDocument();
    await act(async () => deferred.resolve());
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Check your connection",
    );
    await user.click(button("Try again"));
    await screen.findByText("No matching opportunities");
  });

  it.each([401, 403, 404, 500])(
    "explains detail failure %i",
    async (status) => {
      setup("/" + item.id, (c) => fail(c, status, { detail: "Failure" }));
      expect(await screen.findByRole("alert")).toHaveTextContent(
        status === 404
          ? /no longer available/
          : status === 500
            ? /try again/
            : /signed in/,
      );
    },
  );

  it("prevents duplicate submissions and offers verification after an ambiguous create", async () => {
    const deferred = createDeferred<void>();
    const { user, calls } = setup("/new", async () => {
      await deferred.promise;
      throw new Error("Dropped response");
    });
    await user.type(screen.getByLabelText("Opportunity title"), "Researcher");
    await user.dblClick(button("Create opportunity"));
    expect(button("Saving…")).toBeDisabled();
    await act(async () => deferred.resolve());
    await screen.findByText(/Creation could not be confirmed/);
    const verify = screen.getByRole("link", {
      name: /Check active opportunities/,
    });
    expect(verify).toHaveAttribute("href", listPath);
    expect(verify).toHaveAttribute("target", "_blank");
    expect(verify).toHaveAttribute("rel", "noopener noreferrer");
    await user.click(verify);
    expect(screen.getByLabelText("Opportunity title")).toHaveValue(
      "Researcher",
    );
    expect(calls).toHaveBeenCalledTimes(1);
  });

  it("reveals invalid optional fields on every submission, including a server error after a local one", async () => {
    const { user, calls } = setup("/new", (c) =>
      fail(c, 400, { posting_url: ["This URL is too long."] }),
    );
    await user.type(screen.getByLabelText("Opportunity title"), item.title);
    const summary = screen.getByText("Role details and notes");
    await user.click(summary);
    const url = screen.getByLabelText("Posting URL");
    await user.type(url, "ftp://example.com");
    await user.click(summary);
    await user.click(button("Create opportunity"));
    expect(url).toBeVisible();
    expect(url).toHaveAccessibleDescription(/Enter an absolute/);
    expect(calls).not.toHaveBeenCalled();
    await user.clear(url);
    await user.type(url, "https://example.com");
    await user.click(summary);
    await user.click(button("Create opportunity"));
    expect(await screen.findByText("This URL is too long.")).toBeVisible();
    expect(url).toHaveAccessibleDescription("This URL is too long.");
    expect(url).toHaveFocus();
    expect(calls).toHaveBeenCalledOnce();
  });

  it("keeps a progress draft during a recoverable refresh failure and retry", async () => {
    let failing = false;
    const { user, queryClient } = setup("/" + item.id, (c) => {
      if (c.url?.endsWith("events/")) return page([]);
      return failing ? fail(c, 503, {}) : item;
    });
    await user.click(
      await screen.findByRole("button", { name: "Update progress" }),
    );
    await user.selectOptions(
      screen.getByLabelText("Recruitment status"),
      "OFFER",
    );
    fireEvent.change(screen.getByLabelText(/Application date/), {
      target: { value: "2026-03-26" },
    });
    failing = true;
    await act(() =>
      queryClient.refetchQueries({ queryKey: detailQuery(item.id).queryKey }),
    );
    await screen.findByRole("alert");
    expect(screen.getByLabelText("Recruitment status")).toHaveValue("OFFER");
    failing = false;
    await user.click(button("Try again"));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(screen.getByLabelText(/Application date/)).toHaveValue("2026-03-26");
    expect(screen.getByLabelText("Recruitment status")).toHaveValue("OFFER");
  });

  it.each([401, 403, 404])(
    "hides private details and progress on a %i refetch",
    async (status) => {
      let failing = false;
      const { user, queryClient } = setup("/" + item.id, (c) =>
        c.url?.endsWith("events/")
          ? page([])
          : failing
            ? fail(c, status, {})
            : item,
      );
      await user.click(
        await screen.findByRole("button", { name: "Update progress" }),
      );
      failing = true;
      await act(() =>
        queryClient.refetchQueries({ queryKey: detailQuery(item.id).queryKey }),
      );
      await screen.findByRole("alert");
      expect(screen.queryByLabelText("Recruitment status")).toBeNull();
      expect(screen.queryByText(item.title)).toBeNull();
    },
  );

  it("prevents competing actions while editing and while a save is in flight across navigation", async () => {
    const save = createDeferred<Opportunity>();
    let stored = item;
    const { user, router, calls } = setup("/" + item.id, (c) => {
      if (c.method === "patch") return save.promise;
      if (c.url === collection) return page([stored]);
      return c.url?.endsWith("events/") ? page([]) : stored;
    });
    await user.click(
      await screen.findByRole("button", { name: "Update progress" }),
    );
    await user.selectOptions(
      screen.getByLabelText("Recruitment status"),
      "OFFER",
    );
    expect(button("Permanently delete")).toBeDisabled();
    expect(button("Archive opportunity")).toBeDisabled();
    expect(screen.queryByRole("link", { name: "Edit opportunity" })).toBeNull();
    await user.click(button("Save changes"));
    await user.click(
      screen.getByRole("link", { name: /Back to opportunities/ }),
    );
    await user.click(await screen.findByRole("link", { name: /Designer/ }));
    expect(
      await screen.findByRole("button", { name: "Permanently delete" }),
    ).toBeDisabled();
    expect(button("Update progress")).toBeDisabled();
    await act(() => router.navigate(listPath + "/" + item.id + "/edit"));
    expect(await screen.findByLabelText("Opportunity title")).toBeDisabled();
    stored = { ...item, status: "OFFER" };
    await act(async () => save.resolve(stored));
    await waitFor(() =>
      expect(screen.getByLabelText("Opportunity title")).toBeEnabled(),
    );
    expect(screen.queryByText("Recruitment progress updated.")).toBeNull();
    expect(calls.mock.calls.filter(([c]) => c.method !== "get")).toHaveLength(
      1,
    );
  });

  it("does not recreate a deleted record when a delayed creation response arrives", async () => {
    const creation = createDeferred<Opportunity>();
    let deleted = false;
    const { user, queryClient } = setup("/new", (c) => {
      if (c.method === "post") return creation.promise;
      if (c.method === "delete") {
        deleted = true;
        return null;
      }
      if (c.url === collection) return page(deleted ? [] : [item]);
      return c.url?.endsWith("events/") ? page([]) : item;
    });
    await user.type(screen.getByLabelText("Opportunity title"), item.title);
    await user.click(button("Create opportunity"));
    // The server committed the create before its response reached the form.
    await user.click(
      screen.getByRole("link", { name: /Back to opportunities/ }),
    );
    await user.click(await screen.findByRole("link", { name: /Designer/ }));
    await user.click(
      await screen.findByRole("button", { name: "Permanently delete" }),
    );
    await user.click(button("Delete opportunity and history"));
    await screen.findByText("No active opportunities yet");
    await act(async () => creation.resolve(item));
    await waitFor(() => expect(queryClient.isMutating()).toBe(0));
    expect(
      queryClient.getQueryData(detailQuery(item.id).queryKey),
    ).toBeUndefined();
    expect(screen.getByText("No active opportunities yet")).toBeVisible();
  });

  it("cannot edit a record reopened during deletion or keep showing it after deletion", async () => {
    const deletion = createDeferred<void>();
    let deleted = false;
    const { user, router } = setup("/" + item.id, (c) => {
      if (c.method === "delete") return deletion.promise;
      if (c.url === collection) return page([]);
      if (deleted) return fail(c, 404, {});
      return c.url?.endsWith("events/") ? page([]) : item;
    });
    await user.click(
      await screen.findByRole("button", { name: "Permanently delete" }),
    );
    await user.click(button("Delete opportunity and history"));
    await user.click(
      screen.getByRole("link", { name: /Back to opportunities/ }),
    );
    await act(() => router.navigate(listPath + "/" + item.id));
    expect(
      await screen.findByRole("button", { name: "Update progress" }),
    ).toBeDisabled();
    deleted = true;
    await act(async () => deletion.resolve());
    await screen.findByText(/no longer available/);
    expect(screen.queryByText(item.title)).toBeNull();
  });

  it("discards a delayed detail refresh after a successful archive", async () => {
    const refresh = createDeferred<Opportunity>();
    let stored = item;
    let delay = false;
    const { user, queryClient } = setup("/" + item.id, (c) => {
      if (c.url?.endsWith("events/")) return page([]);
      if (c.method === "post") {
        delay = false;
        stored = { ...item, archived_at: item.updated_at };
      }
      return delay ? refresh.promise : stored;
    });
    await screen.findByText(item.title);
    delay = true;
    const key = detailQuery(item.id).queryKey;
    const read = queryClient.refetchQueries({ queryKey: key });
    await user.click(button("Archive opportunity"));
    await screen.findByText("Opportunity archived.");
    await act(async () => {
      refresh.resolve(item);
      await read;
    });
    expect(queryClient.getQueryData(key)).toEqual(stored);
    expect(button("Restore opportunity")).toBeEnabled();
  });

  it.each([
    ["https://example.com/job", true],
    ["http://example.com/job", true],
    ["javascript:alert(1)", false],
    ["//example.com", false],
    ["https:///missing-host", false],
  ])("renders plain text and validates external link %s", async (url, safe) => {
    const notes = "<b>Private notes</b>";
    setup("/" + item.id, (c) =>
      c.url?.endsWith("events/")
        ? page([])
        : { ...item, posting_url: url, notes },
    );
    expect(await screen.findByText(notes)).toHaveTextContent(notes);
    const link = screen.queryByRole("link", { name: /Open job posting/ });
    if (safe) {
      expect(link).toHaveAttribute("href", url);
      expect(link).toHaveAttribute("rel", "noopener noreferrer");
    } else expect(link).not.toBeInTheDocument();
  });
});
