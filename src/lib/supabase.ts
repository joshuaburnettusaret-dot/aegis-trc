import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { previewClient } from './previewClient';

/** True in the view-only preview build: demo data in the browser, no backend. */
export const IS_PREVIEW = import.meta.env.VITE_PREVIEW === 'true';

declare global {
  interface Window {
    __AEGIS_ENV__?: { supabaseAnonKey?: string; supabaseUrl?: string };
  }
}

/**
 * Browser Supabase client.
 *
 * In the self-hosted stack the web container serves the app and proxies /auth/v1 and /rest/v1,
 * so the API URL is the page's own origin and the public anon key comes from /env.js at runtime.
 * In local development, VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are used instead.
 */
function resolveConfig() {
  const runtime = typeof window !== 'undefined' ? window.__AEGIS_ENV__ : undefined;
  const url =
    runtime?.supabaseUrl ||
    import.meta.env.VITE_SUPABASE_URL ||
    (typeof window !== 'undefined' ? window.location.origin : '');
  const anonKey = runtime?.supabaseAnonKey || import.meta.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new Error('Supabase is not configured: missing API URL or anon key');
  }
  return { url, anonKey };
}

let client: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient {
  if (IS_PREVIEW) return previewClient as unknown as SupabaseClient;
  if (!client) {
    const { url, anonKey } = resolveConfig();
    client = createClient(url, anonKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    });
  }
  return client;
}
