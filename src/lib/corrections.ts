// 会話で AI の先生に直された言い方（「自分の言い方 → 自然な言い方」の組）
// 入力・出力の検証と、Gemini の JSON の読み取りをまとめる（ブラウザ・サーバーの両方で使う）
import { z } from "zod";

/** 1つの返信から取り出す組の上限 */
export const MAX_CORRECTIONS = 5;

/** POST /api/corrections の入力。AI の返信（assistant のメッセージ）の ID */
export const correctionsRequestSchema = z.object({
  messageId: z.uuid(),
});

/** 1組分。corrected は単語帳の expression に入れるので 200 文字まで */
export const correctionItemSchema = z.object({
  original: z.string().trim().min(1).max(500),
  corrected: z.string().trim().min(1).max(200),
  explanation: z.string().trim().max(1000).default(""),
});

export type Correction = z.infer<typeof correctionItemSchema>;

/** POST /api/corrections の出力 */
export interface CorrectionsResponse {
  /** 直された自分の発言の ID（単語帳の source_message_id に入れる） */
  userMessageId: string;
  corrections: Correction[];
}

/** Gemini に渡す JSON Schema */
export const CORRECTIONS_JSON_SCHEMA = {
  type: "object",
  properties: {
    corrections: {
      type: "array",
      items: {
        type: "object",
        properties: {
          original: { type: "string" },
          corrected: { type: "string" },
          explanation: { type: "string" },
        },
        required: ["original", "corrected", "explanation"],
      },
    },
  },
  required: ["corrections"],
} as const;

const resultShapeSchema = z.object({ corrections: z.array(z.unknown()) });

/** 比べるときだけ使う形（大文字・小文字、連続空白、文末の句読点の違いは無視） */
function comparable(s: string): string {
  return s
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[\s.!?。！？]+$/u, "")
    .trim();
}

/**
 * Gemini の JSON（parseJsonText で読んだもの）から組を取り出す。
 * - 全体の形が違えば null（呼び出し側で「読み取れませんでした」にする）
 * - 形の合わない組、直していない組（自分の言い方と同じ）、同じ言い方の重複は捨てる
 * - 最大 MAX_CORRECTIONS 組
 */
export function parseCorrectionsResult(raw: unknown): Correction[] | null {
  const shape = resultShapeSchema.safeParse(raw);
  if (!shape.success) return null;

  const out: Correction[] = [];
  const seen = new Set<string>();
  for (const item of shape.data.corrections) {
    const parsed = correctionItemSchema.safeParse(item);
    if (!parsed.success) continue;
    const key = comparable(parsed.data.corrected);
    if (!key || key === comparable(parsed.data.original)) continue;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(parsed.data);
    if (out.length >= MAX_CORRECTIONS) break;
  }
  return out;
}

/** 単語帳のメモに入れる文 */
export function correctionNotes(c: Pick<Correction, "original">): string {
  return `自分の言い方：${c.original}`.slice(0, 2000);
}
