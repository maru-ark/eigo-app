import { NextResponse } from "next/server";
import { checkRateLimit, jsonError, logDbError, requireUser } from "@/lib/api";

export async function GET() {
  const auth = await requireUser();
  if (!auth.ok) return auth.response;
  const limited = await checkRateLimit(auth.supabase, "read");
  if (limited) return limited;

  const { data, error } = await auth.supabase
    .from("conversations")
    .select("id, mode, title, created_at, updated_at")
    .order("updated_at", { ascending: false })
    .limit(50);
  if (error) {
    logDbError("conversations list", error);
    return jsonError("会話の一覧を読み込めませんでした。", 500);
  }
  return NextResponse.json({ conversations: data });
}
