// SPDX-License-Identifier: AGPL-3.0-or-later
// File: frontend/src/app/Sidebar.tsx

import { useRef, useState } from "react";
import { Link, NavLink } from "react-router-dom";

const navItems = [
  { to: "/jobs/opportunities", label: "Opportunities" },
  { to: "/jobs/postings", label: "Job Postings" },
  { to: "/jobs/candidacies", label: "Job Candidacies" },
  { to: "/account", label: "Account" },
];

export function Sidebar() {
  const [expanded, setExpanded] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  return (
    <aside
      className="relative flex items-center justify-between gap-2 border-b border-slate-200 bg-white pl-4 md:row-span-2 md:block md:border-r md:p-4"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget))
          setExpanded(false);
      }}
      onKeyDown={(event) => {
        if (expanded && event.key === "Escape") {
          setExpanded(false);
          toggle.current?.focus();
        }
      }}
    >
      <Link
        onClick={() => setExpanded(false)}
        to="/"
        className="inline-flex items-center gap-2 text-lg font-semibold tracking-tight md:mb-8"
      >
        <span
          aria-hidden="true"
          className="grid size-8 place-items-center rounded-lg bg-teal-800 text-sm font-bold text-white"
        >
          JT
        </span>
        Job Trackr
      </Link>

      <button
        ref={toggle}
        type="button"
        className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium md:hidden"
        aria-expanded={expanded}
        aria-controls="primary-nav"
        onClick={() => setExpanded(!expanded)}
      >
        Menu
      </button>
      <nav
        id="primary-nav"
        aria-label="Main navigation"
        className={`${expanded ? "flex" : "hidden"} absolute top-full left-0 z-10 w-full flex-col gap-1 rounded-b-xl border border-slate-200 bg-white p-2 shadow-lg md:static md:flex md:border-0 md:p-0 md:shadow-none`}
      >
        {navItems.map(({ to, label }) => (
          <NavLink
            onClick={() => setExpanded(false)}
            key={to}
            to={to}
            className={({ isActive }) =>
              [
                "block shrink-0 rounded-lg px-3 py-2 text-sm",
                isActive
                  ? "bg-teal-50 font-semibold text-teal-900"
                  : "text-gray-600 hover:bg-gray-100",
              ].join(" ")
            }
          >
            {label}
          </NavLink>
        ))}
      </nav>
    </aside>
  );
}
