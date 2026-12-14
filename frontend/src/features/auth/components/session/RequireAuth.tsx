// SPDX-License-Identifier: AGPL-3.0-or-later
// File: frontend/src/features/auth/components/session/RequireAuth.tsx

import { useLayoutEffect, useState } from "react";
import { Navigate, Outlet, useLocation, useNavigate } from "react-router-dom";

import { useSession } from "../../hooks/useSession";

export function RequireAuth() {
  const { data: user } = useSession();
  const location = useLocation();
  const navigate = useNavigate();
  const [accountId, setAccountId] = useState(user?.id);
  const searchOwner = location.state?.searchOwner;

  // History can outlive the session. Tag filtered entries without changing
  // their URLs so Back and Forward can reject a different account's filters.
  useLayoutEffect(() => {
    if (
      user &&
      user.id === accountId &&
      location.search &&
      searchOwner === undefined
    ) {
      void navigate(location, {
        replace: true,
        state: { ...location.state, searchOwner: user.id },
      });
    }
  }, [accountId, location, navigate, searchOwner, user]);

  if (!user) {
    // Keep an initial deep link, but never replay another user's filters on login.
    const from =
      accountId === undefined && searchOwner === undefined
        ? location
        : { pathname: location.pathname };
    return <Navigate to="/login" replace state={{ from }} />;
  }

  if (
    user.id !== accountId ||
    (searchOwner !== undefined && searchOwner !== user.id)
  ) {
    // Replace the URL before mounting the next user's query observers.
    if (location.search || location.hash || location.state) {
      return <Navigate to={location.pathname} replace />;
    }
    setAccountId(user.id);
  }

  // Discard private form drafts and query observers on an account switch.
  return <Outlet key={user.id} />;
}
