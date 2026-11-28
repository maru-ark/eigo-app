// Google Gemini API（generateContent）の呼び出し
// 公式: POST https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent
// キーは x-goog-api-key ヘッダーで送る（URL には入れない）
// このファイルはサーバー側でだけ使うこと
import "server-only";

const API_BASE = "https://generativelanguage.googleapis.com/v1beta";
const DEFAULT_MODEL = "gemini-3.5-flash-lite";
const TIMEOUT_MS = 30_000;

export type GeminiRole = "user" | "model";

export interface GeminiTurn {
  role: GeminiRole;
  text: string;
}

export type GeminiErrorCode =
  | "not_configured"
  | "rate_limited"
  | "blocked"
  | "empty"
  | "timeout"
  | "upstream";

export class GeminiError extends Error {
  constructor(
    public code: GeminiErrorCode,
    message: string,
    public status?: number,
  ) {
    super(message);
    this.name = "GeminiError";
  }
}

/** 利用者向けの日本語メッセージ */
export function geminiErrorMessage(code: GeminiErrorCode): string {
  switch (code) {
    case "not_configured":
      return "AI の設定がまだ完了していません（管理者向け: GEMINI_API_KEY を設定してください）。";
    case "rate_limited":
      return "AI の無料枠の利用上限に達しました。少し時間をおいてから、もう一度お試しください。";
    case "blocked":
      return "この内容には AI が返答できませんでした。表現を変えてお試しください。";
    case "empty":
      return "AI から返答がありませんでした。もう一度お試しください。";
    case "timeout":
      return "AI の応答に時間がかかりすぎました。もう一度お試しください。";
    default:
      return "AI との通信でエラーが発生しました。少し時間をおいてお試しください。";
  }
}

interface GeminiPart {
  text?: string;
  thought?: boolean;
}

interface GeminiResponseBody {
  candidates?: {
    content?: { role?: string; parts?: GeminiPart[] };
    finishReason?: string;
  }[];
  promptFeedback?: { blockReason?: string };
}

export interface ParsedGemini {
  text: string;
  finishReason: string | null;
}

/** generateContent のレスポンス JSON から本文テキストを取り出す（テスト対象） */
export function parseGeminiResponse(body: unknown): ParsedGemini {
  if (!body || typeof body !== "object") {
    throw new GeminiError("upstream", "invalid response");
  }
  const data = body as GeminiResponseBody;
  if (data.promptFeedback?.blockReason) {
    throw new GeminiError("blocked", "prompt blocked");
  }
  const candidate = data.candidates?.[0];
  if (!candidate) {
    throw new GeminiError("empty", "no candidates");
  }
  const finishReason = candidate.finishReason ?? null;
  const text = (candidate.content?.parts ?? [])
    .filter((p) => !p.thought && typeof p.text === "string")
    .map((p) => p.text as string)
    .join("")
    .trim();

  if (!text) {
    if (finishReason && ["SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII", "RECITATION"].includes(finishReason)) {
      throw new GeminiError("blocked", "response blocked");
    }
    throw new GeminiError("empty", "empty text");
  }
  return { text, finishReason };
}

/** ```json ... ``` のような囲みが付いていても JSON として読む */
export function parseJsonText(text: string): unknown {
  const trimmed = text.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  const raw = fenced ? fenced[1] : trimmed;
  try {
    return JSON.parse(raw);
  } catch {
    const start = raw.indexOf("{");
    const end = raw.lastIndexOf("}");
    if (start >= 0 && end > start) {
      return JSON.parse(raw.slice(start, end + 1));
    }
    throw new GeminiError("upstream", "invalid json");
  }
}

export interface GenerateOptions {
  system: string;
  turns: GeminiTurn[];
  maxOutputTokens?: number;
  /** JSON で返してほしい場合のスキーマ（JSON Schema） */
  jsonSchema?: Record<string, unknown>;
  fetchImpl?: typeof fetch;
}

export async function generateText(opts: GenerateOptions): Promise<ParsedGemini> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new GeminiError("not_configured", "GEMINI_API_KEY missing");
  const model = (process.env.GEMINI_MODEL || DEFAULT_MODEL).trim();
  if (!/^[a-zA-Z0-9.\-_]+$/.test(model)) throw new GeminiError("not_configured", "invalid model name");

  const generationConfig: Record<string, unknown> = {
    maxOutputTokens: opts.maxOutputTokens ?? 2048,
  };
  if (opts.jsonSchema) {
    generationConfig.responseMimeType = "application/json";
    generationConfig.responseJsonSchema = opts.jsonSchema;
  }

  const body = {
    systemInstruction: { parts: [{ text: opts.system }] },
    contents: opts.turns.map((t) => ({ role: t.role, parts: [{ text: t.text }] })),
    generationConfig,
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const doFetch = opts.fetchImpl ?? fetch;
  let res: Response;
  try {
    res = await doFetch(`${API_BASE}/models/${model}:generateContent`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
      cache: "no-store",
    });
  } catch (e) {
    if ((e as Error)?.name === "AbortError") throw new GeminiError("timeout", "timeout");
    throw new GeminiError("upstream", "network error");
  } finally {
    clearTimeout(timer);
  }

  if (res.status === 429) throw new GeminiError("rate_limited", "rate limited", 429);
  if (res.status === 400 || res.status === 401 || res.status === 403 || res.status === 404) {
    // キーやモデル名の設定ミス。内容はログに出さない
    console.error(`[gemini] request rejected: status=${res.status}`);
    throw new GeminiError("upstream", "request rejected", res.status);
  }
  if (!res.ok) throw new GeminiError("upstream", "upstream error", res.status);

  const json = (await res.json().catch(() => null)) as unknown;
  return parseGeminiResponse(json);
}
