import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { getSupabasePublicConfig, supabaseConfigurationMessage } from "./config";

export class SupabaseConfigurationError extends Error {
  constructor() {
    super(supabaseConfigurationMessage);
    this.name = "SupabaseConfigurationError";
  }
}

export async function createAuthenticatedSupabaseClient() {
  const config = getSupabasePublicConfig();
  if (!config) throw new SupabaseConfigurationError();

  const cookieStore = await cookies();
  return createServerClient(config.url, config.key, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value, options }) => {
          cookieStore.set(name, value, options);
        });
      },
    },
  });
}

export async function getVerifiedSupabaseUser(supabase: SupabaseClient) {
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) return { user: null, error: sessionError };
  if (!sessionData.session) return { user: null, error: null };

  const { data, error } = await supabase.auth.getUser();
  return { user: data.user, error };
}
