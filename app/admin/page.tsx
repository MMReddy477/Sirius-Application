"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import AdminDashboard from "./AdminDashboard";

function AdminDashboardRoute() {
  const searchParams = useSearchParams();
  const freshLoginRequired = searchParams.get("reauth") === "1";
  return (
    <AdminDashboard
      key={freshLoginRequired ? "fresh-login" : "admin"}
      initialFreshLoginRequired={freshLoginRequired}
    />
  );
}

export default function AdminPage() {
  return (
    <Suspense fallback={<main aria-busy="true"><p>Checking admin access…</p></main>}>
      <AdminDashboardRoute />
    </Suspense>
  );
}
