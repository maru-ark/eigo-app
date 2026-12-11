// 「苦手」（復習で「もう一度」= rating 1 を押した語句）の集計と並べ替え
// review_history の rating = 1 の記録だけを使う。DB には集計列を持たない

/** 苦手モードで対象にする期間（日） */
export const WEAK_WINDOW_DAYS = 30;
/** 苦手モードで一度に出題する最大件数（通常の復習と同じ） */
export const WEAK_QUEUE_LIMIT = 100;

const DAY_MS = 24 * 60 * 60 * 1000;

/** review_history の rating = 1 の記録（必要な列だけ） */
export interface MistakeRecord {
  vocabulary_item_id: string;
  reviewed_at: string;
}

/** 語句ごとの間違いの集計 */
export interface MistakeStat {
  /** 間違えた回数（rating = 1 の記録の数） */
  count: number;
  /** 最後に間違えた日時（ISO 文字列） */
  lastAt: string;
}

export type MistakeStats = Record<string, MistakeStat>;

/** rating = 1 の記録を語句ごとに数え、最後に間違えた日時を求める */
export function summarizeMistakes(records: readonly MistakeRecord[]): MistakeStats {
  const stats: MistakeStats = {};
  for (const r of records) {
    const t = Date.parse(r.reviewed_at);
    if (Number.isNaN(t)) continue;
    const s = stats[r.vocabulary_item_id];
    if (!s) {
      stats[r.vocabulary_item_id] = { count: 1, lastAt: r.reviewed_at };
    } else {
      s.count += 1;
      if (t > Date.parse(s.lastAt)) s.lastAt = r.reviewed_at;
    }
  }
  return stats;
}

/** 苦手の対象期間の始まり（この日時以降の間違いがあれば苦手） */
export function weakCutoff(now: Date, windowDays: number = WEAK_WINDOW_DAYS): Date {
  return new Date(now.getTime() - windowDays * DAY_MS);
}

/**
 * 間違いが多い順の比較。
 * 回数が同じなら最後に間違えた日時が新しい順。どちらも同じなら 0（元の順を保つ）
 */
export function compareByMistakes(a: MistakeStat | undefined, b: MistakeStat | undefined): number {
  const ca = a?.count ?? 0;
  const cb = b?.count ?? 0;
  if (ca !== cb) return cb - ca;
  const ta = a ? Date.parse(a.lastAt) : -Infinity;
  const tb = b ? Date.parse(b.lastAt) : -Infinity;
  if (ta !== tb) return ta < tb ? 1 : -1;
  return 0;
}

/**
 * 苦手モードで出題する語句の ID を、間違いが多い順に返す。
 * 対象は直近 windowDays 日以内に rating = 1 の記録がある語句（期日は問わない）。
 * 並べ替えに使う回数は単語帳に表示する回数（全期間）と同じ
 */
export function selectWeakItemIds(
  stats: MistakeStats,
  now: Date,
  options: { windowDays?: number; limit?: number } = {},
): string[] {
  const cutoff = weakCutoff(now, options.windowDays).getTime();
  const limit = options.limit ?? WEAK_QUEUE_LIMIT;
  return Object.entries(stats)
    .filter(([, s]) => Date.parse(s.lastAt) >= cutoff)
    .sort(([idA, a], [idB, b]) => compareByMistakes(a, b) || (idA < idB ? -1 : idA > idB ? 1 : 0))
    .slice(0, limit)
    .map(([id]) => id);
}

/** 単語帳の並べ替え「間違いが多い順」。同順位は元の順（新しい順）を保つ */
export function sortByMistakes<T extends { id: string }>(items: readonly T[], stats: MistakeStats): T[] {
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => compareByMistakes(stats[a.item.id], stats[b.item.id]) || a.index - b.index)
    .map(({ item }) => item);
}

/** ID の並び順に合わせて語句を並べる（見つからない ID は飛ばす） */
export function orderByIds<T extends { id: string }>(items: readonly T[], ids: readonly string[]): T[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  const result: T[] = [];
  for (const id of ids) {
    const item = byId.get(id);
    if (item) result.push(item);
  }
  return result;
}
