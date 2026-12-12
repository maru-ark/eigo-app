// 「直された表現を見る」で使う指示（会話の先生の指示 teacher.ts とは別）
import type { EnglishLevel, ExplanationLanguage } from "@/lib/ai/prompts/teacher";
import { MAX_CORRECTIONS } from "@/lib/corrections";

export function buildCorrectionsSystemPrompt(opts: {
  level: EnglishLevel;
  explanationLanguage: ExplanationLanguage;
}): string {
  const explainIn = opts.explanationLanguage === "ja" ? "Japanese" : "English";
  return [
    "You review one exchange between a Japanese-speaking English learner and their English conversation teacher.",
    `The learner's self-reported level is ${opts.level}.`,
    "Find the places where the teacher's reply corrected the learner's English, and list them.",
    "Return only JSON that matches the given schema:",
    "- corrections: an array of the corrections. Use an empty array if the teacher made no corrections.",
    "  - original: the learner's wording that was corrected, copied exactly from the learner's message. Use only the relevant phrase or sentence.",
    "  - corrected: the natural English wording the teacher suggested for it (a phrase or one sentence, under 200 characters).",
    `  - explanation: one or two short sentences in ${explainIn} explaining why the corrected wording is more natural.`,
    "Rules:",
    "- Include only corrections that the teacher's reply actually made, either explicitly or by restating the learner's sentence in a corrected form. Do not add corrections of your own.",
    "- Ignore differences only in punctuation or capitalization.",
    "- If the learner wrote in Japanese or asked how to say something, the teacher's answer is not a correction. Do not include it.",
    `- List at most ${MAX_CORRECTIONS} corrections.`,
    "- Do not comment on the learner's ability.",
  ].join("\n");
}

/** 自分の発言と AI の返信を、区切りを付けて1つの入力にする */
export function buildCorrectionsUserText(learnerText: string, teacherReply: string): string {
  return [
    "Learner's message:",
    "<<<",
    learnerText,
    ">>>",
    "",
    "Teacher's reply:",
    "<<<",
    teacherReply,
    ">>>",
  ].join("\n");
}
