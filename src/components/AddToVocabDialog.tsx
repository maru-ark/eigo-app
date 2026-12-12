"use client";

import { useState } from "react";
import { apiFetch, ApiError } from "@/lib/fetcher";
import type { ExplainResult } from "@/lib/validation";

interface Props {
  initialExpression: string;
  /** メモの初期値（例：「自分の言い方：〜」） */
  initialNotes?: string;
  context?: string;
  sourceMessageId?: string | null;
  onClose: () => void;
  onSaved?: () => void;
}

const EMPTY = { meaning: "", nuance: "", example: "", example_translation: "", notes: "" };

export function AddToVocabDialog({ initialExpression, initialNotes, context, sourceMessageId, onClose, onSaved }: Props) {
  const [expression, setExpression] = useState(initialExpression.trim().slice(0, 200));
  const [fields, setFields] = useState({ ...EMPTY, notes: (initialNotes ?? "").slice(0, 2000) });
  const [explaining, setExplaining] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  async function explain() {
    if (!expression.trim()) return;
    setError(null);
    setExplaining(true);
    try {
      const { explanation } = await apiFetch<{ explanation: ExplainResult }>("/api/explain", {
        method: "POST",
        body: JSON.stringify({ expression: expression.trim(), context: context?.slice(0, 1000) }),
      });
      setExpression(explanation.expression || expression);
      setFields((f) => ({
        ...f,
        meaning: explanation.meaning,
        nuance: explanation.nuance,
        example: explanation.example,
        example_translation: explanation.example_translation,
      }));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "解説を取得できませんでした。");
    } finally {
      setExplaining(false);
    }
  }

  async function save() {
    if (!expression.trim() || saving) return;
    setError(null);
    setSaving(true);
    try {
      await apiFetch("/api/vocabulary", {
        method: "POST",
        body: JSON.stringify({ expression: expression.trim(), ...fields, source_message_id: sourceMessageId ?? null }),
      });
      setSaved(true);
      onSaved?.();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "登録できませんでした。");
    } finally {
      setSaving(false);
    }
  }

  const set = (key: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setFields((f) => ({ ...f, [key]: e.target.value }));

  return (
    <div className="fixed inset-0 z-30 flex items-end justify-center bg-black/40 sm:items-center" role="dialog" aria-modal="true">
      <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white p-4 shadow-xl dark:bg-zinc-900 sm:rounded-2xl">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-semibold">単語帳に追加</h2>
          <button onClick={onClose} className="text-2xl leading-none text-zinc-500" aria-label="閉じる">
            ×
          </button>
        </div>
        {saved ? (
          <div className="flex flex-col gap-3">
            <p className="text-sm">「{expression}」を単語帳に登録しました。</p>
            <button className="btn-primary" onClick={onClose}>
              閉じる
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <label className="flex flex-col gap-1 text-sm">
              表現（英語）
              <input className="input" value={expression} maxLength={200} onChange={(e) => setExpression(e.target.value)} />
            </label>
            <button className="btn-secondary" onClick={explain} disabled={explaining || !expression.trim()}>
              {explaining ? "AI が解説を作成中…" : "✨ AI に意味と例文を解説してもらう"}
            </button>
            <p className="text-xs text-zinc-500">AI の解説は間違えることがあります。内容を確認・編集してから登録してください。</p>
            <label className="flex flex-col gap-1 text-sm">
              意味
              <input className="input" value={fields.meaning} onChange={set("meaning")} maxLength={1000} />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              ニュアンス・使う場面
              <textarea className="input min-h-20" value={fields.nuance} onChange={set("nuance")} maxLength={2000} />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              例文
              <input className="input" value={fields.example} onChange={set("example")} maxLength={1000} />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              例文の訳
              <input className="input" value={fields.example_translation} onChange={set("example_translation")} maxLength={1000} />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              メモ
              <textarea className="input min-h-16" value={fields.notes} onChange={set("notes")} maxLength={2000} />
            </label>
            {error && <p className="text-sm text-red-600">{error}</p>}
            <div className="flex gap-2">
              <button className="btn-secondary flex-1" onClick={onClose}>
                やめる
              </button>
              <button className="btn-primary flex-1" onClick={save} disabled={saving || !expression.trim()}>
                {saving ? "登録中…" : "この内容で登録"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
