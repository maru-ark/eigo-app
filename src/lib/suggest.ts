// 「単語を増やす」：英語レベルと分野に合った新しい単語・表現を AI に提案してもらう
// 入力の検証、Gemini の JSON の読み取り、単語帳との重複の除外をまとめる（ブラウザ・サーバーの両方で使う）
import { z } from "zod";

export const SUGGEST_DOMAINS = ["daily", "research", "toeic", "job"] as const;
export type SuggestDomain = (typeof SUGGEST_DOMAINS)[number];

export const DOMAIN_LABELS: Record<SuggestDomain, string> = {
  daily: "日常会話",
  research: "研究・論文（化学・材料）",
  toeic: "TOEIC",
  job: "就活・面接",
};

export const SUGGEST_COUNTS = [5, 10] as const;
export type SuggestCount = (typeof SUGGEST_COUNTS)[number];

/** 「別の単語を提案」で送る、この画面で表示済みの表現の上限 */
export const MAX_EXCLUDE = 50;

/** 単語帳の表現の上限（vocabulary_items.expression と同じ） */
const EXPRESSION_MAX = 200;

/** POST /api/suggest の入力 */
export const suggestRequestSchema = z.object({
  domain: z.enum(SUGGEST_DOMAINS),
  count: z.union([z.literal(5), z.literal(10)]),
  /** この画面ですでに表示した表現（次の提案で出さないため） */
  exclude: z.array(z.string().trim().min(1).max(EXPRESSION_MAX)).max(MAX_EXCLUDE).default([]),
});

export type SuggestRequest = z.input<typeof suggestRequestSchema>;

/** 提案1件分。上限は単語帳（vocabCreateSchema）と同じにして、そのまま保存できるようにする */
export const suggestionSchema = z.object({
  expression: z.string().trim().min(1).max(EXPRESSION_MAX),
  meaning: z.string().trim().min(1).max(1000),
  nuance: z.string().trim().max(2000).default(""),
  example: z.string().trim().max(1000).default(""),
  example_translation: z.string().trim().max(1000).default(""),
});

export type Suggestion = z.infer<typeof suggestionSchema>;

/** POST /api/suggest の出力 */
export interface SuggestResponse {
  suggestions: Suggestion[];
}

/** Gemini に渡す JSON Schema */
export const SUGGEST_JSON_SCHEMA = {
  type: "object",
  properties: {
    suggestions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          expression: { type: "string" },
          meaning: { type: "string" },
          nuance: { type: "string" },
          example: { type: "string" },
          example_translation: { type: "string" },
        },
        required: ["expression", "meaning", "nuance", "example", "example_translation"],
      },
    },
  },
  required: ["suggestions"],
} as const;

/**
 * Gemini に頼む件数。単語帳と重なったものを除いても足りるよう、少し多めに頼む
 */
export function geminiRequestCount(count: SuggestCount): number {
  return count + 3;
}

/**
 * DB の expression_normalized と同じ正規化。
 * lower(btrim(regexp_replace(expression, '\s+', ' ', 'g')))
 * （PostgreSQL の \s は ASCII の空白文字、btrim は半角スペースだけを削る）
 */
export function normalizeExpression(s: string): string {
  return s
    .replace(/[ \t\n\r\f\v]+/g, " ")
    .replace(/^ +| +$/g, "")
    .toLowerCase();
}

/**
 * 重複の判定に使う形。DB の正規化に加えて、両端の空白・引用符と文末の句読点を無視する。
 * DB で同じとみなされる2つの表現は、ここでも必ず同じになる（DB より広く重複とみなす）
 */
export function dedupeKey(s: string): string {
  return normalizeExpression(s)
    .replace(/^[\s"'“”‘’]+/u, "")
    .replace(/[\s"'“”‘’.!?,;:。！？、]+$/u, "");
}

const resultShapeSchema = z.object({ suggestions: z.array(z.unknown()) });

/**
 * Gemini の JSON（parseJsonText で読んだもの）から提案を取り出す。
 * - 全体の形が違えば null（呼び出し側で「読み取れませんでした」にする）
 * - 形の合わない項目、単語帳にある表現（existing）、表示済みの表現（exclude）、提案どうしの重複は捨てる
 * - 最大 count 件
 */
export function pickSuggestions(
  raw: unknown,
  opts: { count: number; existing: Iterable<string>; exclude?: Iterable<string> },
): Suggestion[] | null {
  const shape = resultShapeSchema.safeParse(raw);
  if (!shape.success) return null;

  const skip = new Set<string>();
  for (const e of opts.existing) skip.add(dedupeKey(e));
  for (const e of opts.exclude ?? []) skip.add(dedupeKey(e));

  const out: Suggestion[] = [];
  for (const item of shape.data.suggestions) {
    if (out.length >= opts.count) break;
    const parsed = suggestionSchema.safeParse(item);
    if (!parsed.success) continue;
    const key = dedupeKey(parsed.data.expression);
    if (!key || skip.has(key)) continue;
    skip.add(key);
    out.push(parsed.data);
  }
  return out;
}

/** 提案を単語帳に保存するときの送信内容（POST /api/vocabulary） */
export function toVocabCreateBody(s: Suggestion) {
  return {
    expression: s.expression,
    meaning: s.meaning,
    nuance: s.nuance,
    example: s.example,
    example_translation: s.example_translation,
    notes: "",
    source_message_id: null,
  };
}

/**
 * 「別の単語を提案」で送る表示済みの表現。新しいものを先にして、重複を除き MAX_EXCLUDE 件まで
 */
export function nextExcludeList(previous: string[], shown: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const e of [...shown, ...previous]) {
    const trimmed = e.trim().slice(0, EXPRESSION_MAX);
    const key = dedupeKey(trimmed);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
    if (out.length >= MAX_EXCLUDE) break;
  }
  return out;
}
