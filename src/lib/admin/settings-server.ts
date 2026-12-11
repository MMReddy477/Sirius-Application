import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  createAuthenticatedSupabaseClient,
  getVerifiedSupabaseUser,
  SupabaseConfigurationError,
} from "@/src/lib/supabase/server";

const privateHeaders = { "Cache-Control": "private, no-store" };

export type AdminSettingsContext = {
  supabase: SupabaseClient;
  apartmentId: string;
  userId: string;
  role: "super_admin" | "admin";
};

export async function getAdminSettingsContext(): Promise<
  { context: AdminSettingsContext } | { response: NextResponse }
> {
  let supabase: SupabaseClient;
  try {
    supabase = await createAuthenticatedSupabaseClient();
  } catch (error) {
    if (error instanceof SupabaseConfigurationError) {
      return {
        response: NextResponse.json(
          { error: { code: "supabase_not_configured", message: error.message } },
          { status: 503, headers: privateHeaders },
        ),
      };
    }
    throw error;
  }

  const { user, error: userError } = await getVerifiedSupabaseUser(supabase);
  if (userError) {
    console.error("Settings authentication lookup failed.", userError);
    return {
      response: NextResponse.json(
        { error: { code: "authentication_unavailable", message: "Admin authentication could not be checked." } },
        { status: 503, headers: privateHeaders },
      ),
    };
  }
  if (!user) {
    return {
      response: NextResponse.json(
        { error: { code: "sign_in_required", message: "Sign in with an authorized admin account to manage settings." } },
        { status: 401, headers: privateHeaders },
      ),
    };
  }

  const { data: apartments, error: apartmentError } = await supabase
    .from("apartments")
    .select("id")
    .limit(2);
  if (apartmentError) {
    console.error("Settings apartment lookup failed.", apartmentError);
    return {
      response: NextResponse.json(
        { error: { code: "apartment_lookup_failed", message: "Authorized apartment records could not be loaded." } },
        { status: 503, headers: privateHeaders },
      ),
    };
  }
  if (!apartments?.length) {
    return {
      response: NextResponse.json(
        { error: { code: "apartment_access_required", message: "This account has no apartment membership." } },
        { status: 403, headers: privateHeaders },
      ),
    };
  }
  if (apartments.length !== 1) {
    return {
      response: NextResponse.json(
        { error: { code: "apartment_selection_required", message: "This account belongs to more than one apartment." } },
        { status: 409, headers: privateHeaders },
      ),
    };
  }

  const apartmentId = apartments[0].id;
  const { data: isSuperAdmin, error: superAdminError } = await supabase.rpc("has_apartment_role", {
    target_apartment_id: apartmentId,
    allowed_roles: ["super_admin"],
  });
  const { data: isAdmin, error: adminError } = await supabase.rpc("has_apartment_role", {
    target_apartment_id: apartmentId,
    allowed_roles: ["admin"],
  });
  if (superAdminError || adminError) {
    console.error("Settings role lookup failed.", { superAdminError, adminError });
    return {
      response: NextResponse.json(
        { error: { code: "role_lookup_failed", message: "Admin permissions could not be checked." } },
        { status: 503, headers: privateHeaders },
      ),
    };
  }
  if (!isSuperAdmin && !isAdmin) {
    return {
      response: NextResponse.json(
        { error: { code: "admin_required", message: "Only apartment admins can manage settings." } },
        { status: 403, headers: privateHeaders },
      ),
    };
  }

  return {
    context: {
      supabase,
      apartmentId,
      userId: user.id,
      role: isSuperAdmin ? "super_admin" : "admin",
    },
  };
}

export { privateHeaders };
