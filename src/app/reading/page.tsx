"use client";

import Link from "next/link";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { AddToVocabDialog } from "@/components/AddToVocabDialog";
import { apiFetch, ApiError } from "@/lib/fetcher";
import {
  buildSelectionContext,
  normalizeSelection,
  READING_EXPRESSION_MAX,
  READING_MAX_CHARS,
  readingLength,
  splitReadingText,
  validateReadingText,
  type ReadingQuestion,
  type ReadingQuiz,
  type ReadingQuizResponse,
} from "@/lib/reading";

type View = "sentences" | "plain";
type Size = "md" | "lg" | "xl";

const SIZE_CLASS: Record<Size, string> = {
  md: "text-base leading-7",
  lg: "text-lg leading-8",
  xl: "text-xl leading-9",
};

const CHOICE_LABELS = ["A", "B", "C", "D"];

/** 選んだ語句と、それを含む文（単語帳の解説に渡す文脈） */
interface Picked {
  text: string;
  context: string;
}

/** 問題ごとの状態：選んだ選択肢の番号、または「答えを見る」を押した */
type AnswerState = number | "shown";

/** 選択の端がどの文（data-si）にあるか */
function sentenceIndexOf(node: Node): number | null {
  const el = (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>("[data-si]");
  return el ? Number(el.dataset.si) : null;
}

/** 選んだ範囲にかかる最初と最後の文の番号。見つからなければ [-1, -1] */
function sentenceRange(reader: HTMLElement, range: Range): [number, number] {
  const start = sentenceIndexOf(range.startContainer);
  const end = sentenceIndexOf(range.endContainer);
  if (start !== null && end !== null) return [start, end];
  // 段落の端から選んだときなど：選択にかかる文を探す
  const hit: number[] = [];
  reader.querySelectorAll<HTMLElement>("[data-si]").forEach((el) => {
    if (range.intersectsNode(el)) hit.push(Number(el.dataset.si));
  });
  return hit.length > 0 ? [hit[0], hit[hit.length - 1]] : [-1, -1];
}

export default function ReadingPage() {
  const [text, setText] = useState("");
  const [mode, setMode] = useState<"edit" | "read">("edit");
  const [view, setView] = useState<View>("sentences");
  const [size, setSize] = useState<Size>("lg");
  const [picked, setPicked] = useState<Picked | null>(null);
  const [vocabTarget, setVocabTarget] = useState<Picked | null>(null);
  const [quiz, setQuiz] = useState<ReadingQuiz | null>(null);
  const [quizLoading, setQuizLoading] = useState(false);
  const [quizError, setQuizError] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<number, AnswerState>>({});
  const readerRef = useRef<HTMLDivElement>(null);

  // 段落 → 文。文には通し番号を付け、選択した位置から文を探せるようにする
  const { sentences, paragraphs } = useMemo(() => {
    const flat: string[] = [];
    const rows = splitReadingText(text).map((p) =>
      p.map((s) => {
        flat.push(s);
        return { index: flat.length - 1, text: s };
      }),
    );
    return { sentences: flat, paragraphs: rows };
  }, [text]);

  const length = readingLength(text);
  const inputError = text.trim() ? validateReadingText(text) : null;
  const canRead = text.trim().length > 0 && !inputError;

  useEffect(() => {
    if (mode !== "read") return;
    // スマホではボタンを押すと選択が消えることがあるので、選択のたびに記録しておく
    const onChange = () => {
      const sel = window.getSelection();
      const reader = readerRef.current;
      if (!sel || sel.isCollapsed || sel.rangeCount === 0 || !reader) return;
      const range = sel.getRangeAt(0);
      if (!reader.contains(range.commonAncestorContainer)) return;
      const selected = normalizeSelection(sel.toString());
      if (!selected) return;
      const [first, last] = sentenceRange(reader, range);
      setPicked({ text: selected, context: buildSelectionContext(sentences, first, last, selected) });
    };
    document.addEventListener("selectionchange", onChange);
    return () => document.removeEventListener("selectionchange", onChange);
  }, [mode, sentences]);

  function changeText(value: string) {
    setText(value);
    // 本文が変わったら、前の本文の問題と選択は使えない
    setQuiz(null);
    setAnswers({});
    setQuizError(null);
    setPicked(null);
  }

  function clearPicked() {
    window.getSelection()?.removeAllRanges();
    setPicked(null);
  }

  function startReading() {
    if (!canRead) return;
    setPicked(null);
    setMode("read");
    window.scrollTo({ top: 0 });
  }

  function backToEdit() {
    clearPicked();
    setMode("edit");
    window.scrollTo({ top: 0 });
  }

  async function loadQuiz() {
    if (quizLoading || !canRead) return;
    setQuizLoading(true);
    setQuizError(null);
    try {
      const { quiz } = await apiFetch<ReadingQuizResponse>("/api/reading/quiz", {
        method: "POST",
        body: JSON.stringify({ text: text.trim() }),
      });
      setQuiz(quiz);
      setAnswers({});
    } catch (e) {
      setQuizError(e instanceof ApiError ? e.message : "要約と問題を作れませんでした。");
    } finally {
      setQuizLoading(false);
    }
  }

  const pickedTooLong = (picked?.text.length ?? 0) > READING_EXPRESSION_MAX;

  return (
    <main className="flex flex-col gap-4">
      <header className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-bold">長文リーディング</h1>
        {mode === "read" && (
          <button className="btn-secondary shrink-0 whitespace-nowrap px-3" onClick={backToEdit} disabled={quizLoading}>
            ✏️ 編集
          </button>
        )}
      </header>

      <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
        ⚠ 貼り付けた文章は AI（Gemini の無料枠）に送られます（「内容確認」では全文、語句の解説では選んだ文）。Google
        のサービス改善に使われる場合があります。個人情報や機密は貼らないでください。本文はこのアプリのサーバーには保存しません。
        <Link href="/privacy" className="ml-1 underline">
          詳しく
        </Link>
      </div>

      {mode === "edit" ? (
        <section className="flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-sm">
            英文（{READING_MAX_CHARS.toLocaleString("en-US")}字まで）
            <textarea
              className="input min-h-56 leading-relaxed"
              value={text}
              lang="en"
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              placeholder="ニュース記事などの英文を貼り付けてください"
              onChange={(e) => changeText(e.target.value)}
            />
          </label>
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
            <span className={inputError ? "font-semibold text-red-600" : "text-zinc-500"}>
              {length.toLocaleString("en-US")} / {READING_MAX_CHARS.toLocaleString("en-US")}字
            </span>
            {inputError && (
              <span className="text-red-600">
                {inputError}
                {length > READING_MAX_CHARS && `（${(length - READING_MAX_CHARS).toLocaleString("en-US")}字オーバー）`}
              </span>
            )}
          </div>
          <div className="flex gap-2">
            <button className="btn-secondary" onClick={() => changeText("")} disabled={!text}>
              クリア
            </button>
            <button className="btn-primary flex-1 py-3" onClick={startReading} disabled={!canRead}>
              📖 読む
            </button>
          </div>
          <div className="card text-sm leading-relaxed text-zinc-600 dark:text-zinc-300">
            <p className="font-semibold">使い方</p>
            <ol className="mt-1 list-decimal pl-5">
              <li>英文を貼り付けて「読む」を押す</li>
              <li>知らない語句を長押し（パソコンはドラッグ）で選び、「📒 単語帳へ」で登録</li>
              <li>読み終わったら「内容確認」で、日本語の要約と4択問題に挑戦</li>
            </ol>
          </div>
        </section>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Segmented
              label="表示"
              value={view}
              onChange={setView}
              options={[
                { value: "sentences", label: "文ごと" },
                { value: "plain", label: "そのまま" },
              ]}
            />
            <Segmented
              label="文字"
              value={size}
              onChange={setSize}
              options={[
                { value: "md", label: "標準" },
                { value: "lg", label: "大" },
                { value: "xl", label: "特大" },
              ]}
            />
          </div>
          <p className="text-xs text-zinc-500">知らない語句は長押し（パソコンはドラッグ）で選ぶと、下に「📒 単語帳へ」が出ます。</p>

          <div ref={readerRef} lang="en" className={`card select-text wrap-break-word ${SIZE_CLASS[size]}`}>
            {view === "sentences" ? (
              <div className="flex flex-col gap-5">
                {paragraphs.map((p, pi) => (
                  <div key={pi} className="flex flex-col gap-2">
                    {p.map((s) => (
                      <p
                        key={s.index}
                        data-si={s.index}
                        className="rounded-md border-l-4 border-blue-200 bg-zinc-50 px-3 py-1 dark:border-blue-900 dark:bg-zinc-950"
                      >
                        {s.text}
                      </p>
                    ))}
                  </div>
                ))}
              </div>
            ) : (
              <div className="flex flex-col gap-4">
                {paragraphs.map((p, pi) => (
                  <p key={pi}>
                    {p.map((s, si) => (
                      <Fragment key={s.index}>
                        {si > 0 && " "}
                        <span data-si={s.index}>{s.text}</span>
                      </Fragment>
                    ))}
                  </p>
                ))}
              </div>
            )}
          </div>

          {picked && (
            <div className="sticky bottom-20 z-10 flex items-center gap-2 rounded-xl border border-zinc-200 bg-white p-2 shadow-lg dark:border-zinc-700 dark:bg-zinc-900">
              <p className="min-w-0 flex-1 truncate text-sm" lang="en">
                「{picked.text}」
              </p>
              {pickedTooLong ? (
                <span className="shrink-0 text-xs text-red-600">{READING_EXPRESSION_MAX}字までです</span>
              ) : (
                <button className="btn-primary shrink-0 px-3" onClick={() => setVocabTarget(picked)}>
                  📒 単語帳へ
                </button>
              )}
              <button className="shrink-0 px-2 text-xl leading-none text-zinc-500" onClick={clearPicked} aria-label="選択をやめる">
                ×
              </button>
            </div>
          )}

          <section className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-bold">内容確認</h2>
              {quiz && (
                <button className="btn-secondary px-3 text-xs" onClick={loadQuiz} disabled={quizLoading}>
                  {quizLoading ? "作成中…" : "🔄 作り直す"}
                </button>
              )}
            </div>
            {!quiz && (
              <>
                <button className="btn-primary py-3" onClick={loadQuiz} disabled={quizLoading}>
                  {quizLoading ? "AI が要約と問題を作成中…" : "🧠 内容確認（要約と問題を作る）"}
                </button>
                <p className="text-xs text-zinc-500">
                  日本語の要約（3文）と、内容理解の4択問題（3問）を AI が作ります。10〜20 秒ほどかかることがあります。
                </p>
              </>
            )}
            {quizError && <p className="text-sm text-red-600">{quizError}</p>}
            {quiz && (
              <>
                <details open className="card">
                  <summary className="cursor-pointer font-semibold">日本語の要約</summary>
                  <ol className="mt-2 list-decimal pl-5 text-sm leading-relaxed">
                    {quiz.summary.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ol>
                </details>
                {quiz.questions.map((q, qi) => (
                  <QuestionCard
                    key={qi}
                    number={qi + 1}
                    question={q}
                    state={answers[qi]}
                    onAnswer={(state) => setAnswers((prev) => ({ ...prev, [qi]: state }))}
                  />
                ))}
                <p className="text-xs text-zinc-500">AI の要約・問題・解説は間違えることがあります。</p>
              </>
            )}
          </section>
        </>
      )}

      {vocabTarget && (
        <AddToVocabDialog
          initialExpression={vocabTarget.text}
          context={vocabTarget.context}
          onClose={() => setVocabTarget(null)}
          onSaved={clearPicked}
        />
      )}
    </main>
  );
}

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="flex items-center gap-1.5 text-xs">
      <span className="text-zinc-500">{label}</span>
      <div role="group" aria-label={label} className="flex overflow-hidden rounded-lg border border-zinc-300 dark:border-zinc-700">
        {options.map((o) => {
          const active = o.value === value;
          return (
            <button
              key={o.value}
              type="button"
              aria-pressed={active}
              onClick={() => onChange(o.value)}
              className={`whitespace-nowrap px-2.5 py-1.5 ${
                active
                  ? "bg-blue-600 font-semibold text-white"
                  : "bg-white text-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
              }`}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function QuestionCard({
  number,
  question,
  state,
  onAnswer,
}: {
  number: number;
  question: ReadingQuestion;
  state: AnswerState | undefined;
  onAnswer: (state: AnswerState) => void;
}) {
  const revealed = state !== undefined;
  const chosen = typeof state === "number" ? state : null;
  return (
    <div className="card flex flex-col gap-2">
      <p className="font-semibold leading-relaxed" lang="en">
        Q{number}. {question.question}
      </p>
      <div className="flex flex-col gap-2">
        {question.choices.map((choice, ci) => {
          const correct = ci === question.answer;
          const style = !revealed
            ? "border-zinc-300 bg-white hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:bg-zinc-800"
            : correct
              ? "border-green-500 bg-green-50 dark:border-green-600 dark:bg-green-950"
              : chosen === ci
                ? "border-red-500 bg-red-50 dark:border-red-600 dark:bg-red-950"
                : "border-zinc-200 bg-white text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900";
          return (
            <button
              key={ci}
              type="button"
              disabled={revealed}
              onClick={() => onAnswer(ci)}
              className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-left text-sm leading-relaxed ${style}`}
            >
              <span className="font-semibold">{CHOICE_LABELS[ci]}.</span>
              <span className="min-w-0 flex-1 wrap-break-word" lang="en">
                {choice}
              </span>
              {revealed && correct && <span aria-label="正解">✓</span>}
              {revealed && !correct && chosen === ci && <span aria-label="選んだ答え">✗</span>}
            </button>
          );
        })}
      </div>
      {!revealed ? (
        <button type="button" className="self-start text-xs text-zinc-500 underline" onClick={() => onAnswer("shown")}>
          答えを見る
        </button>
      ) : (
        <div className="rounded-lg bg-zinc-100 p-3 text-sm leading-relaxed dark:bg-zinc-800">
          <p className="font-semibold">
            {chosen === null ? "" : chosen === question.answer ? "⭕ 正解！ " : "❌ 不正解 "}
            答え：{CHOICE_LABELS[question.answer]}
          </p>
          {question.explanation && <p className="mt-1 whitespace-pre-wrap">{question.explanation}</p>}
        </div>
      )}
    </div>
  );
}
