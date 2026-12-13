// POST /api/suggest を、偽の Supabase と偽の Gemini（fetch）で確かめる
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SUGGEST_JSON_SCHEMA } from "@/lib/suggest";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

import { POST } from "@/app/api/suggest/route";
import { createClient } from "@/lib/supabase/server";

const USER_ID = "11111111-1111-4111-8111-111111111111";

interface FakeOptions {
  loggedIn?: boolean;
  rateOk?: boolean;
  /** 単語帳の表現（新しい順） */
  vocab?: string[];
  vocabError?: boolean;
  level?: string;
  explanationLanguage?: "ja" | "en";
}

function fakeSupabase(opts: FakeOptions = {}) {
  const rpc = vi.fn(async () => ({ data: opts.rateOk ?? true, error: null }));
  const ranges: [number, number][] = [];
  const client = {
    auth: {
      getUser: async () =>
        opts.loggedIn === false
          ? { data: { user: null }, error: { message: "no session" } }
          : { data: { user: { id: USER_ID } }, error: null },
    },
    rpc,
    from(table: string) {
      const builder = {
        select: () => builder,
        eq: () => builder,
        order: () => builder,
        range: async (from: number, to: number) => {
          ranges.push([from, to]);
          if (opts.vocabError) return { data: null, error: { code: "XX000" } };
          // Supabase と同じく、1回に返すのは最大 1000 件
          const rows = (opts.vocab ?? []).slice(from, Math.min(to + 1, from + 1000)).map((expression) => ({ expression }));
          return { data: rows, error: null };
        },
        maybeSingle: async () => {
          if (table === "user_settings" && (opts.level || opts.explanationLanguage)) {
            return {
              data: {
                english_level: opts.level ?? "intermediate",
                explanation_language: opts.explanationLanguage ?? "ja",
                notifications_enabled: false,
                notify_time: "20:00:00",
                timezone: "Asia/Tokyo",
              },
              error: null,
            };
          }
          return { data: null, error: null };
        },
      };
      return builder;
    },
  };
  vi.mocked(createClient).mockResolvedValue(client as never);
  return { rpc, ranges };
}

function item(expression: string) {
  return {
    expression,
    meaning: `${expression} の意味`,
    nuance: "論文でよく使う",
    example: `We ${expression} the sample.`,
    example_translation: "試料を〜した。",
  };
}

function geminiJson(value: unknown, status = 200) {
  return new Response(
    JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(value) }] }, finishReason: "STOP" }] }),
    { status },
  );
}

function request(body: unknown) {
  return new Request("http://localhost/api/suggest", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function sentToGemini(): { system: string; user: string; generationConfig: Record<string, unknown> } {
  const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
  const body = JSON.parse(init.body as string);
  return {
    system: body.systemInstruction.parts[0].text,
    user: body.contents[0].parts[0].text,
    generationConfig: body.generationConfig,
  };
}

const env = { ...process.env };
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  process.env.GEMINI_API_KEY = "test-key";
  process.env.GEMINI_MODEL = "gemini-test-flash";
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.mocked(createClient).mockReset();
  process.env = { ...env };
});

describe("POST /api/suggest", () => {
  it("単語帳にある表現と表示済みの表現を除いて、指定した数だけ返す", async () => {
    const { rpc } = fakeSupabase({ vocab: ["Characterize", "yield"] });
    fetchMock.mockResolvedValue(
      geminiJson({
        suggestions: [
          item("characterize"),
          item("precipitate"),
          item("Yield."),
          item("disperse"),
          item("anneal"),
          item("Precipitate"),
          item("quench"),
          item("elucidate"),
          item("calcine"),
        ],
      }),
    );

    const res = await POST(request({ domain: "research", count: 5, exclude: ["anneal"] }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.suggestions.map((s: { expression: string }) => s.expression)).toEqual([
      "precipitate",
      "disperse",
      "quench",
      "elucidate",
      "calcine",
    ]);
    expect(body.suggestions[0]).toEqual(item("precipitate"));

    // Gemini を呼ぶので、表現の解説と同じ回数制限を使う
    expect(rpc).toHaveBeenCalledWith("check_rate_limit", { p_bucket: "explain", p_limit: 10 });

    const sent = sentToGemini();
    expect(sent.system).toContain("intermediate");
    expect(sent.system).toContain("Japanese");
    expect(sent.user).toContain("chemistry and materials science");
    expect(sent.user).toContain("Number of items: 8");
    // 表示済みを先に、続いて単語帳（新しい順）
    expect(sent.user).toContain('["anneal","Characterize","yield"]');
    expect(sent.generationConfig.responseMimeType).toBe("application/json");
    expect(sent.generationConfig.responseJsonSchema).toEqual(SUGGEST_JSON_SCHEMA);
  });

  it("10 個を選ぶと 13 個頼み、10 個まで返す", async () => {
    fakeSupabase();
    fetchMock.mockResolvedValue(geminiJson({ suggestions: Array.from({ length: 13 }, (_, i) => item(`word${i}`)) }));
    const res = await POST(request({ domain: "toeic", count: 10 }));
    expect(res.status).toBe(200);
    expect((await res.json()).suggestions).toHaveLength(10);
    expect(sentToGemini().user).toContain("Number of items: 13");
  });

  it("設定のレベルと解説の言語を使う", async () => {
    fakeSupabase({ level: "advanced", explanationLanguage: "en" });
    fetchMock.mockResolvedValue(geminiJson({ suggestions: [item("articulate")] }));
    const res = await POST(request({ domain: "job", count: 5 }));
    expect(res.status).toBe(200);
    const sent = sentToGemini();
    expect(sent.system).toContain("advanced");
    expect(sent.system).toContain("meaning: a short meaning in English");
    expect(sent.user).toContain("job interviews");
  });

  it("単語帳が 1000 件を超えても、2ページ目の表現まで除く", async () => {
    const vocab = [...Array.from({ length: 1000 }, (_, i) => `known${i}`), "Old Phrase"];
    const { ranges } = fakeSupabase({ vocab });
    fetchMock.mockResolvedValue(geminiJson({ suggestions: [item("old phrase"), item("fresh")] }));
    const res = await POST(request({ domain: "daily", count: 5 }));
    expect(res.status).toBe(200);
    expect((await res.json()).suggestions.map((s: { expression: string }) => s.expression)).toEqual(["fresh"]);
    expect(ranges).toEqual([
      [0, 999],
      [1000, 1999],
    ]);
    // プロンプトに入れるのは新しい順に 200 件まで
    expect(sentToGemini().user).toContain('"known199"');
    expect(sentToGemini().user).not.toContain('"known200"');
  });

  it("すべて重複なら空の配列（200）", async () => {
    fakeSupabase({ vocab: ["apple"] });
    fetchMock.mockResolvedValue(geminiJson({ suggestions: [item("Apple")] }));
    const res = await POST(request({ domain: "daily", count: 5 }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ suggestions: [] });
  });

  it("入力が不正なら 400（Gemini は呼ばない）", async () => {
    fakeSupabase();
    for (const body of [
      { domain: "medical", count: 5 },
      { domain: "daily", count: 7 },
      { domain: "daily", count: "5" },
      { domain: "daily" },
      { domain: "daily", count: 5, exclude: Array.from({ length: 51 }, (_, i) => `w${i}`) },
      "not json",
    ]) {
      const res = await POST(request(body));
      expect(res.status).toBe(400);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("未ログインなら 401", async () => {
    fakeSupabase({ loggedIn: false });
    const res = await POST(request({ domain: "daily", count: 5 }));
    expect(res.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("回数制限を超えたら 429（Gemini は呼ばない）", async () => {
    fakeSupabase({ rateOk: false });
    const res = await POST(request({ domain: "daily", count: 5 }));
    expect(res.status).toBe(429);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("単語帳を読めなければ 500（Gemini は呼ばない）", async () => {
    fakeSupabase({ vocabError: true });
    const res = await POST(request({ domain: "daily", count: 5 }));
    expect(res.status).toBe(500);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("Gemini の無料枠の上限は 429", async () => {
    fakeSupabase();
    fetchMock.mockResolvedValue(new Response("{}", { status: 429 }));
    const res = await POST(request({ domain: "daily", count: 5 }));
    expect(res.status).toBe(429);
    expect((await res.json()).error).toContain("無料枠");
  });

  it("Gemini が返答を拒否したら 422", async () => {
    fakeSupabase();
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ promptFeedback: { blockReason: "SAFETY" } }), { status: 200 }));
    const res = await POST(request({ domain: "daily", count: 5 }));
    expect(res.status).toBe(422);
  });

  it("Gemini の返答が JSON でない・形が違うときは 502", async () => {
    fakeSupabase();
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "Sorry, no JSON" }] } }] }), { status: 200 }),
    );
    const res1 = await POST(request({ domain: "daily", count: 5 }));
    expect(res1.status).toBe(502);
    expect((await res1.json()).error).toContain("読み取れませんでした");

    fetchMock.mockResolvedValueOnce(geminiJson({ items: [item("a")] }));
    const res2 = await POST(request({ domain: "daily", count: 5 }));
    expect(res2.status).toBe(502);
  });

  it("Gemini と通信できなければ 502", async () => {
    fakeSupabase();
    fetchMock.mockRejectedValue(new TypeError("network"));
    const res = await POST(request({ domain: "daily", count: 5 }));
    expect(res.status).toBe(502);
  });
});
