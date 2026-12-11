import "server-only";

import { createClient } from "@supabase/supabase-js";
import { getSupabasePublicConfig } from "./config";

export class SupabaseServiceConfigurationError extends Error {
  constructor() {
    super("Set SUPABASE_SERVICE_ROLE_KEY in the server environment to enable user administration.");
    this.name = "SupabaseServiceConfigurationError";
  }
}

export function createSupabaseServiceClient() {
  const config = getSupabasePublicConfig();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!config || !serviceRoleKey) throw new SupabaseServiceConfigurationError();

  return createClient(config.url, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}
