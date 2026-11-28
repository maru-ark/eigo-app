import { NextResponse } from "next/server";
import { z } from "zod";
import { checkRateLimit, jsonError, logDbError, parseBody, requireUser } from "@/lib/api";
import { vocabUpdateSchema } from "@/lib/validation";
import { VOCAB_COLUMNS } from "@/lib/vocab";

export async function PATCH(request: Request, ctx: RouteContext<"/api/vocabulary/[id]">) {
  const auth = await requireUser();
  if (!auth.ok) return auth.response;
  const limited = await checkRateLimit(auth.supabase, "write");
  if (limited) return limited;

  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return jsonError("見つかりません。", 404);

  const parsed = await parseBody(request, vocabUpdateSchema);
  if (!parsed.ok) return parsed.response;

  const { data, error } = await auth.supabase
    .from("vocabulary_items")
    .update(parsed.data)
    .eq("id", id)
    .select(VOCAB_COLUMNS)
    .maybeSingle();
  if (error) {
    if (error.code === "23505") return jsonError("同じ表現がすでに登録されています。", 409);
    logDbError("vocab update", error);
    return jsonError("更新できませんでした。", 500);
  }
  if (!data) return jsonError("見つかりません。", 404);
  return NextResponse.json({ item: data });
}

export async function DELETE(_request: Request, ctx: RouteContext<"/api/vocabulary/[id]">) {
  const auth = await requireUser();
  if (!auth.ok) return auth.response;
  const limited = await checkRateLimit(auth.supabase, "write");
  if (limited) return limited;

  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return jsonError("見つかりません。", 404);

  const { error } = await auth.supabase.from("vocabulary_items").delete().eq("id", id);
  if (error) {
    logDbError("vocab delete", error);
    return jsonError("削除できませんでした。", 500);
  }
  return NextResponse.json({ ok: true });
}
