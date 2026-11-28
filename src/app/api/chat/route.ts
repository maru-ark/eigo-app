import { NextResponse } from "next/server";
import { z } from "zod";
import { checkRateLimit, jsonError, logDbError, parseBody, requireUser } from "@/lib/api";
import { GeminiError, generateText, geminiErrorMessage, type GeminiTurn } from "@/lib/ai/gemini";
import { buildTeacherSystemPrompt } from "@/lib/ai/prompts/teacher";
import { loadSettings } from "@/lib/settings";
import { chatRequestSchema } from "@/lib/validation";

const HISTORY_LIMIT = 20;

const schema = chatRequestSchema.extend({ conversationId: z.uuid() });

export async function POST(request: Request) {
  const auth = await requireUser();
  if (!auth.ok) return auth.response;
  const { supabase, user } = auth;

  const limited = await checkRateLimit(supabase, "chat");
  if (limited) return limited;

  const parsed = await parseBody(request, schema);
  if (!parsed.ok) return parsed.response;
  const { conversationId, clientMessageId, text, mode } = parsed.data;

  // 1) 会話（ブラウザが発行した ID で作成。再送時は既存のものを使う）
  const { error: convInsertError } = await supabase
    .from("conversations")
    .upsert(
      { id: conversationId, user_id: user.id, mode, title: text.slice(0, 40) },
      { onConflict: "id", ignoreDuplicates: true },
    );
  if (convInsertError) {
    logDbError("conversation upsert", convInsertError);
    return jsonError("会話を保存できませんでした。", 500);
  }
  const { data: conversation } = await supabase
    .from("conversations")
    .select("id")
    .eq("id", conversationId)
    .maybeSingle();
  if (!conversation) return jsonError("会話が見つかりません。", 404);

  // 2) ユーザーの発言（同じ clientMessageId の再送は二重保存しない）
  const { error: msgInsertError } = await supabase
    .from("messages")
    .upsert(
      {
        conversation_id: conversationId,
        user_id: user.id,
        role: "user",
        content: text,
        client_message_id: clientMessageId,
      },
      { onConflict: "conversation_id,client_message_id", ignoreDuplicates: true },
    );
  if (msgInsertError) {
    logDbError("message insert", msgInsertError);
    return jsonError("メッセージを保存できませんでした。", 500);
  }
  const { data: userMessage } = await supabase
    .from("messages")
    .select("id, role, content, created_at")
    .eq("conversation_id", conversationId)
    .eq("client_message_id", clientMessageId)
    .single();
  if (!userMessage) return jsonError("メッセージを保存できませんでした。", 500);

  // 3) すでに返答済みの再送なら、その返答を返す（AI を二重に呼ばない）
  const { data: existingReply } = await supabase
    .from("messages")
    .select("id, role, content, created_at")
    .eq("reply_to", userMessage.id)
    .maybeSingle();
  if (existingReply) {
    return NextResponse.json({ conversationId, userMessage, reply: existingReply });
  }

  // 4) 直近の会話履歴
  const { data: history } = await supabase
    .from("messages")
    .select("role, content, created_at")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: false })
    .limit(HISTORY_LIMIT);
  const turns: GeminiTurn[] = (history ?? [])
    .reverse()
    .map((m) => ({ role: m.role === "assistant" ? "model" : "user", text: m.content }));

  const settings = await loadSettings(supabase, user.id);

  // 5) Gemini に問い合わせ
  let replyText: string;
  try {
    const result = await generateText({
      system: buildTeacherSystemPrompt({
        level: settings.english_level,
        explanationLanguage: settings.explanation_language,
        mode,
      }),
      turns,
      maxOutputTokens: mode === "voice" ? 1024 : 2048,
    });
    replyText = result.text.slice(0, 8000);
  } catch (e) {
    const code = e instanceof GeminiError ? e.code : "upstream";
    const status = code === "rate_limited" ? 429 : code === "blocked" ? 422 : 502;
    return jsonError(geminiErrorMessage(code), status, { conversationId, userMessage, retryable: true });
  }

  // 6) 返答を保存（同時に2回届いても1つだけ）
  const { error: replyError } = await supabase.from("messages").upsert(
    {
      conversation_id: conversationId,
      user_id: user.id,
      role: "assistant",
      content: replyText,
      reply_to: userMessage.id,
    },
    { onConflict: "reply_to", ignoreDuplicates: true },
  );
  if (replyError) logDbError("reply insert", replyError);

  const { data: reply } = await supabase
    .from("messages")
    .select("id, role, content, created_at")
    .eq("reply_to", userMessage.id)
    .maybeSingle();

  await supabase.from("conversations").update({ mode }).eq("id", conversationId);

  return NextResponse.json({
    conversationId,
    userMessage,
    reply: reply ?? { id: null, role: "assistant", content: replyText, created_at: new Date().toISOString() },
  });
}
