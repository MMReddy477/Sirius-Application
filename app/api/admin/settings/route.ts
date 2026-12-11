import { NextResponse, type NextRequest } from "next/server";
import { getAdminSettingsContext, privateHeaders } from "@/src/lib/admin/settings-server";
import {
  createSupabaseServiceClient,
  SupabaseServiceConfigurationError,
} from "@/src/lib/supabase/service-client";

const notificationKeys = [
  "maintenanceDue",
  "expenseApproval",
  "amcRenewal",
  "monthlyAccount",
  "generalNotices",
] as const;

type NotificationPreferences = Record<(typeof notificationKeys)[number], boolean>;
type MemberRow = { user_id: string; role: string; is_active: boolean };

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validNotifications(value: unknown): value is NotificationPreferences {
  if (!isRecord(value)) return false;
  return notificationKeys.every(key => typeof value[key] === "boolean");
}

function validMonth(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

export async function GET() {
  try {
    const result = await getAdminSettingsContext();
    if ("response" in result) return result.response;
    const { supabase, apartmentId, userId, role } = result.context;
    const { error: initializeError } = await supabase.rpc("ensure_apartment_settings", {
      p_apartment_id: apartmentId,
    });
    if (initializeError) {
      console.error("Settings initialization failed.", initializeError);
      if (initializeError.code === "PGRST202" || initializeError.code === "42883") {
        return NextResponse.json(
          { error: { code: "settings_migration_missing", message: "Apply supabase/migrations/20261208140000_persistent_apartment_settings.sql to this Supabase project, then retry." } },
          { status: 503, headers: privateHeaders },
        );
      }
      if (initializeError.code === "42501") {
        return NextResponse.json(
          { error: { code: "settings_admin_required", message: "Apartment settings could not be initialized. Confirm this account has an active Admin or Super Admin role." } },
          { status: 403, headers: privateHeaders },
        );
      }
      return NextResponse.json(
        { error: { code: "settings_initialization_failed", message: "Apartment settings could not be initialized. Check the server logs for the database error." } },
        { status: 503, headers: privateHeaders },
      );
    }

    const [
      { data: apartment, error: apartmentError },
      { data: settings, error: settingsError },
      { data: memberRows, error: membersError },
    ] = await Promise.all([
      supabase
        .from("apartments")
        .select("id,name,location,maintenance_rate_paise")
        .eq("id", apartmentId)
        .single(),
      supabase
        .from("apartment_settings")
        .select("effective_from,auto_create_monthly_bills,financial_year_start,notification_preferences,whatsapp_reminders_enabled,whatsapp_reminder_days,whatsapp_include_pending_flats,approval_workflow_enabled")
        .eq("apartment_id", apartmentId)
        .maybeSingle(),
      supabase
        .from("apartment_memberships")
        .select("user_id,role,is_active")
        .eq("apartment_id", apartmentId)
        .order("created_at"),
    ]);

    if (apartmentError || settingsError || membersError || !apartment || !settings) {
      console.error("Settings read failed.", { apartmentError, settingsError, membersError });
      return NextResponse.json(
        { error: { code: "settings_read_failed", message: "Settings could not be loaded. Confirm the latest Supabase migration is applied and the account has active Admin access." } },
        { status: 503, headers: privateHeaders },
      );
    }

    let users: { id: string; email: string | null; role: string; active: boolean }[] = [];
    let userDirectoryMessage: string | null = null;
    try {
      const admin = createSupabaseServiceClient();
      const identities = await Promise.all((memberRows as MemberRow[]).map(async member => {
        const { data, error } = await admin.auth.admin.getUserById(member.user_id);
        if (error) throw error;
        return { member, email: data.user.email ?? null };
      }));
      users = identities.map(({ member, email }) => ({
        id: member.user_id,
        email,
        role: member.role,
        active: member.is_active,
      }));
    } catch (error) {
      if (error instanceof SupabaseServiceConfigurationError) {
        userDirectoryMessage = error.message;
      } else {
        console.error("Settings user directory lookup failed.", error);
        userDirectoryMessage = "The user directory could not be loaded. Check Supabase Auth admin permissions.";
      }
    }

    if (!validNotifications(settings.notification_preferences)) {
      console.error("Stored settings contain invalid notification preferences.");
      return NextResponse.json(
        { error: { code: "settings_invalid", message: "Stored notification preferences are invalid." } },
        { status: 503, headers: privateHeaders },
      );
    }

    return NextResponse.json({
      settings: {
        name: apartment.name,
        location: apartment.location,
        monthlyRatePaise: String(apartment.maintenance_rate_paise ?? "0"),
        effectiveFrom: String(settings.effective_from).slice(0, 7),
        autoCreateMonthlyBills: settings.auto_create_monthly_bills,
        financialYearStart: String(settings.financial_year_start),
        notificationPreferences: settings.notification_preferences,
        whatsappRemindersEnabled: settings.whatsapp_reminders_enabled,
        whatsappReminderDays: settings.whatsapp_reminder_days,
        whatsappIncludePendingFlats: settings.whatsapp_include_pending_flats,
        approvalWorkflowEnabled: settings.approval_workflow_enabled,
      },
      users,
      userDirectoryMessage,
      currentUserId: userId,
      currentUserRole: role,
    }, { headers: privateHeaders });
  } catch (error) {
    console.error("Settings request failed.", error);
    return NextResponse.json(
      { error: { code: "settings_request_failed", message: "Settings could not be loaded." } },
      { status: 500, headers: privateHeaders },
    );
  }
}

export async function PUT(request: NextRequest) {
  try {
    const result = await getAdminSettingsContext();
    if ("response" in result) return result.response;
    const { supabase, apartmentId } = result.context;

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: { code: "invalid_request", message: "Submit settings as valid JSON." } },
        { status: 400, headers: privateHeaders },
      );
    }
    if (!isRecord(body)) {
      return NextResponse.json(
        { error: { code: "invalid_request", message: "Settings fields are required." } },
        { status: 400, headers: privateHeaders },
      );
    }

    const {
      name,
      location,
      monthlyRatePaise,
      effectiveFrom,
      autoCreateMonthlyBills,
      financialYearStart,
      notificationPreferences,
      whatsappRemindersEnabled,
      whatsappReminderDays,
      whatsappIncludePendingFlats,
      approvalWorkflowEnabled,
    } = body;

    if (
      typeof name !== "string" || !name.trim() || name.trim().length > 120
      || typeof location !== "string" || location.length > 240
      || typeof monthlyRatePaise !== "string" || !/^(0|[1-9]\d*)$/.test(monthlyRatePaise)
      || BigInt(monthlyRatePaise) > 9223372036854775807n
      || !validMonth(effectiveFrom)
      || typeof autoCreateMonthlyBills !== "boolean"
      || typeof financialYearStart !== "string" || !/^\d{4}-(0[1-9]|1[0-2])-01$/.test(financialYearStart)
      || !validNotifications(notificationPreferences)
      || typeof whatsappRemindersEnabled !== "boolean"
      || !Number.isInteger(whatsappReminderDays) || Number(whatsappReminderDays) < 1 || Number(whatsappReminderDays) > 30
      || typeof whatsappIncludePendingFlats !== "boolean"
      || typeof approvalWorkflowEnabled !== "boolean"
    ) {
      return NextResponse.json(
        { error: { code: "invalid_settings", message: "Enter valid apartment details and settings before saving." } },
        { status: 400, headers: privateHeaders },
      );
    }

    const { error } = await supabase.rpc("save_apartment_settings_and_apply_rate_to_all_flats", {
      p_apartment_id: apartmentId,
      p_name: name.trim(),
      p_location: location.trim(),
      p_monthly_rate_paise: monthlyRatePaise,
      p_effective_from: `${effectiveFrom}-01`,
      p_auto_create_monthly_bills: autoCreateMonthlyBills,
      p_financial_year_start: financialYearStart,
      p_notification_preferences: notificationPreferences,
      p_whatsapp_reminders_enabled: whatsappRemindersEnabled,
      p_whatsapp_reminder_days: Number(whatsappReminderDays),
      p_whatsapp_include_pending_flats: whatsappIncludePendingFlats,
      p_approval_workflow_enabled: approvalWorkflowEnabled,
    });
    if (error) {
      console.error("Settings save failed.", error);
      if (error.code === "PGRST202" || error.code === "42883") {
        return NextResponse.json(
          { error: { code: "settings_rate_migration_missing", message: "Apply supabase/migrations/20261208160000_apply_default_maintenance_rate_to_all_flats.sql to this Supabase project, then retry." } },
          { status: 503, headers: privateHeaders },
        );
      }
      return NextResponse.json(
        { error: { code: "settings_save_failed", message: "Settings were not saved. Confirm your permissions and database migration status." } },
        { status: 409, headers: privateHeaders },
      );
    }
    return NextResponse.json({ saved: true }, { headers: privateHeaders });
  } catch (error) {
    console.error("Settings save request failed.", error);
    return NextResponse.json(
      { error: { code: "settings_save_failed", message: "Settings could not be saved." } },
      { status: 500, headers: privateHeaders },
    );
  }
}
