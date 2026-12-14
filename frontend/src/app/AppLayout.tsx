// SPDX-License-Identifier: AGPL-3.0-or-later
// File: frontend/src/app/AppLayout.tsx

import { useLayoutEffect, useRef } from "react";
import { Outlet, useLocation } from "react-router-dom";

import { Sidebar } from "./Sidebar";
import { TopBar } from "./TopBar";

export function AppLayout() {
  const main = useRef<HTMLElement>(null);
  const { pathname } = useLocation();
  useLayoutEffect(() => {
    if (main.current) main.current.scrollTop = 0;
  }, [pathname]);
  return (
    <div className="grid h-dvh grid-cols-[minmax(0,1fr)_auto] grid-rows-[auto_minmax(0,1fr)] bg-slate-50 text-slate-900 md:grid-cols-[13rem_minmax(0,1fr)]">
      <Sidebar />

      <TopBar />

      <main
        ref={main}
        className="col-span-2 overflow-auto md:col-span-1 px-4 py-6 sm:px-7 lg:p-9"
      >
        <Outlet />
      </main>
    </div>
  );
}
