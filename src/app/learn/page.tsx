"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { apiFetch, ApiError } from "@/lib/fetcher";
import {
  DOMAIN_LABELS,
  nextExcludeList,
  SUGGEST_COUNTS,
  SUGGEST_DOMAINS,
  toVocabCreateBody,
  type Suggestion,
  type SuggestCount,
  type SuggestDomain,
  type SuggestResponse,
} from "@/lib/suggest";

const LEVEL_LABELS: Record<string, string> = {
  beginner: "入門",
  elementary: "初級",
  intermediate: "中級",
  upper_intermediate: "中上級",
  advanced: "上級",
};

type SaveState = { status: "saved" } | { status: "duplicate" } | { status: "error"; message: string };

interface Result {
  suggestions: Suggestion[];
  domain: SuggestDomain;
  count: SuggestCount;
}

const CHOICE_CLASS =
  "flex cursor-pointer items-center justify-center rounded-lg border border-zinc-300 bg-white px-2 py-2.5 text-center text-sm " +
  "has-checked:border-blue-600 has-checked:bg-blue-50 has-checked:font-semibold has-checked:text-blue-700 " +
  "has-focus-visible:ring-2 has-focus-visible:ring-blue-300 has-disabled:cursor-not-allowed has-disabled:opacity-60 " +
  "dark:border-zinc-700 dark:bg-zinc-900 dark:has-checked:border-blue-500 dark:has-checked:bg-blue-950 dark:has-checked:text-blue-200";

/** 「研究・論文（化学・材料）」を括弧の前で折り返せるようにする */
function ChoiceLabel({ text }: { text: string }) {
  return (
    <span>
      {text.split(/(?=（)/).map((part) => (
        <span key={part} className="inline-block">
          {part}
        </span>
      ))}
    </span>
  );
}

export default function LearnPage() {
  const [domain, setDomain] = useState<SuggestDomain>("daily");
  const [count, setCount] = useState<SuggestCount>(5);
  const [level, setLevel] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [saveStates, setSaveStates] = useState<Record<number, SaveState>>({});
  const [saving, setSaving] = useState(false);
  // この画面で表示した表現（次の提案で出さないよう API に送る）
  const [shown, setShown] = useState<string[]>([]);

  useEffect(() => {
    apiFetch<{ settings: { english_level: string } }>("/api/settings")
      .then(({ settings }) => setLevel(settings.english_level))
      .catch(() => setLevel(null));
  }, []);

  async function suggest() {
    if (loading || saving) return;
    if (selected.size > 0 && !window.confirm("チェックした項目がまだ保存されていません。新しい提案に切り替えますか？")) {
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const data = await apiFetch<SuggestResponse>("/api/suggest", {
        method: "POST",
        body: JSON.stringify({ domain, count, exclude: shown }),
      });
      setResult({ suggestions: data.suggestions, domain, count });
      setSelected(new Set());
      setSaveStates({});
      setShown((prev) => nextExcludeList(prev, data.suggestions.map((s) => s.expression)));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "提案を取得できませんでした。");
    } finally {
      setLoading(false);
    }
  }

  const isDone = (i: number) => {
    const s = saveStates[i]?.status;
    return s === "saved" || s === "duplicate";
  };
  const selectable = result ? result.suggestions.map((_, i) => i).filter((i) => !isDone(i)) : [];
  const allSelected = selectable.length > 0 && selectable.every((i) => selected.has(i));

  function toggle(i: number) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });
  }

  function toggleAll() {
    setSelected(allSelected ? new Set() : new Set(selectable));
  }

  async function saveSelected() {
    if (!result || saving || selected.size === 0) return;
    setError(null);
    setSaving(true);
    const targets = [...selected].sort((a, b) => a - b);
    for (const i of targets) {
      const item = result.suggestions[i];
      if (!item) continue;
      let state: SaveState;
      try {
        await apiFetch("/api/vocabulary", { method: "POST", body: JSON.stringify(toVocabCreateBody(item)) });
        state = { status: "saved" };
      } catch (e) {
        if (e instanceof ApiError && e.status === 409) state = { status: "duplicate" };
        else state = { status: "error", message: e instanceof ApiError ? e.message : "保存できませんでした。" };
      }
      setSaveStates((prev) => ({ ...prev, [i]: state }));
      if (state.status !== "error") {
        setSelected((prev) => {
          const next = new Set(prev);
          next.delete(i);
          return next;
        });
      }
    }
    setSaving(false);
  }

  const savedCount = Object.values(saveStates).filter((s) => s.status === "saved").length;

  return (
    <main className="flex flex-col gap-4">
      <header className="flex flex-col gap-1">
        <h1 className="text-xl font-bold">単語を増やす</h1>
        <p className="text-sm text-zinc-500">
          英語レベル{level && LEVEL_LABELS[level] ? `（${LEVEL_LABELS[level]}）` : ""}と分野に合わせて、AI
          が新しい単語・表現を提案します。
          <Link href="/settings" className="ml-1 underline">
            レベルを変える
          </Link>
        </p>
      </header>

      <section className="card flex flex-col gap-4">
        <fieldset>
          <legend className="mb-2 text-sm font-semibold">分野</legend>
          <div className="grid grid-cols-2 gap-2">
            {SUGGEST_DOMAINS.map((d) => (
              <label key={d} className={CHOICE_CLASS}>
                <input
                  type="radio"
                  name="domain"
                  value={d}
                  checked={domain === d}
                  onChange={() => setDomain(d)}
                  disabled={loading}
                  className="sr-only"
                />
                <ChoiceLabel text={DOMAIN_LABELS[d]} />
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="mb-2 text-sm font-semibold">数</legend>
          <div className="grid grid-cols-2 gap-2">
            {SUGGEST_COUNTS.map((c) => (
              <label key={c} className={CHOICE_CLASS}>
                <input
                  type="radio"
                  name="count"
                  value={c}
                  checked={count === c}
                  onChange={() => setCount(c)}
                  disabled={loading}
                  className="sr-only"
                />
                {c} 個
              </label>
            ))}
          </div>
        </fieldset>
        <button className="btn-primary py-3" onClick={suggest} disabled={loading || saving}>
          {loading ? "AI が考え中…" : result ? "🔄 別の単語を提案してもらう" : "✨ 提案してもらう"}
        </button>
        <p className="text-xs leading-relaxed text-zinc-500">
          単語帳と重ならないよう、単語帳の表現（新しい順に最大 200 件）も AI（Gemini 無料枠）に送ります。
          <Link href="/privacy" className="ml-1 underline">
            詳しく
          </Link>
        </p>
      </section>

      {error && <p className="text-sm text-red-600">{error}</p>}

      {result && (
        <section className="flex flex-col gap-3" aria-live="polite">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-semibold">
              提案 {result.suggestions.length} 件
              <span className="ml-1 text-xs font-normal text-zinc-500">· {DOMAIN_LABELS[result.domain]}</span>
            </h2>
            {selectable.length > 0 && (
              <button className="shrink-0 text-xs underline" onClick={toggleAll} disabled={saving}>
                {allSelected ? "選択を外す" : "すべて選ぶ"}
              </button>
            )}
          </div>

          {result.suggestions.length === 0 ? (
            <div className="card text-sm text-zinc-600 dark:text-zinc-300">
              新しい候補が見つかりませんでした。もう一度お試しください。
            </div>
          ) : (
            <>
              {result.suggestions.length < result.count && (
                <p className="text-xs text-zinc-500">単語帳にある表現などを除いたため、{result.suggestions.length} 件になりました。</p>
              )}
              <ul className="flex flex-col gap-2">
                {result.suggestions.map((s, i) => {
                  const state = saveStates[i];
                  const done = isDone(i);
                  const checked = selected.has(i);
                  return (
                    <li
                      key={`${i}-${s.expression}`}
                      className={`card ${checked ? "ring-2 ring-blue-500" : ""} ${done ? "opacity-70" : ""}`}
                    >
                      <label className={`flex items-start gap-3 ${done ? "" : "cursor-pointer"}`}>
                        <input
                          type="checkbox"
                          className="mt-1.5 size-5 shrink-0 accent-blue-600"
                          checked={checked}
                          disabled={done || saving}
                          onChange={() => toggle(i)}
                          aria-label={`${s.expression} を選ぶ`}
                        />
                        <div className="flex min-w-0 flex-1 flex-col gap-1 break-words">
                          <p className="text-lg font-semibold">{s.expression}</p>
                          <p className="text-sm">{s.meaning}</p>
                          {s.nuance && (
                            <p className="whitespace-pre-wrap text-sm text-zinc-600 dark:text-zinc-400">{s.nuance}</p>
                          )}
                          {s.example && (
                            <p className="text-sm italic">
                              {s.example}
                              {s.example_translation && (
                                <span className="not-italic text-zinc-500"> — {s.example_translation}</span>
                              )}
                            </p>
                          )}
                          {state?.status === "saved" && (
                            <p className="text-xs font-semibold text-green-700 dark:text-green-400">✓ 単語帳に保存しました</p>
                          )}
                          {state?.status === "duplicate" && (
                            <p className="text-xs text-zinc-500">すでに単語帳にあります</p>
                          )}
                          {state?.status === "error" && <p className="text-xs text-red-600">{state.message}</p>}
                        </div>
                      </label>
                    </li>
                  );
                })}
              </ul>
              <p className="text-xs text-zinc-500">
                AI の提案は間違えることがあります。内容を確認してから保存してください（保存後も単語帳で編集できます）。
              </p>
              {savedCount > 0 && (
                <div className="card flex flex-col gap-3 text-sm">
                  <p>✓ {savedCount} 件を単語帳に保存しました。復習の一覧に入っています。</p>
                  <div className="flex gap-2">
                    <Link href="/vocabulary" className="btn-secondary flex-1">
                      単語帳を見る
                    </Link>
                    <Link href="/review" className="btn-primary flex-1">
                      復習する
                    </Link>
                  </div>
                </div>
              )}
              <button className="btn-primary py-3" onClick={saveSelected} disabled={saving || selected.size === 0}>
                {saving ? "保存中…" : `チェックした ${selected.size} 件を単語帳に保存`}
              </button>
            </>
          )}
          <button className="btn-secondary" onClick={suggest} disabled={loading || saving}>
            {loading ? "AI が考え中…" : "🔄 別の単語を提案してもらう"}
          </button>
        </section>
      )}
    </main>
  );
}
