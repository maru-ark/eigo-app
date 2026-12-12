"use client";

import { useCallback, useRef, useState } from "react";
import type { Correction, CorrectionsResponse } from "@/lib/corrections";
import { apiFetch, ApiError } from "@/lib/fetcher";

/** AI の返信 1件ごとの「直された表現」の状態 */
export type CorrectionsEntry =
  | { open: boolean; status: "loading" }
  | { open: boolean; status: "error"; message: string }
  | { open: boolean; status: "done"; userMessageId: string; corrections: Correction[] };

/** 「直された表現を見る」の開閉と取得。キーは AI の返信のメッセージ ID */
export function useCorrections() {
  const [entries, setEntries] = useState<Record<string, CorrectionsEntry>>({});
  // 同じ返信を二重に問い合わせない
  const inFlight = useRef(new Set<string>());

  const load = useCallback(async (messageId: string) => {
    if (inFlight.current.has(messageId)) return;
    inFlight.current.add(messageId);
    setEntries((prev) => ({ ...prev, [messageId]: { open: true, status: "loading" } }));
    try {
      const data = await apiFetch<CorrectionsResponse>("/api/corrections", {
        method: "POST",
        body: JSON.stringify({ messageId }),
      });
      setEntries((prev) => ({
        ...prev,
        [messageId]: {
          open: prev[messageId]?.open ?? true,
          status: "done",
          userMessageId: data.userMessageId,
          corrections: data.corrections,
        },
      }));
    } catch (e) {
      setEntries((prev) => ({
        ...prev,
        [messageId]: {
          open: prev[messageId]?.open ?? true,
          status: "error",
          message: e instanceof ApiError ? e.message : "直された表現を取得できませんでした。",
        },
      }));
    } finally {
      inFlight.current.delete(messageId);
    }
  }, []);

  const setOpen = useCallback((messageId: string, open: boolean) => {
    setEntries((prev) => (prev[messageId] ? { ...prev, [messageId]: { ...prev[messageId], open } } : prev));
  }, []);

  /** 初回と失敗後は問い合わせ、取得済みなら開閉だけ */
  function toggle(messageId: string) {
    const current = entries[messageId];
    if (!current || (!current.open && current.status === "error")) {
      void load(messageId);
      return;
    }
    setOpen(messageId, !current.open);
  }

  const reset = useCallback(() => setEntries({}), []);

  return { entries, toggle, retry: load, reset };
}
