import "server-only";

import { NextResponse } from "next/server";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import type { ZodType } from "zod";
import { createClient } from "@/lib/supabase/server";

export function jsonError(message: string, status: number, extra?: Record<string, unknown>) {
  return NextResponse.json({ error: message, ...extra }, { status });
}

type AuthOk = { ok: true; supabase: SupabaseClient; user: User };
type AuthNg = { ok: false; response: NextResponse };

/** 各 API の先頭で呼ぶ。getUser() でログインを検証し、未ログインなら 401 */
export async function requireUser(): Promise<AuthOk | AuthNg> {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) {
    return { ok: false, response: jsonError("ログインが必要です。", 401) };
  }
  return { ok: true, supabase, user: data.user };
}

/** 1分あたりの回数制限（DB 関数 check_rate_limit を使う） */
export const RATE_LIMITS = {
  chat: 12,
  explain: 10,
  write: 60,
  read: 120,
} as const;

export async function checkRateLimit(
  supabase: SupabaseClient,
  bucket: keyof typeof RATE_LIMITS,
): Promise<NextResponse | null> {
  const { data, error } = await supabase.rpc("check_rate_limit", {
    p_bucket: bucket,
    p_limit: RATE_LIMITS[bucket],
  });
  if (error) {
    console.error(`[rate-limit] check failed: code=${error.code}`);
    return jsonError("サーバーでエラーが発生しました。", 500);
  }
  if (data !== true) {
    return jsonError("短時間に操作が多すぎます。1分ほど待ってからお試しください。", 429);
  }
  return null;
}

export async function parseBody<T>(
  request: Request,
  schema: ZodType<T>,
): Promise<{ ok: true; data: T } | { ok: false; response: NextResponse }> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return { ok: false, response: jsonError("送信内容を読み取れませんでした。", 400) };
  }
  const result = schema.safeParse(raw);
  if (!result.success) {
    return {
      ok: false,
      response: jsonError("入力内容に誤りがあります。", 400, {
        issues: result.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
      }),
    };
  }
  return { ok: true, data: result.data };
}

/** DB エラーをログ用に要約（内容やキーは出さない） */
export function logDbError(where: string, error: { code?: string } | null) {
  console.error(`[db] ${where} failed: code=${error?.code ?? "unknown"}`);
}
