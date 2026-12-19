"use client";

import { useRouter } from "next/navigation";
import CommunityDashboard from "./CommunityDashboard";

export default function Home() {
  const router = useRouter();

  return <CommunityDashboard onLogin={() => router.push("/admin?reauth=1")} />;
}
