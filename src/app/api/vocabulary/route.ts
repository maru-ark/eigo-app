import { NextResponse } from "next/server";
import { checkRateLimit, jsonError, logDbError, parseBody, requireUser } from "@/lib/api";
import { vocabCreateSchema } from "@/lib/validation";
import { VOCAB_COLUMNS } from "@/lib/vocab";

export async function GET() {
  const auth = await requireUser();
  if (!auth.ok) return auth.response;
  const limited = await checkRateLimit(auth.supabase, "read");
  if (limited) return limited;

  const { data, error } = await auth.supabase
    .from("vocabulary_items")
    .select(VOCAB_COLUMNS)
    .order("created_at", { ascending: false })
    .limit(1000);
  if (error) {
    logDbError("vocab list", error);
    return jsonError("単語帳を読み込めませんでした。", 500);
  }
  return NextResponse.json({ items: data });
}

export async function POST(request: Request) {
  const auth = await requireUser();
  if (!auth.ok) return auth.response;
  const limited = await checkRateLimit(auth.supabase, "write");
  if (limited) return limited;

  const parsed = await parseBody(request, vocabCreateSchema);
  if (!parsed.ok) return parsed.response;

  const { data, error } = await auth.supabase
    .from("vocabulary_items")
    .insert({ ...parsed.data, user_id: auth.user.id })
    .select(VOCAB_COLUMNS)
    .single();

  if (error) {
    if (error.code === "23505") {
      return jsonError("この表現はすでに単語帳に登録されています。", 409);
    }
    if (error.code === "23503") {
      return NextResponse.json(
        { error: "元のメッセージが見つかりませんでした。" },
        { status: 400 },
      );
    }
    logDbError("vocab insert", error);
    return jsonError("単語帳に登録できませんでした。", 500);
  }
  return NextResponse.json({ item: data }, { status: 201 });
}
