"use client";

import type { CorrectionsEntry } from "@/hooks/useCorrections";
import type { Correction } from "@/lib/corrections";

interface Props {
  entry: CorrectionsEntry;
  isSaved: (index: number) => boolean;
  onRetry: () => void;
  onAdd: (correction: Correction, index: number, userMessageId: string) => void;
}

/** AI の返信の下に「自分の言い方 → 自然な言い方」の組を表示する */
export function CorrectionsPanel({ entry, isSaved, onRetry, onAdd }: Props) {
  return (
    <div
      className="mt-2 w-full max-w-[85%] rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm dark:border-emerald-900/60 dark:bg-emerald-950/30"
      aria-live="polite"
    >
      {entry.status === "loading" && <p className="text-zinc-500">AI が直された表現を探しています…</p>}

      {entry.status === "error" && (
        <div className="flex flex-col items-start gap-2">
          <p className="text-red-600">{entry.message}</p>
          <button className="btn-secondary px-3 py-1 text-xs" onClick={onRetry}>
            もう一度
          </button>
        </div>
      )}

      {entry.status === "done" &&
        (entry.corrections.length === 0 ? (
          <p className="text-zinc-600 dark:text-zinc-300">この返信に直しはありません。</p>
        ) : (
          <>
            <ul className="flex flex-col divide-y divide-emerald-200 dark:divide-emerald-900/60">
              {entry.corrections.map((c, i) => (
                <li key={i} className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0">
                  <div>
                    <p className="text-[11px] text-zinc-500">自分の言い方</p>
                    <p className="break-words text-zinc-600 dark:text-zinc-400">{c.original}</p>
                  </div>
                  <div>
                    <p className="text-[11px] text-zinc-500">自然な言い方</p>
                    <p className="break-words font-medium">{c.corrected}</p>
                  </div>
                  {c.explanation && (
                    <p className="break-words text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">{c.explanation}</p>
                  )}
                  <div className="mt-1">
                    {isSaved(i) ? (
                      <span className="text-xs text-green-700 dark:text-green-400">✓ 単語帳に登録しました</span>
                    ) : (
                      <button
                        className="btn-secondary px-3 py-1 text-xs"
                        onClick={() => onAdd(c, i, entry.userMessageId)}
                      >
                        📒 単語帳に入れる
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-zinc-500">AI の判断は間違えることがあります。</p>
          </>
        ))}
    </div>
  );
}
