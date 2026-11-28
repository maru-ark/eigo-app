import { NextResponse } from "next/server";
import { checkRateLimit, jsonError, logDbError, parseBody, requireUser } from "@/lib/api";
import { loadSettings } from "@/lib/settings";
import { settingsUpdateSchema } from "@/lib/validation";

export async function GET() {
  const auth = await requireUser();
  if (!auth.ok) return auth.response;
  const limited = await checkRateLimit(auth.supabase, "read");
  if (limited) return limited;

  const settings = await loadSettings(auth.supabase, auth.user.id);
  return NextResponse.json({ settings, email: auth.user.email ?? null });
}

export async function PUT(request: Request) {
  const auth = await requireUser();
  if (!auth.ok) return auth.response;
  const limited = await checkRateLimit(auth.supabase, "write");
  if (limited) return limited;

  const parsed = await parseBody(request, settingsUpdateSchema);
  if (!parsed.ok) return parsed.response;

  const { error } = await auth.supabase
    .from("user_settings")
    .upsert({ user_id: auth.user.id, ...parsed.data }, { onConflict: "user_id" });
  if (error) {
    logDbError("settings upsert", error);
    return jsonError("設定を保存できませんでした。", 500);
  }
  const settings = await loadSettings(auth.supabase, auth.user.id);
  return NextResponse.json({ settings });
}
