// SPDX-License-Identifier: AGPL-3.0-or-later
// File: frontend/src/features/jobs/opportunities/routes.tsx

import type { RouteObject } from "react-router-dom";

import { OpportunityDetailPage } from "./pages/OpportunityDetailPage";
import { OpportunityFormPage } from "./pages/OpportunityFormPage";
import { OpportunityListPage } from "./pages/OpportunityListPage";

export const opportunityRoutes: RouteObject[] = [
  {
    path: "opportunities",
    children: [
      { index: true, element: <OpportunityListPage /> },
      { path: "new", element: <OpportunityFormPage /> },
      { path: ":id", element: <OpportunityDetailPage /> },
      { path: ":id/edit", element: <OpportunityFormPage /> },
    ],
  },
];
