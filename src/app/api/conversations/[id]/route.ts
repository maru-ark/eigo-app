import { NextResponse } from "next/server";
import { z } from "zod";
import { checkRateLimit, jsonError, logDbError, requireUser } from "@/lib/api";

export async function GET(_request: Request, ctx: RouteContext<"/api/conversations/[id]">) {
  const auth = await requireUser();
  if (!auth.ok) return auth.response;
  const limited = await checkRateLimit(auth.supabase, "read");
  if (limited) return limited;

  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return jsonError("会話が見つかりません。", 404);

  const { data: conversation } = await auth.supabase
    .from("conversations")
    .select("id, mode, title, created_at, updated_at")
    .eq("id", id)
    .maybeSingle();
  if (!conversation) return jsonError("会話が見つかりません。", 404);

  const { data: messages, error } = await auth.supabase
    .from("messages")
    .select("id, role, content, created_at")
    .eq("conversation_id", id)
    .order("created_at", { ascending: true })
    .limit(500);
  if (error) {
    logDbError("messages list", error);
    return jsonError("メッセージを読み込めませんでした。", 500);
  }
  return NextResponse.json({ conversation, messages });
}

export async function DELETE(_request: Request, ctx: RouteContext<"/api/conversations/[id]">) {
  const auth = await requireUser();
  if (!auth.ok) return auth.response;
  const limited = await checkRateLimit(auth.supabase, "write");
  if (limited) return limited;

  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return jsonError("会話が見つかりません。", 404);
  const { error } = await auth.supabase.from("conversations").delete().eq("id", id);
  if (error) {
    logDbError("conversation delete", error);
    return jsonError("会話を削除できませんでした。", 500);
  }
  return NextResponse.json({ ok: true });
}
