import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { assertSupabaseConfigured, env } from "../config/env";

let _client: SupabaseClient | null = null;

export function getSupabaseAdmin(): SupabaseClient {
  assertSupabaseConfigured();
  if (_client) return _client;

  _client = createClient(env.SUPABASE_URL!, env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });

  return _client;
}

export const STORAGE_BUCKETS = {
  voices: env.SUPABASE_BUCKET_VOICES,
  whatsapp: env.SUPABASE_BUCKET_WHATSAPP,
  processed: env.SUPABASE_BUCKET_PROCESSED,
} as const;
