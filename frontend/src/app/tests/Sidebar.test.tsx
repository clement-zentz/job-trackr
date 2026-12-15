// SPDX-License-Identifier: AGPL-3.0-or-later
// File: frontend/src/app/tests/Sidebar.test.tsx

import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import { Sidebar } from "../Sidebar";

function renderSidebar() {
  render(
    <MemoryRouter>
      <Sidebar />
    </MemoryRouter>,
  );
}

describe("Sidebar", () => {
  it("links the app name to the index route", () => {
    renderSidebar();

    expect(screen.getByRole("link", { name: "Job Trackr" })).toHaveAttribute(
      "href",
      "/",
    );
  });

  it("shows only opportunities and account in the main navigation", () => {
    renderSidebar();

    const navigation = within(
      screen.getByRole("navigation", { name: "Main navigation" }),
    );
    expect(navigation.getAllByRole("link")).toHaveLength(2);
    expect(
      navigation.getByRole("link", { name: "Opportunities" }),
    ).toHaveAttribute("href", "/jobs/opportunities");
    expect(navigation.getByRole("link", { name: "Account" })).toHaveAttribute(
      "href",
      "/account",
    );
  });
});
