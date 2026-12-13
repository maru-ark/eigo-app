import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { logDbError } from "@/lib/api";

/** 1回に読む件数（Supabase の API が1回に返す上限の既定値と同じ） */
export const EXPRESSION_PAGE_SIZE = 1000;
/** 読む件数の上限。これより古い表現との完全一致は、保存時に DB の一意制約（409）で防ぐ */
export const MAX_EXPRESSION_PAGES = 5;

/**
 * 単語帳の表現を新しい順に読む（RLS により本人の分だけ）。
 * 読めなかったときは null
 */
export async function loadVocabExpressions(supabase: SupabaseClient): Promise<string[] | null> {
  const out: string[] = [];
  for (let page = 0; page < MAX_EXPRESSION_PAGES; page++) {
    const from = page * EXPRESSION_PAGE_SIZE;
    const { data, error } = await supabase
      .from("vocabulary_items")
      .select("expression")
      .order("created_at", { ascending: false })
      .order("id", { ascending: true })
      .range(from, from + EXPRESSION_PAGE_SIZE - 1);
    if (error) {
      logDbError("suggest vocab expressions", error);
      return null;
    }
    const rows = (data ?? []) as { expression: string }[];
    for (const row of rows) out.push(row.expression);
    if (rows.length < EXPRESSION_PAGE_SIZE) break;
  }
  return out;
}
