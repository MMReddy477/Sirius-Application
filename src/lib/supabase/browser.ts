"use client";

import { createBrowserClient } from "@supabase/ssr";
import { getSupabasePublicConfig, supabaseConfigurationMessage } from "./config";

export function createAuthenticatedSupabaseBrowserClient() {
  const config = getSupabasePublicConfig();
  if (!config) throw new Error(supabaseConfigurationMessage);
  return createBrowserClient(config.url, config.key);
}
