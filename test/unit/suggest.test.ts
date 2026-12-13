// 「単語を増やす」の入力の検証、重複の除外、Gemini の JSON の読み取り
import { describe, expect, it } from "vitest";
import {
  buildSuggestSystemPrompt,
  buildSuggestUserText,
  knownExpressionsForPrompt,
} from "@/lib/ai/prompts/suggest";
import {
  dedupeKey,
  geminiRequestCount,
  MAX_EXCLUDE,
  nextExcludeList,
  normalizeExpression,
  pickSuggestions,
  suggestRequestSchema,
  toVocabCreateBody,
} from "@/lib/suggest";
import { vocabCreateSchema } from "@/lib/validation";

function item(expression: string, extra: Record<string, unknown> = {}) {
  return {
    expression,
    meaning: `${expression} の意味`,
    nuance: "よく使う",
    example: `Example with ${expression}.`,
    example_translation: "例文の訳",
    ...extra,
  };
}

describe("suggestRequestSchema（入力の検証）", () => {
  it("4つの分野と 5／10 を受け付ける。exclude は省略すると空", () => {
    for (const domain of ["daily", "research", "toeic", "job"]) {
      for (const count of [5, 10]) {
        const r = suggestRequestSchema.safeParse({ domain, count });
        expect(r.success).toBe(true);
        expect(r.data).toEqual({ domain, count, exclude: [] });
      }
    }
  });

  it("知らない分野は拒否", () => {
    expect(suggestRequestSchema.safeParse({ domain: "medical", count: 5 }).success).toBe(false);
    expect(suggestRequestSchema.safeParse({ domain: "", count: 5 }).success).toBe(false);
    expect(suggestRequestSchema.safeParse({ count: 5 }).success).toBe(false);
  });

  it("数は 5 と 10 だけ（文字列・ほかの数・未指定は拒否）", () => {
    for (const count of [0, 1, 3, 6, 11, 100, -5, 5.5, "5", "10", null]) {
      expect(suggestRequestSchema.safeParse({ domain: "daily", count }).success).toBe(false);
    }
    expect(suggestRequestSchema.safeParse({ domain: "daily" }).success).toBe(false);
  });

  it("exclude は前後の空白を削り、空・200文字超・50件超を拒否", () => {
    const ok = suggestRequestSchema.safeParse({ domain: "toeic", count: 10, exclude: ["  invoice  ", "ship"] });
    expect(ok.success).toBe(true);
    expect(ok.data?.exclude).toEqual(["invoice", "ship"]);

    expect(suggestRequestSchema.safeParse({ domain: "toeic", count: 10, exclude: ["   "] }).success).toBe(false);
    expect(suggestRequestSchema.safeParse({ domain: "toeic", count: 10, exclude: ["a".repeat(201)] }).success).toBe(false);
    expect(suggestRequestSchema.safeParse({ domain: "toeic", count: 10, exclude: "invoice" }).success).toBe(false);
    expect(suggestRequestSchema.safeParse({ domain: "toeic", count: 10, exclude: [1] }).success).toBe(false);

    const many = Array.from({ length: MAX_EXCLUDE }, (_, i) => `word${i}`);
    expect(suggestRequestSchema.safeParse({ domain: "job", count: 5, exclude: many }).success).toBe(true);
    expect(suggestRequestSchema.safeParse({ domain: "job", count: 5, exclude: [...many, "extra"] }).success).toBe(false);
  });

  it("本文がオブジェクトでなければ拒否", () => {
    expect(suggestRequestSchema.safeParse(null).success).toBe(false);
    expect(suggestRequestSchema.safeParse([]).success).toBe(false);
    expect(suggestRequestSchema.safeParse("daily").success).toBe(false);
  });
});

describe("normalizeExpression（DB の expression_normalized と同じ）", () => {
  it("小文字にし、連続する空白（タブ・改行を含む）を1つにし、両端の空白を削る", () => {
    expect(normalizeExpression("  Take   Into\tAccount\n ")).toBe("take into account");
    expect(normalizeExpression("TAKE into account")).toBe("take into account");
    expect(normalizeExpression("a\r\nb")).toBe("a b");
  });

  it("句読点は残す（DB と同じ）", () => {
    expect(normalizeExpression("Thank you!")).toBe("thank you!");
  });
});

describe("dedupeKey（重複の判定）", () => {
  it("大文字・小文字、空白、文末の句読点、両端の引用符の違いを無視する", () => {
    const key = dedupeKey("take into account");
    for (const v of ["Take into account", " take  into account ", "take into account.", "\"take into account\"", "“Take into account!”"]) {
      expect(dedupeKey(v)).toBe(key);
    }
  });

  it("DB で同じとみなされる表現は必ず同じキーになる", () => {
    const pairs = [
      ["Look Forward To", "look forward to"],
      ["look\tforward\nto", "look forward to"],
      ["  Thank you!  ", "thank you!"],
    ];
    for (const [a, b] of pairs) {
      expect(normalizeExpression(a)).toBe(normalizeExpression(b));
      expect(dedupeKey(a)).toBe(dedupeKey(b));
    }
  });

  it("語が違えば別のキー", () => {
    expect(dedupeKey("look forward to")).not.toBe(dedupeKey("look forward"));
    expect(dedupeKey("affect")).not.toBe(dedupeKey("effect"));
  });

  it("句読点だけなら空", () => {
    expect(dedupeKey(" ... ")).toBe("");
  });
});

describe("pickSuggestions（Gemini の JSON の読み取りと重複の除外）", () => {
  it("単語帳にある表現（大文字・空白・句読点の違いも含む）を除く", () => {
    const raw = {
      suggestions: [item("Mitigate"), item("yield"), item("Take into account."), item("characterize")],
    };
    const out = pickSuggestions(raw, { count: 10, existing: ["mitigate", "  take  into account "] });
    expect(out?.map((s) => s.expression)).toEqual(["yield", "characterize"]);
  });

  it("この画面で表示済みの表現（exclude）を除く", () => {
    const raw = { suggestions: [item("deadline"), item("invoice"), item("shipment")] };
    const out = pickSuggestions(raw, { count: 10, existing: [], exclude: ["Invoice"] });
    expect(out?.map((s) => s.expression)).toEqual(["deadline", "shipment"]);
  });

  it("提案どうしの重複は最初の1つだけ残す", () => {
    const raw = { suggestions: [item("strength"), item("Strength"), item("strength."), item("weakness")] };
    const out = pickSuggestions(raw, { count: 10, existing: [] });
    expect(out?.map((s) => s.expression)).toEqual(["strength", "weakness"]);
  });

  it("最大 count 件", () => {
    const raw = { suggestions: Array.from({ length: 13 }, (_, i) => item(`word${i}`)) };
    expect(pickSuggestions(raw, { count: 5, existing: [] })).toHaveLength(5);
    expect(pickSuggestions(raw, { count: 10, existing: [] })).toHaveLength(10);
    expect(pickSuggestions(raw, { count: 10, existing: [] })?.[0].expression).toBe("word0");
  });

  it("除外したぶんは後ろの候補で埋める", () => {
    const raw = { suggestions: [item("a1"), item("a2"), item("a3"), item("a4"), item("a5"), item("a6"), item("a7")] };
    const out = pickSuggestions(raw, { count: 5, existing: ["a2", "A4"] });
    expect(out?.map((s) => s.expression)).toEqual(["a1", "a3", "a5", "a6", "a7"]);
  });

  it("形の合わない項目は捨て、ほかは残す", () => {
    const raw = {
      suggestions: [
        null,
        "word",
        { expression: "no meaning" },
        item("   "),
        item("x".repeat(201)),
        item("ok", { meaning: "" }),
        item("valid"),
        item("long nuance", { nuance: "n".repeat(2001) }),
      ],
    };
    const out = pickSuggestions(raw, { count: 10, existing: [] });
    expect(out?.map((s) => s.expression)).toEqual(["valid"]);
  });

  it("前後の空白を削り、省略された説明は空文字にする", () => {
    const raw = { suggestions: [{ expression: "  hypothesis ", meaning: " 仮説 " }] };
    expect(pickSuggestions(raw, { count: 5, existing: [] })).toEqual([
      { expression: "hypothesis", meaning: "仮説", nuance: "", example: "", example_translation: "" },
    ]);
  });

  it("すべて重複なら空の配列", () => {
    const raw = { suggestions: [item("apple"), item("Apple")] };
    expect(pickSuggestions(raw, { count: 5, existing: ["apple"] })).toEqual([]);
  });

  it("全体の形が違えば null", () => {
    expect(pickSuggestions(null, { count: 5, existing: [] })).toBeNull();
    expect(pickSuggestions([item("a")], { count: 5, existing: [] })).toBeNull();
    expect(pickSuggestions({ items: [item("a")] }, { count: 5, existing: [] })).toBeNull();
    expect(pickSuggestions({ suggestions: "a" }, { count: 5, existing: [] })).toBeNull();
  });
});

describe("単語帳への保存内容", () => {
  it("提案の上限ぎりぎりでも単語帳の入力の検証を通る（メモは空、元のメッセージなし）", () => {
    const raw = {
      suggestions: [
        {
          expression: "e".repeat(200),
          meaning: "m".repeat(1000),
          nuance: "n".repeat(2000),
          example: "x".repeat(1000),
          example_translation: "t".repeat(1000),
        },
      ],
    };
    const [s] = pickSuggestions(raw, { count: 5, existing: [] }) ?? [];
    const body = toVocabCreateBody(s);
    const parsed = vocabCreateSchema.safeParse(body);
    expect(parsed.success).toBe(true);
    expect(parsed.data?.notes).toBe("");
    expect(parsed.data?.source_message_id).toBeNull();
  });
});

describe("nextExcludeList（次の提案で出さない表現）", () => {
  it("新しく表示したものを先にし、重複を除く", () => {
    expect(nextExcludeList(["old1", "Old2"], ["new1", "old2"])).toEqual(["new1", "old2", "old1"]);
  });

  it(`最大 ${MAX_EXCLUDE} 件で、そのまま API の入力として通る`, () => {
    const prev = Array.from({ length: 45 }, (_, i) => `prev${i}`);
    const shown = Array.from({ length: 10 }, (_, i) => `shown${i}`);
    const list = nextExcludeList(prev, shown);
    expect(list).toHaveLength(MAX_EXCLUDE);
    expect(list.slice(0, 10)).toEqual(shown);
    expect(suggestRequestSchema.safeParse({ domain: "daily", count: 5, exclude: list }).success).toBe(true);
  });
});

describe("Gemini への指示", () => {
  it("除外で減るぶん、少し多めに頼む", () => {
    expect(geminiRequestCount(5)).toBeGreaterThan(5);
    expect(geminiRequestCount(10)).toBeGreaterThan(10);
  });

  it("知っている表現は前を優先し、重複を除き、件数と文字数に上限を付ける", () => {
    expect(knownExpressionsForPrompt(["  a  b ", "A B", "c", ""])).toEqual(["a b", "c"]);
    const many = Array.from({ length: 300 }, (_, i) => `w${i}`);
    expect(knownExpressionsForPrompt(many)).toHaveLength(200);
    expect(knownExpressionsForPrompt(many, 2)).toEqual(["w0", "w1"]);
    expect(knownExpressionsForPrompt(["aaaa", "bbbb", "cccc"], 10, 9)).toEqual(["aaaa", "bbbb"]);
  });

  it("分野・件数・知っている表現（JSON）を渡す", () => {
    const text = buildSuggestUserText({ domain: "research", count: 8, known: ["yield", 'say "hi"'] });
    expect(text).toContain("chemistry and materials science");
    expect(text).toContain("Number of items: 8");
    expect(text).toContain('["yield","say \\"hi\\""]');
  });

  it("レベルと解説の言語を指示に入れる", () => {
    const ja = buildSuggestSystemPrompt({ level: "beginner", explanationLanguage: "ja" });
    expect(ja).toContain("beginner");
    expect(ja).toContain("CEFR A1-A2");
    expect(ja).toContain("meaning: a short meaning in Japanese");
    expect(ja).toContain("Japanese translation");
    const en = buildSuggestSystemPrompt({ level: "advanced", explanationLanguage: "en" });
    expect(en).toContain("CEFR C1-C2");
    expect(en).toContain("meaning: a short meaning in English");
  });
});
