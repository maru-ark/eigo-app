import { NextResponse } from "next/server";
import { checkRateLimit, jsonError, logDbError, parseBody, requireUser } from "@/lib/api";
import { GeminiError, generateText, geminiErrorMessage, parseJsonText } from "@/lib/ai/gemini";
import { buildCorrectionsSystemPrompt, buildCorrectionsUserText } from "@/lib/ai/prompts/corrections";
import {
  CORRECTIONS_JSON_SCHEMA,
  correctionsRequestSchema,
  parseCorrectionsResult,
  type CorrectionsResponse,
} from "@/lib/corrections";
import { loadSettings } from "@/lib/settings";

const NOT_FOUND = "メッセージが見つかりません。";

/** AI の返信と、その直前の自分の発言から「自分の言い方 → 自然な言い方」の組を取り出す */
export async function POST(request: Request) {
  const auth = await requireUser();
  if (!auth.ok) return auth.response;
  const { supabase, user } = auth;

  // Gemini を呼ぶので、表現の解説（/api/explain）と同じ回数制限を共有する
  const limited = await checkRateLimit(supabase, "explain");
  if (limited) return limited;

  const parsed = await parseBody(request, correctionsRequestSchema);
  if (!parsed.ok) return parsed.response;
  const { messageId } = parsed.data;

  // RLS により本人のメッセージしか読めない
  const { data: reply, error: replyError } = await supabase
    .from("messages")
    .select("id, role, content, reply_to")
    .eq("id", messageId)
    .maybeSingle();
  if (replyError) {
    logDbError("corrections reply", replyError);
    return jsonError("メッセージを読み込めませんでした。", 500);
  }
  if (!reply || reply.role !== "assistant" || !reply.reply_to) return jsonError(NOT_FOUND, 404);

  const { data: userMessage, error: userError } = await supabase
    .from("messages")
    .select("id, role, content")
    .eq("id", reply.reply_to)
    .maybeSingle();
  if (userError) {
    logDbError("corrections user message", userError);
    return jsonError("メッセージを読み込めませんでした。", 500);
  }
  if (!userMessage || userMessage.role !== "user") return jsonError(NOT_FOUND, 404);

  const settings = await loadSettings(supabase, user.id);

  try {
    const result = await generateText({
      system: buildCorrectionsSystemPrompt({
        level: settings.english_level,
        explanationLanguage: settings.explanation_language,
      }),
      turns: [{ role: "user", text: buildCorrectionsUserText(userMessage.content, reply.content) }],
      jsonSchema: CORRECTIONS_JSON_SCHEMA,
      maxOutputTokens: 2048,
    });
    let raw: unknown;
    try {
      raw = parseJsonText(result.text);
    } catch {
      raw = null;
    }
    const corrections = parseCorrectionsResult(raw);
    if (!corrections) {
      return jsonError("AI の返答を読み取れませんでした。もう一度お試しください。", 502);
    }
    const body: CorrectionsResponse = { userMessageId: userMessage.id, corrections };
    return NextResponse.json(body);
  } catch (e) {
    const code = e instanceof GeminiError ? e.code : "upstream";
    const status = code === "rate_limited" ? 429 : code === "blocked" ? 422 : 502;
    return jsonError(geminiErrorMessage(code), status);
  }
}
