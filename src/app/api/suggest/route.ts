import { NextResponse } from "next/server";
import { checkRateLimit, jsonError, parseBody, requireUser } from "@/lib/api";
import { GeminiError, generateText, geminiErrorMessage, parseJsonText } from "@/lib/ai/gemini";
import {
  buildSuggestSystemPrompt,
  buildSuggestUserText,
  knownExpressionsForPrompt,
} from "@/lib/ai/prompts/suggest";
import { loadSettings } from "@/lib/settings";
import {
  geminiRequestCount,
  pickSuggestions,
  SUGGEST_JSON_SCHEMA,
  suggestRequestSchema,
  type SuggestResponse,
} from "@/lib/suggest";
import { loadVocabExpressions } from "@/lib/suggest-server";

/** 英語レベル（設定）と分野に合った新しい単語・表現を提案する。単語帳にある表現は除く */
export async function POST(request: Request) {
  const auth = await requireUser();
  if (!auth.ok) return auth.response;
  const { supabase, user } = auth;

  // Gemini を呼ぶので、表現の解説（/api/explain）と同じ回数制限を共有する
  const limited = await checkRateLimit(supabase, "explain");
  if (limited) return limited;

  const parsed = await parseBody(request, suggestRequestSchema);
  if (!parsed.ok) return parsed.response;
  const { domain, count, exclude } = parsed.data;

  const existing = await loadVocabExpressions(supabase);
  if (!existing) return jsonError("単語帳を読み込めませんでした。", 500);

  const settings = await loadSettings(supabase, user.id);

  try {
    const result = await generateText({
      system: buildSuggestSystemPrompt({
        level: settings.english_level,
        explanationLanguage: settings.explanation_language,
      }),
      turns: [
        {
          role: "user",
          text: buildSuggestUserText({
            domain,
            count: geminiRequestCount(count),
            // この画面で表示済みの表現を先に、続いて単語帳の新しい順
            known: knownExpressionsForPrompt([...exclude, ...existing]),
          }),
        },
      ],
      jsonSchema: SUGGEST_JSON_SCHEMA,
      maxOutputTokens: 8192,
    });
    let raw: unknown;
    try {
      raw = parseJsonText(result.text);
    } catch {
      raw = null;
    }
    const suggestions = pickSuggestions(raw, { count, existing, exclude });
    if (!suggestions) {
      return jsonError("AI の提案を読み取れませんでした。もう一度お試しください。", 502);
    }
    const body: SuggestResponse = { suggestions };
    return NextResponse.json(body);
  } catch (e) {
    const code = e instanceof GeminiError ? e.code : "upstream";
    const status = code === "rate_limited" ? 429 : code === "blocked" ? 422 : 502;
    return jsonError(geminiErrorMessage(code), status);
  }
}
