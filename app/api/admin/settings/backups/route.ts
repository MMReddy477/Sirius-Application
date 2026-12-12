import { connection, NextResponse } from "next/server";
import { getAdminSettingsContext, privateHeaders } from "@/src/lib/admin/settings-server";

type Backup = {
  id: number;
  status: string;
  inserted_at: string;
  is_physical_backup: boolean;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export async function GET() {
  await connection();
  try {
    const result = await getAdminSettingsContext();
    if ("response" in result) return result.response;

    const accessToken = process.env.SUPABASE_ACCESS_TOKEN;
    const configuredProjectRef = process.env.SUPABASE_PROJECT_REF;
    const projectUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    let projectRef = configuredProjectRef ?? "";
    if (!projectRef && projectUrl) {
      const hostname = new URL(projectUrl).hostname;
      if (hostname.endsWith(".supabase.co")) projectRef = hostname.slice(0, -".supabase.co".length);
    }
    if (!accessToken || !projectRef || !/^[a-z0-9-]+$/i.test(projectRef)) {
      return NextResponse.json(
        { error: { code: "backup_not_configured", message: "Set SUPABASE_ACCESS_TOKEN and SUPABASE_PROJECT_REF to load live backup status." } },
        { status: 503, headers: privateHeaders },
      );
    }

    const response = await fetch(
      `https://api.supabase.com/v1/projects/${encodeURIComponent(projectRef)}/database/backups`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        cache: "no-store",
        signal: AbortSignal.timeout(10000),
      },
    );
    if (!response.ok) {
      console.error("Supabase backup status request failed.", { status: response.status });
      return NextResponse.json(
        { error: { code: "backup_status_unavailable", message: "Supabase backup status is unavailable. Check the access token and backups_read permission." } },
        { status: 502, headers: privateHeaders },
      );
    }

    const payload: unknown = await response.json();
    if (!isRecord(payload) || typeof payload.walg_enabled !== "boolean"
      || typeof payload.pitr_enabled !== "boolean" || !Array.isArray(payload.backups)) {
      console.error("Supabase backup API returned an unexpected response.");
      return NextResponse.json(
        { error: { code: "backup_response_invalid", message: "Supabase returned an invalid backup status response." } },
        { status: 502, headers: privateHeaders },
      );
    }

    const backups = payload.backups.filter((backup): backup is Backup =>
      isRecord(backup)
      && typeof backup.id === "number"
      && typeof backup.status === "string"
      && typeof backup.inserted_at === "string"
      && typeof backup.is_physical_backup === "boolean",
    );
    const latestBackup = backups
      .filter(backup => backup.status === "COMPLETED")
      .sort((left, right) => Date.parse(right.inserted_at) - Date.parse(left.inserted_at))[0] ?? null;

    return NextResponse.json({
      walgEnabled: payload.walg_enabled,
      pitrEnabled: payload.pitr_enabled,
      latestBackup: latestBackup
        ? {
          insertedAt: latestBackup.inserted_at,
          isPhysical: latestBackup.is_physical_backup,
          status: latestBackup.status,
        }
        : null,
    }, { headers: privateHeaders });
  } catch (error) {
    console.error("Supabase backup status lookup failed.", error);
    return NextResponse.json(
      { error: { code: "backup_status_unavailable", message: "Backup status could not be loaded." } },
      { status: 500, headers: privateHeaders },
    );
  }
}
