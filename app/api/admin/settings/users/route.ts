import { NextResponse, type NextRequest } from "next/server";
import { getAdminSettingsContext, privateHeaders } from "@/src/lib/admin/settings-server";
import {
  createSupabaseServiceClient,
  SupabaseServiceConfigurationError,
} from "@/src/lib/supabase/service-client";

const allowedRoles = new Set(["super_admin", "admin", "treasurer", "committee", "viewer"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export async function POST(request: NextRequest) {
  try {
    const result = await getAdminSettingsContext();
    if ("response" in result) return result.response;
    const { supabase, apartmentId, userId, role } = result.context;
    if (role !== "super_admin") {
      return NextResponse.json(
        { error: { code: "super_admin_required", message: "Only a Super Admin can invite or change apartment users." } },
        { status: 403, headers: privateHeaders },
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: { code: "invalid_request", message: "Submit a valid user invitation." } },
        { status: 400, headers: privateHeaders },
      );
    }
    if (!isRecord(body)) {
      return NextResponse.json(
        { error: { code: "invalid_request", message: "An email address, name, and role are required." } },
        { status: 400, headers: privateHeaders },
      );
    }

    const action = typeof body.action === "string" ? body.action : "invite";
    if (action === "update_role" || action === "deactivate" || action === "activate") {
      const targetUserId = typeof body.userId === "string" ? body.userId : "";
      const requestedRole = typeof body.role === "string" ? body.role : "";
      if (
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(targetUserId)
        || (action === "update_role" && !allowedRoles.has(requestedRole))
      ) {
        return NextResponse.json(
          { error: { code: "invalid_membership", message: "Select a valid apartment user and role." } },
          { status: 400, headers: privateHeaders },
        );
      }
      if (targetUserId === userId) {
        return NextResponse.json(
          { error: { code: "self_membership_change_blocked", message: "You cannot change or deactivate your own Super Admin access." } },
          { status: 409, headers: privateHeaders },
        );
      }

      const { data: target, error: targetError } = await supabase
        .from("apartment_memberships")
        .select("role,is_active")
        .eq("apartment_id", apartmentId)
        .eq("user_id", targetUserId)
        .maybeSingle();
      if (targetError || !target) {
        console.error("Apartment membership lookup failed.", targetError);
        return NextResponse.json(
          { error: { code: "membership_not_found", message: "The apartment user could not be found." } },
          { status: 404, headers: privateHeaders },
        );
      }
      const { error: updateError } = await supabase.rpc("update_apartment_membership", {
        p_apartment_id: apartmentId,
        p_user_id: targetUserId,
        p_role: action === "update_role" ? requestedRole : target.role,
        p_is_active: action === "deactivate" ? false : action === "activate" ? true : target.is_active,
      });
      if (updateError) {
        console.error("Apartment membership update failed.", updateError);
        return NextResponse.json(
          {
            error: {
              code: updateError.message.includes("At least one active Super Admin")
                ? "last_super_admin" : "membership_update_failed",
              message: updateError.message.includes("At least one active Super Admin")
                ? "At least one active Super Admin must remain in the apartment."
                : "The apartment user's access was not updated.",
            },
          },
          { status: updateError.message.includes("At least one active Super Admin") ? 409 : 503, headers: privateHeaders },
        );
      }
      return NextResponse.json({ updated: true }, { headers: privateHeaders });
    }

    if (action !== "invite") {
      return NextResponse.json(
        { error: { code: "unsupported_action", message: "That user administration action is not supported." } },
        { status: 400, headers: privateHeaders },
      );
    }

    let admin;
    try {
      admin = createSupabaseServiceClient();
    } catch (error) {
      if (error instanceof SupabaseServiceConfigurationError) {
        return NextResponse.json(
          { error: { code: "user_admin_not_configured", message: error.message } },
          { status: 503, headers: privateHeaders },
        );
      }
      throw error;
    }

    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const requestedRole = typeof body.role === "string" ? body.role : "";
    if (
      email.length > 254
      || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
      || name.length > 120
      || !allowedRoles.has(requestedRole)
    ) {
      return NextResponse.json(
        { error: { code: "invalid_invitation", message: "Enter a valid email address, name, and apartment role." } },
        { status: 400, headers: privateHeaders },
      );
    }

    const { data: userList, error: userListError } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
    if (userListError) {
      console.error("Apartment user lookup failed.", { status: userListError.status, code: userListError.code });
      return NextResponse.json(
        { error: { code: "user_lookup_failed", message: "The account directory could not be checked." } },
        { status: 503, headers: privateHeaders },
      );
    }
    const existingUser = userList.users.find(user => user.email?.toLowerCase() === email);
    let targetUserId = existingUser?.id ?? "";
    let invited = false;
    if (!targetUserId) {
      const { data: invitation, error: inviteError } = await admin.auth.admin.inviteUserByEmail(email, {
        data: { display_name: name },
      });
      if (inviteError || !invitation.user) {
        console.error("Apartment user invitation failed.", { status: inviteError?.status, code: inviteError?.code });
        return NextResponse.json(
          { error: { code: "user_invitation_failed", message: "The invitation could not be sent. Check the email provider and invitation configuration." } },
          { status: inviteError?.status === 422 ? 409 : 502, headers: privateHeaders },
        );
      }
      targetUserId = invitation.user.id;
      invited = true;
    }

    const { error: membershipError } = await admin
      .from("apartment_memberships")
      .upsert({
        apartment_id: apartmentId,
        user_id: targetUserId,
        role: requestedRole,
        is_active: true,
      }, { onConflict: "apartment_id,user_id" });
    if (membershipError) {
      console.error("Apartment membership assignment failed after inviting a user.", membershipError);
      return NextResponse.json(
        { error: { code: "membership_assignment_failed", message: "The invitation was sent, but apartment access was not assigned. Contact the project administrator before inviting this email again." } },
        { status: 503, headers: privateHeaders },
      );
    }

    return NextResponse.json({ invited, assigned: true }, { status: invited ? 201 : 200, headers: privateHeaders });
  } catch (error) {
    console.error("Apartment user invitation request failed.", error);
    return NextResponse.json(
      { error: { code: "user_invitation_failed", message: "The apartment user could not be invited." } },
      { status: 500, headers: privateHeaders },
    );
  }
}
