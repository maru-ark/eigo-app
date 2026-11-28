"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { apiFetch, ApiError, formatLocal } from "@/lib/fetcher";
import { RATING_LABELS, type Rating } from "@/lib/sm2";
import type { VocabItem } from "@/lib/vocab";

const RATING_STYLE: Record<Rating, string> = {
  1: "bg-red-600 hover:bg-red-700",
  2: "bg-orange-500 hover:bg-orange-600",
  3: "bg-green-600 hover:bg-green-700",
  4: "bg-blue-600 hover:bg-blue-700",
};

export default function ReviewPage() {
  const [queue, setQueue] = useState<VocabItem[] | null>(null);
  const [nextDueAt, setNextDueAt] = useState<string | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [doneCount, setDoneCount] = useState(0);
  // 二重送信防止: 表示中のカードごとに1つの requestId を使う
  const [requestId, setRequestId] = useState("");

  const load = useCallback(async () => {
    try {
      const data = await apiFetch<{ items: VocabItem[]; nextDueAt: string | null }>("/api/review");
      setQueue(data.items);
      setNextDueAt(data.nextDueAt);
      setRevealed(false);
      setRequestId(crypto.randomUUID());
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "読み込めませんでした。");
    }
  }, []);

  useEffect(() => {
    // load() は通信を待ってから state を更新する（同期的な更新ではない）
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  const current = queue?.[0];

  async function rate(rating: Rating) {
    if (!current || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await apiFetch("/api/review", {
        method: "POST",
        body: JSON.stringify({ itemId: current.id, requestId, rating, expectedVersion: current.version }),
      });
      setDoneCount((n) => n + 1);
      setQueue((q) => q?.slice(1) ?? null);
      setRevealed(false);
      setRequestId(crypto.randomUUID());
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        // すでに記録済み・別の画面で復習済み → 最新を読み直す
        await load();
      } else {
        setError(e instanceof ApiError ? e.message : "記録できませんでした。");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="flex flex-col gap-4">
      <header className="flex items-center justify-between">
        <h1 className="text-xl font-bold">復習</h1>
        {queue && <span className="text-sm text-zinc-500">残り {queue.length} 件</span>}
      </header>
      {error && <p className="text-sm text-red-600">{error}</p>}

      {queue === null ? (
        <p className="text-sm text-zinc-500">読み込み中…</p>
      ) : !current ? (
        <div className="card flex flex-col gap-3 text-sm">
          <p className="text-base font-semibold">{doneCount > 0 ? `🎉 ${doneCount} 件の復習が終わりました！` : "今は復習する表現がありません。"}</p>
          {nextDueAt && <p>次の復習: {formatLocal(nextDueAt)}</p>}
          <div className="flex gap-2">
            <button className="btn-secondary flex-1" onClick={load}>
              再読み込み
            </button>
            <Link href="/chat" className="btn-primary flex-1">
              会話する
            </Link>
          </div>
        </div>
      ) : (
        <div className="card flex flex-col gap-4">
          <p className="text-center text-2xl font-bold">{current.expression}</p>
          {!revealed ? (
            <button className="btn-secondary py-3" onClick={() => setRevealed(true)}>
              意味を見る
            </button>
          ) : (
            <>
              <div className="flex flex-col gap-1 text-sm">
                {current.meaning && <p className="text-base">{current.meaning}</p>}
                {current.nuance && <p className="whitespace-pre-wrap text-zinc-600 dark:text-zinc-400">{current.nuance}</p>}
                {current.example && (
                  <p className="italic">
                    {current.example}
                    {current.example_translation && <span className="not-italic text-zinc-500"> — {current.example_translation}</span>}
                  </p>
                )}
                {current.notes && <p className="text-xs text-zinc-500">メモ: {current.notes}</p>}
              </div>
              <p className="text-center text-xs text-zinc-500">どのくらい思い出せましたか？</p>
              <div className="grid grid-cols-4 gap-2">
                {([1, 2, 3, 4] as Rating[]).map((r) => (
                  <button
                    key={r}
                    disabled={submitting}
                    onClick={() => rate(r)}
                    className={`rounded-lg px-1 py-3 text-sm font-semibold text-white disabled:opacity-50 ${RATING_STYLE[r]}`}
                  >
                    {RATING_LABELS[r]}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </main>
  );
}
