"use client";

import { useCallback, useEffect, useState } from "react";
import { AddToVocabDialog } from "@/components/AddToVocabDialog";
import { apiFetch, ApiError, formatLocal, formatLocalDate } from "@/lib/fetcher";
import type { VocabItem } from "@/lib/vocab";
import { sortByMistakes, type MistakeStats } from "@/lib/weak";

type EditFields = Pick<VocabItem, "expression" | "meaning" | "nuance" | "example" | "example_translation" | "notes">;
type SortKey = "newest" | "mistakes";

export default function VocabularyPage() {
  const [items, setItems] = useState<VocabItem[] | null>(null);
  const [mistakes, setMistakes] = useState<MistakeStats>({});
  const [sort, setSort] = useState<SortKey>("newest");
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<EditFields | null>(null);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const { items, mistakes } = await apiFetch<{ items: VocabItem[]; mistakes: MistakeStats }>("/api/vocabulary");
      setItems(items);
      setMistakes(mistakes ?? {});
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "読み込めませんでした。");
    }
  }, []);

  useEffect(() => {
    // load() は通信を待ってから state を更新する（同期的な更新ではない）
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  function startEdit(item: VocabItem) {
    setEditingId(item.id);
    setDraft({
      expression: item.expression,
      meaning: item.meaning,
      nuance: item.nuance,
      example: item.example,
      example_translation: item.example_translation,
      notes: item.notes,
    });
    setError(null);
  }

  async function saveEdit() {
    if (!editingId || !draft || busy) return;
    setBusy(true);
    try {
      const { item } = await apiFetch<{ item: VocabItem }>(`/api/vocabulary/${editingId}`, {
        method: "PATCH",
        body: JSON.stringify(draft),
      });
      setItems((prev) => prev?.map((x) => (x.id === item.id ? item : x)) ?? null);
      setEditingId(null);
      setDraft(null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "保存できませんでした。");
    } finally {
      setBusy(false);
    }
  }

  async function remove(item: VocabItem) {
    if (!window.confirm(`「${item.expression}」を削除しますか？（復習の記録も消えます）`)) return;
    setBusy(true);
    try {
      await apiFetch(`/api/vocabulary/${item.id}`, { method: "DELETE" });
      setItems((prev) => prev?.filter((x) => x.id !== item.id) ?? null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "削除できませんでした。");
    } finally {
      setBusy(false);
    }
  }

  const q = query.trim().toLowerCase();
  const filtered = (items ?? []).filter(
    (i) => !q || i.expression.toLowerCase().includes(q) || i.meaning.toLowerCase().includes(q),
  );
  // API は新しい順で返す。「間違いが多い順」はここで並べ替える
  const shown = sort === "mistakes" ? sortByMistakes(filtered, mistakes) : filtered;

  const field = (key: keyof EditFields, label: string, multiline = false) => (
    <label className="flex flex-col gap-1 text-sm">
      {label}
      {multiline ? (
        <textarea className="input min-h-16" value={draft?.[key] ?? ""} onChange={(e) => setDraft((d) => d && { ...d, [key]: e.target.value })} />
      ) : (
        <input className="input" value={draft?.[key] ?? ""} onChange={(e) => setDraft((d) => d && { ...d, [key]: e.target.value })} />
      )}
    </label>
  );

  return (
    <main className="flex flex-col gap-3">
      <header className="flex items-center justify-between">
        <h1 className="text-xl font-bold">単語帳</h1>
        <button className="btn-primary px-3" onClick={() => setAdding(true)}>
          ＋ 追加
        </button>
      </header>
      <div className="flex gap-2">
        <input className="input min-w-0 flex-1" placeholder="検索" value={query} onChange={(e) => setQuery(e.target.value)} />
        <select
          className="input w-auto shrink-0"
          aria-label="並べ替え"
          value={sort}
          onChange={(e) => setSort(e.target.value as SortKey)}
        >
          <option value="newest">新しい順</option>
          <option value="mistakes">間違いが多い順</option>
        </select>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}

      {items === null ? (
        <p className="text-sm text-zinc-500">読み込み中…</p>
      ) : shown.length === 0 ? (
        <div className="card text-sm text-zinc-600 dark:text-zinc-300">
          {items.length === 0 ? "まだ登録がありません。会話の中で気になった語句を「📒 単語帳へ」で登録しましょう。" : "見つかりませんでした。"}
        </div>
      ) : (
        <ul className="flex flex-col gap-2">
          {shown.map((item) => (
            <li key={item.id} className="card">
              {editingId === item.id ? (
                <div className="flex flex-col gap-2">
                  {field("expression", "表現")}
                  {field("meaning", "意味")}
                  {field("nuance", "ニュアンス・使う場面", true)}
                  {field("example", "例文")}
                  {field("example_translation", "例文の訳")}
                  {field("notes", "メモ", true)}
                  <div className="flex gap-2">
                    <button className="btn-secondary flex-1" onClick={() => setEditingId(null)}>
                      キャンセル
                    </button>
                    <button className="btn-primary flex-1" onClick={saveEdit} disabled={busy}>
                      保存
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col gap-1">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-lg font-semibold">{item.expression}</p>
                    <div className="flex shrink-0 gap-2 text-xs">
                      <button className="underline" onClick={() => startEdit(item)}>
                        編集
                      </button>
                      <button className="text-red-600 underline" onClick={() => remove(item)} disabled={busy}>
                        削除
                      </button>
                    </div>
                  </div>
                  {item.meaning && <p className="text-sm">{item.meaning}</p>}
                  {item.nuance && <p className="whitespace-pre-wrap text-sm text-zinc-600 dark:text-zinc-400">{item.nuance}</p>}
                  {item.example && (
                    <p className="text-sm italic">
                      {item.example}
                      {item.example_translation && <span className="not-italic text-zinc-500"> — {item.example_translation}</span>}
                    </p>
                  )}
                  {item.notes && <p className="whitespace-pre-wrap text-xs text-zinc-500">メモ: {item.notes}</p>}
                  <p className="flex flex-wrap gap-x-3 text-xs text-zinc-400">
                    <span>次の復習: {formatLocal(item.due_at)}</span>
                    <span className={mistakes[item.id] ? "text-red-600 dark:text-red-400" : undefined}>
                      間違えた回数: {mistakes[item.id]?.count ?? 0}回
                    </span>
                    <span>最後に間違えた日: {mistakes[item.id] ? formatLocalDate(mistakes[item.id].lastAt) : "なし"}</span>
                  </p>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {adding && (
        <AddToVocabDialog
          initialExpression=""
          onClose={() => setAdding(false)}
          onSaved={load}
        />
      )}
    </main>
  );
}
