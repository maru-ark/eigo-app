import { z } from "zod";
import { isValidTimeZone } from "@/lib/notify/schedule";

export const englishLevelSchema = z.enum([
  "beginner",
  "elementary",
  "intermediate",
  "upper_intermediate",
  "advanced",
]);

export const chatRequestSchema = z.object({
  conversationId: z.uuid().optional(),
  clientMessageId: z.uuid(),
  text: z.string().trim().min(1, "メッセージを入力してください").max(2000, "2000文字以内で入力してください"),
  mode: z.enum(["text", "voice"]).default("text"),
});

export const explainRequestSchema = z.object({
  expression: z.string().trim().min(1).max(200),
  context: z.string().trim().max(1000).optional(),
});

const vocabFields = {
  expression: z.string().trim().min(1, "表現を入力してください").max(200),
  meaning: z.string().trim().max(1000).default(""),
  nuance: z.string().trim().max(2000).default(""),
  example: z.string().trim().max(1000).default(""),
  example_translation: z.string().trim().max(1000).default(""),
  notes: z.string().trim().max(2000).default(""),
};

export const vocabCreateSchema = z.object({
  ...vocabFields,
  source_message_id: z.uuid().nullable().optional(),
});

export const vocabUpdateSchema = z
  .object({
    expression: vocabFields.expression.optional(),
    meaning: z.string().trim().max(1000).optional(),
    nuance: z.string().trim().max(2000).optional(),
    example: z.string().trim().max(1000).optional(),
    example_translation: z.string().trim().max(1000).optional(),
    notes: z.string().trim().max(2000).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "変更内容がありません");

/** 復習の出題モード。due=期限が来たもの、weak=苦手だけ */
export const reviewModeSchema = z.enum(["due", "weak"]).default("due");

export type ReviewMode = z.infer<typeof reviewModeSchema>;

export const reviewRequestSchema = z.object({
  itemId: z.uuid(),
  requestId: z.uuid(),
  rating: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  expectedVersion: z.number().int().min(0),
});

export const settingsUpdateSchema = z.object({
  english_level: englishLevelSchema,
  explanation_language: z.enum(["ja", "en"]),
  notifications_enabled: z.boolean(),
  notify_time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "HH:MM の形式で入力してください"),
  timezone: z.string().min(1).max(64).refine(isValidTimeZone, "タイムゾーンが正しくありません"),
});

export const pushSubscribeSchema = z.object({
  endpoint: z.url().max(2000).refine((u) => u.startsWith("https://"), "https のみ"),
  keys: z.object({
    p256dh: z.string().min(1).max(500),
    auth: z.string().min(1).max(500),
  }),
});

export const pushUnsubscribeSchema = z.object({
  endpoint: z.url().max(2000),
});

export const explainResultSchema = z.object({
  expression: z.string().max(200),
  meaning: z.string().max(1000),
  nuance: z.string().max(2000),
  example: z.string().max(1000),
  example_translation: z.string().max(1000),
});

export type ExplainResult = z.infer<typeof explainResultSchema>;
