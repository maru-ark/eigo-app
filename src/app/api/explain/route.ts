import { NextResponse } from "next/server";
import { checkRateLimit, jsonError, parseBody, requireUser } from "@/lib/api";
import { GeminiError, generateText, geminiErrorMessage, parseJsonText } from "@/lib/ai/gemini";
import { buildExplainSystemPrompt } from "@/lib/ai/prompts/teacher";
import { loadSettings } from "@/lib/settings";
import { explainRequestSchema, explainResultSchema } from "@/lib/validation";

const JSON_SCHEMA = {
  type: "object",
  properties: {
    expression: { type: "string" },
    meaning: { type: "string" },
    nuance: { type: "string" },
    example: { type: "string" },
    example_translation: { type: "string" },
  },
  required: ["expression", "meaning", "nuance", "example", "example_translation"],
};

export async function POST(request: Request) {
  const auth = await requireUser();
  if (!auth.ok) return auth.response;
  const { supabase, user } = auth;

  const limited = await checkRateLimit(supabase, "explain");
  if (limited) return limited;

  const parsed = await parseBody(request, explainRequestSchema);
  if (!parsed.ok) return parsed.response;
  const { expression, context } = parsed.data;

  const settings = await loadSettings(supabase, user.id);

  const userText = context
    ? `Expression: ${expression}\nContext (the conversation line it came from): ${context}`
    : `Expression: ${expression}`;

  try {
    const result = await generateText({
      system: buildExplainSystemPrompt({
        level: settings.english_level,
        explanationLanguage: settings.explanation_language,
      }),
      turns: [{ role: "user", text: userText }],
      jsonSchema: JSON_SCHEMA,
      maxOutputTokens: 2048,
    });
    const data = explainResultSchema.safeParse(parseJsonText(result.text));
    if (!data.success) {
      return jsonError("AI の解説を読み取れませんでした。もう一度お試しください。", 502);
    }
    return NextResponse.json({ explanation: data.data });
  } catch (e) {
    const code = e instanceof GeminiError ? e.code : "upstream";
    const status = code === "rate_limited" ? 429 : code === "blocked" ? 422 : 502;
    return jsonError(geminiErrorMessage(code), status);
  }
}
