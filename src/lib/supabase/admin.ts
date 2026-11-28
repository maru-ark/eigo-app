import "server-only";

import { createClient } from "@supabase/supabase-js";

/**
 * RLS を通らない管理用クライアント。通知の定期処理だけで使う。
 * SUPABASE_SERVICE_ROLE_KEY はブラウザに絶対に出さないこと。
 */
export function createAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase admin is not configured");
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
