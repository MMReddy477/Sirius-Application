"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import AdminDashboard from "./AdminDashboard";

function AdminDashboardRoute() {
  const searchParams = useSearchParams();
  const designPreview = searchParams.get("preview") === "1";
  const passwordRecoveryRequired = searchParams.get("recovery") === "1";
  const freshLoginRequired = designPreview || searchParams.get("reauth") === "1" || passwordRecoveryRequired;
  const requestedStyle = searchParams.get("login");
  const loginStyle = requestedStyle === "green" || requestedStyle === "wave" || requestedStyle === "dark" ? requestedStyle : "combined";
  return (
    <AdminDashboard
      key={freshLoginRequired ? "fresh-login" : "admin"}
      initialFreshLoginRequired={freshLoginRequired}
      initialPasswordRecoveryRequired={passwordRecoveryRequired}
      loginStyle={loginStyle}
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
