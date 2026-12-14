import { NextResponse } from "next/server";
import { checkRateLimit, jsonError, parseBody, requireUser } from "@/lib/api";
import { GeminiError, generateText, geminiErrorMessage, parseJsonText } from "@/lib/ai/gemini";
import { buildReadingQuizSystemPrompt, buildReadingQuizUserText } from "@/lib/ai/prompts/reading";
import {
  parseReadingQuiz,
  READING_QUIZ_JSON_SCHEMA,
  readingQuizRequestSchema,
  type ReadingQuizResponse,
} from "@/lib/reading";
import { loadSettings } from "@/lib/settings";

/**
 * 長文リーディングの「内容確認」：貼り付けた英文から、日本語の要約（3文）と内容理解の4択問題（3問）を作る。
 * 本文は Gemini に送るだけで、データベースにもログにも残さない
 */
export async function POST(request: Request) {
  const auth = await requireUser();
  if (!auth.ok) return auth.response;
  const { supabase, user } = auth;

  // Gemini を呼ぶので、表現の解説（/api/explain）と同じ回数制限を共有する
  const limited = await checkRateLimit(supabase, "explain");
  if (limited) return limited;

  const parsed = await parseBody(request, readingQuizRequestSchema);
  if (!parsed.ok) return parsed.response;
  const { text } = parsed.data;

  const settings = await loadSettings(supabase, user.id);

  try {
    const result = await generateText({
      system: buildReadingQuizSystemPrompt({
        level: settings.english_level,
        explanationLanguage: settings.explanation_language,
      }),
      turns: [{ role: "user", text: buildReadingQuizUserText(text) }],
      jsonSchema: READING_QUIZ_JSON_SCHEMA,
      maxOutputTokens: 4096,
    });
    let raw: unknown;
    try {
      raw = parseJsonText(result.text);
    } catch {
      raw = null;
    }
    const quiz = parseReadingQuiz(raw);
    if (!quiz) {
      return jsonError("AI の要約と問題を読み取れませんでした。もう一度お試しください。", 502);
    }
    const body: ReadingQuizResponse = { quiz };
    return NextResponse.json(body);
  } catch (e) {
    const code = e instanceof GeminiError ? e.code : "upstream";
    const status = code === "rate_limited" ? 429 : code === "blocked" ? 422 : 502;
    return jsonError(geminiErrorMessage(code), status);
  }
}
