import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export const DEMO_MODE = process.env.NEXT_PUBLIC_DEMO_MODE === '1';

let client: SupabaseClient | null = null;

/** Browser client (anon key only; RLS protects data). Lazy so builds work without env. */
export function getSupabase(): SupabaseClient {
  if (client) return client;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error('Missing NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY');
  client = createClient(url, key, { auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
  return client;
}
