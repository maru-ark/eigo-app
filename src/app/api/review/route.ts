import { NextResponse, type NextRequest } from "next/server";
import { checkRateLimit, jsonError, logDbError, parseBody, requireUser } from "@/lib/api";
import { nextReview } from "@/lib/sm2";
import { reviewModeSchema, reviewRequestSchema } from "@/lib/validation";
import { VOCAB_COLUMNS } from "@/lib/vocab";
import { orderByIds, selectWeakItemIds, summarizeMistakes } from "@/lib/weak";
import { fetchMistakeRecords } from "@/lib/weak-server";

/**
 * 復習する語句
 * - ?mode=due（既定）: 期限が来たもの
 * - ?mode=weak: 直近30日に「もう一度」を押したもの（期日は問わない。間違いが多い順）
 */
export async function GET(request: NextRequest) {
  const auth = await requireUser();
  if (!auth.ok) return auth.response;
  const limited = await checkRateLimit(auth.supabase, "read");
  if (limited) return limited;

  const mode = reviewModeSchema.safeParse(request.nextUrl.searchParams.get("mode") ?? undefined);
  if (!mode.success) return jsonError("入力内容に誤りがあります。", 400);

  if (mode.data === "weak") {
    const mistakes = await fetchMistakeRecords(auth.supabase);
    if (!mistakes.ok) {
      logDbError("review weak mistakes", mistakes.error);
      return jsonError("復習リストを読み込めませんでした。", 500);
    }
    const stats = summarizeMistakes(mistakes.records);
    const ids = selectWeakItemIds(stats, new Date());
    if (ids.length === 0) {
      return NextResponse.json({ mode: "weak", items: [], nextDueAt: null, mistakes: {} });
    }
    const { data, error } = await auth.supabase.from("vocabulary_items").select(VOCAB_COLUMNS).in("id", ids);
    if (error) {
      logDbError("review weak list", error);
      return jsonError("復習リストを読み込めませんでした。", 500);
    }
    const items = orderByIds(data ?? [], ids);
    const shownStats = Object.fromEntries(items.map((i) => [i.id, stats[i.id]]));
    return NextResponse.json({ mode: "weak", items, nextDueAt: null, mistakes: shownStats });
  }

  const nowIso = new Date().toISOString();
  const { data, error } = await auth.supabase
    .from("vocabulary_items")
    .select(VOCAB_COLUMNS)
    .lte("due_at", nowIso)
    .order("due_at", { ascending: true })
    .limit(100);
  if (error) {
    logDbError("review list", error);
    return jsonError("復習リストを読み込めませんでした。", 500);
  }
  const { data: next } = await auth.supabase
    .from("vocabulary_items")
    .select("due_at")
    .gt("due_at", nowIso)
    .order("due_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  return NextResponse.json({ mode: "due", items: data, nextDueAt: next?.due_at ?? null });
}

/** 復習結果を記録（記録と次回日時の更新は DB 関数で 1 トランザクション） */
export async function POST(request: Request) {
  const auth = await requireUser();
  if (!auth.ok) return auth.response;
  const limited = await checkRateLimit(auth.supabase, "write");
  if (limited) return limited;

  const parsed = await parseBody(request, reviewRequestSchema);
  if (!parsed.ok) return parsed.response;
  const { itemId, requestId, rating, expectedVersion } = parsed.data;

  const { data: item } = await auth.supabase
    .from("vocabulary_items")
    .select("id, ease_factor, interval_days, repetitions, version")
    .eq("id", itemId)
    .maybeSingle();
  if (!item) return jsonError("語句が見つかりません。", 404);

  const result = nextReview(
    {
      easeFactor: Number(item.ease_factor),
      intervalDays: item.interval_days,
      repetitions: item.repetitions,
    },
    rating,
  );

  const { data, error } = await auth.supabase.rpc("apply_review", {
    p_item_id: itemId,
    p_request_id: requestId,
    p_rating: rating,
    p_expected_version: expectedVersion,
    p_new_ease_factor: result.easeFactor,
    p_new_interval_days: result.intervalDays,
    p_new_repetitions: result.repetitions,
    p_new_due_at: result.dueAt.toISOString(),
  });

  if (error) {
    const msg = error.message ?? "";
    if (msg.includes("duplicate_request")) {
      return jsonError("この復習結果はすでに記録されています。", 409, { reason: "duplicate_request" });
    }
    if (msg.includes("version_conflict")) {
      return jsonError("ほかの画面で先に復習されました。最新の状態を読み込みます。", 409, {
        reason: "version_conflict",
      });
    }
    if (msg.includes("item_not_found")) return jsonError("語句が見つかりません。", 404);
    logDbError("apply_review", error);
    return jsonError("復習結果を記録できませんでした。", 500);
  }

  return NextResponse.json({ item: data });
}
