import { createClient, SupabaseClient } from "@supabase/supabase-js";
import WebSocket from "ws";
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
    // supabase-js crea un cliente Realtime aunque no lo usemos. En Node 20/22
    // necesita un transporte WebSocket; `ws` evita depender del global nativo.
    realtime: {
      transport: WebSocket as unknown as typeof globalThis.WebSocket,
    },
  });

  return _client;
}

export const STORAGE_BUCKETS = {
  voices: env.SUPABASE_BUCKET_VOICES,
  whatsapp: env.SUPABASE_BUCKET_WHATSAPP,
  processed: env.SUPABASE_BUCKET_PROCESSED,
} as const;
