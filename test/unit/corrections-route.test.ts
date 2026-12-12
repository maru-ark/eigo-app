// POST /api/corrections を、偽の Supabase と偽の Gemini（fetch）で確かめる
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CORRECTIONS_JSON_SCHEMA } from "@/lib/corrections";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

import { POST } from "@/app/api/corrections/route";
import { createClient } from "@/lib/supabase/server";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const USER_MSG = "44444444-4444-4444-8444-444444444444";
const REPLY_MSG = "55555555-5555-4555-8555-555555555555";
const ORPHAN_REPLY = "66666666-6666-4666-8666-666666666666";
const UNKNOWN = "77777777-7777-4777-8777-777777777777";

interface FakeMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  reply_to: string | null;
}

const MESSAGES: FakeMessage[] = [
  { id: USER_MSG, role: "user", content: "I goed to the park yesterday.", reply_to: null },
  {
    id: REPLY_MSG,
    role: "assistant",
    content: 'Nice! You can say "I went to the park yesterday." What did you do there?',
    reply_to: USER_MSG,
  },
  { id: ORPHAN_REPLY, role: "assistant", content: "Hello!", reply_to: null },
];

function fakeSupabase(opts: { rateOk?: boolean; explanationLanguage?: "ja" | "en" } = {}) {
  const rpc = vi.fn(async () => ({ data: opts.rateOk ?? true, error: null }));
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: USER_ID } }, error: null }) },
    rpc,
    from(table: string) {
      const filters: Record<string, unknown> = {};
      const builder = {
        select: () => builder,
        eq: (column: string, value: unknown) => {
          filters[column] = value;
          return builder;
        },
        maybeSingle: async () => {
          if (table === "messages") {
            // RLS の代わり：本人のメッセージだけが見つかる
            return { data: MESSAGES.find((m) => m.id === filters.id) ?? null, error: null };
          }
          if (table === "user_settings" && opts.explanationLanguage) {
            return {
              data: {
                english_level: "intermediate",
                explanation_language: opts.explanationLanguage,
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
  return { rpc };
}

function geminiText(text: string, status = 200) {
  return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] }, finishReason: "STOP" }] }), {
    status,
  });
}

function request(body: unknown) {
  return new Request("http://localhost/api/corrections", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

const env = { ...process.env };
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  process.env.GEMINI_API_KEY = "test-key";
  process.env.GEMINI_MODEL = "gemini-test-flash";
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.mocked(createClient).mockReset();
  process.env = { ...env };
});

describe("POST /api/corrections", () => {
  it("自分の発言と AI の返信を Gemini に渡し、組と自分の発言の ID を返す", async () => {
    const { rpc } = fakeSupabase();
    fetchMock.mockResolvedValue(
      geminiText(
        JSON.stringify({
          corrections: [
            { original: "I goed to the park", corrected: "I went to the park", explanation: "go の過去形は went です。" },
          ],
        }),
      ),
    );

    const res = await POST(request({ messageId: REPLY_MSG }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      userMessageId: USER_MSG,
      corrections: [{ original: "I goed to the park", corrected: "I went to the park", explanation: "go の過去形は went です。" }],
    });

    // 回数制限は /api/explain と同じ枠
    expect(rpc).toHaveBeenCalledWith("check_rate_limit", { p_bucket: "explain", p_limit: 10 });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).not.toContain("test-key");
    const body = JSON.parse(init.body as string);
    expect(body.systemInstruction.parts[0].text).toContain("in Japanese");
    expect(body.contents).toHaveLength(1);
    expect(body.contents[0].role).toBe("user");
    expect(body.contents[0].parts[0].text).toContain("I goed to the park yesterday.");
    expect(body.contents[0].parts[0].text).toContain('You can say "I went to the park yesterday."');
    expect(body.generationConfig.responseMimeType).toBe("application/json");
    expect(body.generationConfig.responseJsonSchema).toEqual(CORRECTIONS_JSON_SCHEMA);
  });

  it("説明の言語の設定が英語なら、英語で説明するよう指示する", async () => {
    fakeSupabase({ explanationLanguage: "en" });
    fetchMock.mockResolvedValue(geminiText('{"corrections":[]}'));
    await POST(request({ messageId: REPLY_MSG }));
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(init.body as string).systemInstruction.parts[0].text).toContain("in English");
  });

  it("直しがなければ空の配列を返す", async () => {
    fakeSupabase();
    fetchMock.mockResolvedValue(geminiText('{"corrections":[]}'));
    const res = await POST(request({ messageId: REPLY_MSG }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ userMessageId: USER_MSG, corrections: [] });
  });

  it("messageId が UUID でなければ 400（Gemini を呼ばない）", async () => {
    fakeSupabase();
    for (const body of [{ messageId: "abc" }, {}, "not json"]) {
      const res = await POST(request(body));
      expect(res.status).toBe(400);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("見つからないメッセージ（他人のものを含む）は 404", async () => {
    fakeSupabase();
    const res = await POST(request({ messageId: UNKNOWN }));
    expect(res.status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("自分の発言の ID や、元の発言がない返信は 404", async () => {
    fakeSupabase();
    expect((await POST(request({ messageId: USER_MSG }))).status).toBe(404);
    expect((await POST(request({ messageId: ORPHAN_REPLY }))).status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("回数制限を超えたら 429（Gemini を呼ばない）", async () => {
    fakeSupabase({ rateOk: false });
    const res = await POST(request({ messageId: REPLY_MSG }));
    expect(res.status).toBe(429);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("Gemini の返答が JSON でない・形が違うときは 502", async () => {
    fakeSupabase();
    fetchMock.mockResolvedValueOnce(geminiText("Sorry, I can't."));
    expect((await POST(request({ messageId: REPLY_MSG }))).status).toBe(502);
    fetchMock.mockResolvedValueOnce(geminiText('{"items":[]}'));
    const res = await POST(request({ messageId: REPLY_MSG }));
    expect(res.status).toBe(502);
    expect((await res.json()).error).toContain("読み取れませんでした");
  });

  it("Gemini の無料枠の上限（429）はそのまま 429 で伝える", async () => {
    fakeSupabase();
    fetchMock.mockResolvedValue(new Response("{}", { status: 429 }));
    const res = await POST(request({ messageId: REPLY_MSG }));
    expect(res.status).toBe(429);
    expect((await res.json()).error).toContain("無料枠");
  });

  it("Gemini がブロックしたら 422", async () => {
    fakeSupabase();
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ promptFeedback: { blockReason: "SAFETY" } }), { status: 200 }));
    expect((await POST(request({ messageId: REPLY_MSG }))).status).toBe(422);
  });
});
