import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GeminiError, generateText, parseGeminiResponse, parseJsonText } from "@/lib/ai/gemini";

describe("Gemini 応答の解析", () => {
  it("本文テキストを取り出す（複数 part は連結）", () => {
    const r = parseGeminiResponse({
      candidates: [{ content: { role: "model", parts: [{ text: "Hello " }, { text: "there!" }] }, finishReason: "STOP" }],
    });
    expect(r).toEqual({ text: "Hello there!", finishReason: "STOP" });
  });

  it("思考（thought）の part は除外する", () => {
    const r = parseGeminiResponse({
      candidates: [{ content: { parts: [{ text: "internal", thought: true }, { text: "Answer" }] } }],
    });
    expect(r.text).toBe("Answer");
  });

  it("promptFeedback.blockReason があれば blocked", () => {
    expect(() => parseGeminiResponse({ promptFeedback: { blockReason: "SAFETY" } })).toThrowError(
      expect.objectContaining({ code: "blocked" }),
    );
  });

  it("候補が無ければ empty", () => {
    expect(() => parseGeminiResponse({ candidates: [] })).toThrowError(expect.objectContaining({ code: "empty" }));
  });

  it("本文が空で finishReason が SAFETY なら blocked", () => {
    expect(() => parseGeminiResponse({ candidates: [{ content: { parts: [] }, finishReason: "SAFETY" }] })).toThrowError(
      expect.objectContaining({ code: "blocked" }),
    );
  });

  it("MAX_TOKENS でも本文があれば返す", () => {
    const r = parseGeminiResponse({ candidates: [{ content: { parts: [{ text: "partial" }] }, finishReason: "MAX_TOKENS" }] });
    expect(r.text).toBe("partial");
  });

  it("不正な値は upstream エラー", () => {
    expect(() => parseGeminiResponse(null)).toThrowError(GeminiError);
  });

  it("JSON テキスト（```json 囲みあり・なし）を読む", () => {
    expect(parseJsonText('{"a":1}')).toEqual({ a: 1 });
    expect(parseJsonText('```json\n{"a":2}\n```')).toEqual({ a: 2 });
    expect(parseJsonText('Here: {"a":3} ok')).toEqual({ a: 3 });
  });
});

describe("generateText のリクエスト", () => {
  const env = { ...process.env };
  beforeEach(() => {
    process.env.GEMINI_API_KEY = "test-key";
    process.env.GEMINI_MODEL = "gemini-test-flash";
  });
  afterEach(() => {
    process.env = { ...env };
  });

  it("キーはヘッダーで送り、URL には入れない。systemInstruction と contents を送る", async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "Hi!" }] }, finishReason: "STOP" }] }), {
        status: 200,
      }),
    );
    const r = await generateText({
      system: "be nice",
      turns: [{ role: "user", text: "hello" }],
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(r.text).toBe("Hi!");
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-test-flash:generateContent");
    expect(url).not.toContain("test-key");
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe("test-key");
    const body = JSON.parse(init.body as string);
    expect(body.systemInstruction.parts[0].text).toBe("be nice");
    expect(body.contents).toEqual([{ role: "user", parts: [{ text: "hello" }] }]);
  });

  it("429 は rate_limited", async () => {
    const fetchImpl = vi.fn(async () => new Response("{}", { status: 429 }));
    await expect(
      generateText({ system: "s", turns: [{ role: "user", text: "x" }], fetchImpl: fetchImpl as unknown as typeof fetch }),
    ).rejects.toMatchObject({ code: "rate_limited" });
  });

  it("キー未設定は not_configured", async () => {
    delete process.env.GEMINI_API_KEY;
    await expect(generateText({ system: "s", turns: [] })).rejects.toMatchObject({ code: "not_configured" });
  });
});
