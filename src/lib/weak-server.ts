import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { MistakeRecord } from "@/lib/weak";

/** 1回の問い合わせで読む件数（Supabase の既定の上限 1000 件に合わせる） */
const PAGE_SIZE = 1000;
/** 読み込む記録の上限（新しいものから。これを超える分は集計に入らない） */
const MAX_RECORDS = 20_000;

/**
 * ログイン中の利用者の review_history から rating = 1 の記録を読む。
 * RLS により本人の記録だけが返る。1000 件を超える場合はページに分けて読む
 */
export async function fetchMistakeRecords(
  supabase: SupabaseClient,
): Promise<{ ok: true; records: MistakeRecord[] } | { ok: false; error: { code?: string } }> {
  const records: MistakeRecord[] = [];
  let total: number | null = null;

  while (records.length < MAX_RECORDS) {
    const from = records.length;
    const to = Math.min(from + PAGE_SIZE, MAX_RECORDS) - 1;
    const { data, error, count } = await supabase
      .from("review_history")
      .select("vocabulary_item_id, reviewed_at", from === 0 ? { count: "exact" } : undefined)
      .eq("rating", 1)
      .order("reviewed_at", { ascending: false })
      .order("id", { ascending: true })
      .range(from, to);
    if (error) return { ok: false, error };
    if (from === 0) total = count ?? null;

    const rows = (data ?? []) as MistakeRecord[];
    records.push(...rows);
    if (rows.length === 0) break;
    if (total !== null ? records.length >= total : rows.length < to - from + 1) break;
  }

  return { ok: true, records };
}
