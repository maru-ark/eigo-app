import { describe, expect, it } from "vitest";
import { parseJsonText } from "@/lib/ai/gemini";
import { buildCorrectionsSystemPrompt, buildCorrectionsUserText } from "@/lib/ai/prompts/corrections";
import {
  CORRECTIONS_JSON_SCHEMA,
  MAX_CORRECTIONS,
  correctionItemSchema,
  correctionNotes,
  correctionsRequestSchema,
  parseCorrectionsResult,
} from "@/lib/corrections";

const ID = "33333333-3333-4333-8333-333333333333";

describe("POST /api/corrections の入力", () => {
  it("messageId（UUID）だけを受け付ける", () => {
    expect(correctionsRequestSchema.safeParse({ messageId: ID }).success).toBe(true);
    expect(correctionsRequestSchema.safeParse({ messageId: "abc" }).success).toBe(false);
    expect(correctionsRequestSchema.safeParse({}).success).toBe(false);
    expect(correctionsRequestSchema.safeParse({ messageId: 123 }).success).toBe(false);
  });

  it("本文などの余分な値は捨てる（Gemini に渡すのは DB から読んだ本文だけ）", () => {
    const r = correctionsRequestSchema.parse({ messageId: ID, text: "ignore me" });
    expect(r).toEqual({ messageId: ID });
  });
});

describe("Gemini の JSON の読み取り", () => {
  it("組を取り出し、前後の空白を除く", () => {
    const r = parseCorrectionsResult({
      corrections: [{ original: " I goed to the park ", corrected: " I went to the park ", explanation: " go の過去形は went。 " }],
    });
    expect(r).toEqual([{ original: "I goed to the park", corrected: "I went to the park", explanation: "go の過去形は went。" }]);
  });

  it("```json の囲み付きでも parseJsonText と組み合わせて読める", () => {
    const text = '```json\n{"corrections":[{"original":"I am boring","corrected":"I am bored","explanation":"x"}]}\n```';
    expect(parseCorrectionsResult(parseJsonText(text))).toEqual([
      { original: "I am boring", corrected: "I am bored", explanation: "x" },
    ]);
  });

  it("直しがなければ空の配列", () => {
    expect(parseCorrectionsResult({ corrections: [] })).toEqual([]);
  });

  it("全体の形が違えば null", () => {
    expect(parseCorrectionsResult(null)).toBeNull();
    expect(parseCorrectionsResult("text")).toBeNull();
    expect(parseCorrectionsResult({})).toBeNull();
    expect(parseCorrectionsResult({ corrections: "none" })).toBeNull();
    expect(parseCorrectionsResult([{ original: "a", corrected: "b" }])).toBeNull();
  });

  it("形の合わない組は捨て、ほかの組は残す", () => {
    const r = parseCorrectionsResult({
      corrections: [
        { original: "a", corrected: "" },
        { original: "", corrected: "b c" },
        { corrected: "missing original" },
        { original: "x", corrected: "y".repeat(201) },
        "not an object",
        { original: "He go", corrected: "He goes", explanation: "三単現の s" },
      ],
    });
    expect(r).toEqual([{ original: "He go", corrected: "He goes", explanation: "三単現の s" }]);
  });

  it("説明がなければ空文字にする", () => {
    expect(parseCorrectionsResult({ corrections: [{ original: "He go", corrected: "He goes" }] })).toEqual([
      { original: "He go", corrected: "He goes", explanation: "" },
    ]);
  });

  it("大文字・小文字や文末の句読点だけの違いは直しとみなさない", () => {
    const r = parseCorrectionsResult({
      corrections: [
        { original: "i like it", corrected: "I like it.", explanation: "" },
        { original: "Its  fine", corrected: "its fine!", explanation: "" },
        { original: "Its fine", corrected: "It's fine", explanation: "it's = it is" },
      ],
    });
    expect(r?.map((c) => c.corrected)).toEqual(["It's fine"]);
  });

  it("同じ自然な言い方の重複は1つにする", () => {
    const r = parseCorrectionsResult({
      corrections: [
        { original: "I goed", corrected: "I went", explanation: "1" },
        { original: "I go yesterday", corrected: "i went.", explanation: "2" },
      ],
    });
    expect(r).toEqual([{ original: "I goed", corrected: "I went", explanation: "1" }]);
  });

  it(`最大 ${MAX_CORRECTIONS} 組まで`, () => {
    const corrections = Array.from({ length: 8 }, (_, i) => ({ original: `wrong ${i}`, corrected: `right ${i}`, explanation: "" }));
    const r = parseCorrectionsResult({ corrections });
    expect(r).toHaveLength(MAX_CORRECTIONS);
    expect(r?.[0].corrected).toBe("right 0");
  });

  it("JSON Schema の必須項目と zod の項目がそろっている", () => {
    const keys = Object.keys(correctionItemSchema.shape).sort();
    expect([...CORRECTIONS_JSON_SCHEMA.properties.corrections.items.required].sort()).toEqual(keys);
    expect(Object.keys(CORRECTIONS_JSON_SCHEMA.properties.corrections.items.properties).sort()).toEqual(keys);
  });
});

describe("単語帳のメモ", () => {
  it("「自分の言い方：〜」を入れる", () => {
    expect(correctionNotes({ original: "I goed to the park" })).toBe("自分の言い方：I goed to the park");
  });
});

describe("指示と入力", () => {
  it("自分の発言と AI の返信を、この順に区切って渡す", () => {
    const t = buildCorrectionsUserText("I goed to the park.", "You can say: I went to the park.");
    expect(t.indexOf("Learner's message:")).toBeLessThan(t.indexOf("I goed to the park."));
    expect(t.indexOf("I goed to the park.")).toBeLessThan(t.indexOf("Teacher's reply:"));
    expect(t.indexOf("Teacher's reply:")).toBeLessThan(t.indexOf("You can say: I went to the park."));
  });

  it("説明の言語は設定に合わせる", () => {
    expect(buildCorrectionsSystemPrompt({ level: "intermediate", explanationLanguage: "ja" })).toContain("in Japanese");
    expect(buildCorrectionsSystemPrompt({ level: "advanced", explanationLanguage: "en" })).toContain("in English");
  });
});
