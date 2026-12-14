// 長文リーディング（/reading）のロジック。画面とサーバーの両方で使う
// - 入力の検証（最大 5,000 字）
// - 段落と文への分割（略語・小数・引用符・行の折り返しを考慮）
// - 単語帳に渡す文脈（選んだ語句を含む文）の切り出し
// - 「内容確認」（要約と4択問題）の JSON の読み取り
import { z } from "zod";

/** 貼り付けられる英文の最大文字数 */
export const READING_MAX_CHARS = 5000;
/** 単語帳の解説（/api/explain）に渡せる文脈の最大文字数 */
export const READING_CONTEXT_MAX = 1000;
/** 単語帳の表現の最大文字数 */
export const READING_EXPRESSION_MAX = 200;

// ---------------------------------------------------------------- 入力の検証

export const readingTextSchema = z
  .string()
  .trim()
  .min(1, "英文を貼り付けてください")
  .max(READING_MAX_CHARS, `${READING_MAX_CHARS.toLocaleString("en-US")}字以内にしてください`);

export const readingQuizRequestSchema = z.object({ text: readingTextSchema });

/** 数える文字数（前後の空白は数えない。サーバーの検証と同じ数え方） */
export function readingLength(text: string): number {
  return text.trim().length;
}

/** 画面用の検証。問題があればメッセージ、なければ null */
export function validateReadingText(text: string): string | null {
  const result = readingTextSchema.safeParse(text);
  return result.success ? null : (result.error.issues[0]?.message ?? "入力内容に誤りがあります");
}

// ---------------------------------------------------------------- 文の分割

// 文の終わりの記号のあとに来てもよい閉じ記号
const CLOSERS = `"'”’)\\]}»`;
// 文の終わりの候補：終わりの記号 + 閉じ記号 + 空白
const BOUNDARY = new RegExp(`[.!?…]+[${CLOSERS}]*\\s+`, "gu");
// 次の文の始まりとして認める文字（大文字・数字・かな漢字・開き記号）
const SENTENCE_START = /[\p{Lu}\p{Lt}\p{Lo}\p{N}"“‘'(\[«¿¡]/u;

/** 名前などの前に付く略語。後ろが大文字でも文を区切らない */
const NO_SPLIT_ABBREVIATIONS = new Set([
  "mr", "mrs", "ms", "mx", "dr", "prof", "rev", "hon", "gen", "gov", "sen", "rep", "lt", "col", "capt",
  "cmdr", "sgt", "st", "mt", "ft", "messrs", "mme", "mlle", "pres", "supt",
  "e.g", "i.e", "cf", "vs", "viz", "al", "approx", "ca",
  "fig", "figs", "eq", "eqs", "ref", "refs", "tab",
]);

/** 後ろに数字が来るときだけ文を区切らない略語（No. 5, Jan. 3, pp. 12 など） */
const NUMBER_ABBREVIATIONS = new Set([
  "no", "nos", "vol", "vols", "p", "pp", "ch", "sec", "art", "op",
  "jan", "feb", "mar", "apr", "jun", "jul", "aug", "sep", "sept", "oct", "nov", "dec",
]);

/** 行頭の番号（"1." "a." "iv." など）だけの文か */
const LIST_MARKER = /^(?:\d{1,3}|[a-zA-Z]|[ivx]{1,4}|[IVX]{1,4})$/;

/** 1つの段落を文に分ける */
export function splitSentences(paragraph: string): string[] {
  const text = paragraph.replace(/\s+/g, " ").trim();
  if (!text) return [];
  const sentences: string[] = [];
  let start = 0;
  BOUNDARY.lastIndex = 0;
  for (let m = BOUNDARY.exec(text); m; m = BOUNDARY.exec(text)) {
    const end = m.index + m[0].length; // 次の文の始まり
    if (end >= text.length) break;
    const next = text[end];
    if (!SENTENCE_START.test(next)) continue;

    const mark = m[0].trimEnd();
    if (mark === ".") {
      const before = text.slice(start, m.index);
      if (!shouldSplitAfterPeriod(before, next)) continue;
    }
    const sentence = text.slice(start, end).trim();
    if (sentence) sentences.push(sentence);
    start = end;
  }
  const rest = text.slice(start).trim();
  if (rest) sentences.push(rest);
  return sentences;
}

/** "." のあとで文を区切ってよいか。before は今の文の始まりから "." の直前まで */
function shouldSplitAfterPeriod(before: string, next: string): boolean {
  const trimmed = before.trim();
  if (LIST_MARKER.test(trimmed)) return false; // "1. Introduction" の "1."
  const lastWord = /(\S+)$/.exec(trimmed)?.[1] ?? "";
  // 先頭の開き記号を除く（"(Fig" → "Fig"）
  const word = lastWord.replace(/^[^\p{L}\p{N}]+/u, "");
  if (!word) return true;
  const lower = word.toLowerCase();
  if (NO_SPLIT_ABBREVIATIONS.has(lower)) return false;
  if (NUMBER_ABBREVIATIONS.has(lower) && /\p{N}/u.test(next)) return false;
  // 名前の頭文字（J. K. Rowling）。文末に来やすい "I" は除く
  if (/^\p{Lu}$/u.test(word) && word !== "I") return false;
  // 大文字の略称（U.S. / U.K. / U.S.A.）
  if (/^(?:\p{Lu}\.)+\p{Lu}$/u.test(word)) return false;
  return true;
}

/** 前の行が文の途中で折り返されていて、次の行とつなぐべきか */
function isWrappedLine(prev: string, next: string): boolean {
  // 前の行がカンマ・セミコロン・ハイフンで終わる
  if (/[,;\-–]$/.test(prev)) return true;
  // 前の行が文の終わりの記号で終わらず、次の行が小文字で始まる
  const endsSentence = new RegExp(`[.!?…:][${CLOSERS}]*$`, "u").test(prev);
  return !endsSentence && /^\p{Ll}/u.test(next);
}

/**
 * 英文を段落に分ける。空行と改行を段落の区切りとし、
 * 文の途中で折り返された行（次の行が小文字で始まるなど）はつなぐ
 */
export function splitParagraphs(text: string): string[] {
  const lines = text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[\s　]+/g, " ").trim());
  const paragraphs: string[] = [];
  let current = "";
  for (const line of lines) {
    if (!line) {
      if (current) paragraphs.push(current);
      current = "";
    } else if (!current) {
      current = line;
    } else if (isWrappedLine(current, line)) {
      // "poly-\nmer" のような単語の途中のハイフンは空白を入れずにつなぐ
      current = /\p{L}-$/u.test(current) && /^\p{Ll}/u.test(line) ? current + line : `${current} ${line}`;
    } else {
      paragraphs.push(current);
      current = line;
    }
  }
  if (current) paragraphs.push(current);
  return paragraphs;
}

/** 英文を段落ごとの文の配列にする */
export function splitReadingText(text: string): string[][] {
  return splitParagraphs(text)
    .map(splitSentences)
    .filter((sentences) => sentences.length > 0);
}

// ---------------------------------------------------------------- 単語帳に渡す文脈

/** 選んだ文字列の空白（改行を含む）を1つの半角空白にそろえる */
export function normalizeSelection(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/**
 * 文脈を max 文字以内にする。長すぎる場合は、選んだ語句が中央に来るように切り出し、
 * 切った側に「…」を付ける
 */
export function contextAround(sentence: string, selected: string, max = READING_CONTEXT_MAX): string {
  const text = sentence.trim();
  if (text.length <= max) return text;
  const room = max - 2; // 前後の「…」の分
  let index = selected ? text.indexOf(selected) : -1;
  if (index < 0 && selected) index = text.toLowerCase().indexOf(selected.toLowerCase());
  if (index < 0) return `${text.slice(0, max - 1).trimEnd()}…`;
  let start = Math.max(0, index - Math.floor((room - Math.min(selected.length, room)) / 2));
  const end = Math.min(text.length, start + room);
  start = Math.max(0, end - room);
  const head = start > 0 ? "…" : "";
  const tail = end < text.length ? "…" : "";
  return `${head}${text.slice(start, end).trim()}${tail}`;
}

/**
 * 選んだ範囲にかかる文（first 番目から last 番目）をつないで文脈にする。
 * 番号が範囲外なら、選んだ語句そのものを返す
 */
export function buildSelectionContext(
  sentences: string[],
  first: number,
  last: number,
  selected: string,
  max = READING_CONTEXT_MAX,
): string {
  const from = Math.max(0, Math.min(first, last));
  const to = Math.min(sentences.length - 1, Math.max(first, last));
  if (!Number.isInteger(from) || !Number.isInteger(to) || from > to) return selected.slice(0, max);
  return contextAround(sentences.slice(from, to + 1).join(" "), selected, max);
}

// ---------------------------------------------------------------- 内容確認（要約と問題）

export interface ReadingQuestion {
  question: string;
  /** 4つの選択肢（ラベルなし） */
  choices: string[];
  /** 正解の番号（0〜3） */
  answer: number;
  explanation: string;
}

export interface ReadingQuiz {
  /** 日本語の要約（3文） */
  summary: string[];
  questions: ReadingQuestion[];
}

export interface ReadingQuizResponse {
  quiz: ReadingQuiz;
}

export const QUIZ_SUMMARY_COUNT = 3;
export const QUIZ_QUESTION_COUNT = 3;
export const QUIZ_CHOICE_COUNT = 4;

/** Gemini に渡す JSON Schema */
export const READING_QUIZ_JSON_SCHEMA = {
  type: "object",
  properties: {
    summary: {
      type: "array",
      items: { type: "string" },
      minItems: QUIZ_SUMMARY_COUNT,
      maxItems: QUIZ_SUMMARY_COUNT,
    },
    questions: {
      type: "array",
      minItems: QUIZ_QUESTION_COUNT,
      maxItems: QUIZ_QUESTION_COUNT,
      items: {
        type: "object",
        properties: {
          question: { type: "string" },
          choices: {
            type: "array",
            items: { type: "string" },
            minItems: QUIZ_CHOICE_COUNT,
            maxItems: QUIZ_CHOICE_COUNT,
          },
          answer_index: { type: "integer", minimum: 0, maximum: QUIZ_CHOICE_COUNT - 1 },
          explanation: { type: "string" },
        },
        required: ["question", "choices", "answer_index", "explanation"],
      },
    },
  },
  required: ["summary", "questions"],
};

const SUMMARY_SENTENCE_MAX = 500;
const QUESTION_MAX = 500;
const CHOICE_MAX = 300;
const EXPLANATION_MAX = 1000;

const LABELS = ["ABCD", "abcd", "1234"];

/** すべての選択肢に順番どおりのラベル（"A. " "(b) " "3) " など）が付いていたら外す */
function stripChoiceLabels(choices: string[]): string[] {
  for (const labels of LABELS) {
    const patterns = choices.map((_, i) => new RegExp(`^(?:\\(${labels[i]}\\)|${labels[i]}[.:)])\\s*`));
    if (choices.every((c, i) => patterns[i].test(c))) {
      return choices.map((c, i) => c.replace(patterns[i], "").trim());
    }
  }
  return choices;
}

/** 正解の番号を読む（0〜3 の整数、または "A"〜"D"） */
function readAnswer(value: unknown): number | null {
  if (typeof value === "number" && Number.isInteger(value) && value >= 0 && value < QUIZ_CHOICE_COUNT) return value;
  if (typeof value === "string") {
    const v = value.trim();
    if (/^[A-D]$/i.test(v)) return v.toUpperCase().charCodeAt(0) - 65;
  }
  return null;
}

function readQuestion(value: unknown): ReadingQuestion | null {
  if (!value || typeof value !== "object") return null;
  const q = value as Record<string, unknown>;
  const question = typeof q.question === "string" ? q.question.trim() : "";
  if (!question || question.length > QUESTION_MAX) return null;

  if (!Array.isArray(q.choices) || q.choices.length !== QUIZ_CHOICE_COUNT) return null;
  if (!q.choices.every((c) => typeof c === "string")) return null;
  const choices = stripChoiceLabels((q.choices as string[]).map((c) => c.trim()));
  if (choices.some((c) => !c || c.length > CHOICE_MAX)) return null;
  // 同じ選択肢があると正解が決まらない
  if (new Set(choices.map((c) => c.toLowerCase())).size !== choices.length) return null;

  const answer = readAnswer(q.answer_index ?? q.answer);
  if (answer === null) return null;

  const explanation = typeof q.explanation === "string" ? q.explanation.trim() : "";
  if (explanation.length > EXPLANATION_MAX) return null;

  return { question, choices, answer, explanation };
}

/** 要約を読む（文字列の配列。1つの文字列で返ってきたら「。」で分ける） */
function readSummary(value: unknown): string[] {
  let items: unknown[];
  if (Array.isArray(value)) items = value;
  else if (typeof value === "string") items = value.match(/[^。．！？!?]+[。．！？!?]*/g) ?? [];
  else return [];
  return items
    .filter((s): s is string => typeof s === "string")
    .map((s) => s.trim())
    .filter((s) => s && s.length <= SUMMARY_SENTENCE_MAX)
    .slice(0, QUIZ_SUMMARY_COUNT);
}

/**
 * Gemini が返した JSON から要約と問題を取り出す。
 * 形の崩れた問題は除き、要約か問題が1つも残らなければ null
 */
export function parseReadingQuiz(raw: unknown): ReadingQuiz | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const data = raw as Record<string, unknown>;
  const summary = readSummary(data.summary);
  const questions = (Array.isArray(data.questions) ? data.questions : [])
    .map(readQuestion)
    .filter((q): q is ReadingQuestion => q !== null)
    .slice(0, QUIZ_QUESTION_COUNT);
  if (summary.length === 0 || questions.length === 0) return null;
  return { summary, questions };
}
