"use client";

import { useEffect, useRef, type ReactNode } from "react";

export interface ChatMessage {
  id: string | null;
  localId: string;
  role: "user" | "assistant";
  content: string;
  pending?: boolean;
  failed?: boolean;
}

interface Props {
  messages: ChatMessage[];
  onAddToVocab: (message: ChatMessage, selectedText: string) => void;
  onRetry?: (message: ChatMessage) => void;
  onSpeak?: (text: string) => void;
  /** ボタンの行に追加するボタン（画面ごとに必要なものだけ） */
  extraActions?: (message: ChatMessage) => ReactNode;
  /** ボタンの行の下に表示する内容 */
  renderBelow?: (message: ChatMessage) => ReactNode;
}

/** 会話の表示。語句を選んでから「単語帳へ」を押すと、その語句で登録画面を開く */
export function MessageList({ messages, onAddToVocab, onRetry, onSpeak, extraActions, renderBelow }: Props) {
  const selectionRef = useRef<{ text: string; localId: string | null }>({ text: "", localId: null });
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // スマホではボタンを押すと選択が消えることがあるので、選択のたびに記録しておく
    const onChange = () => {
      const sel = window.getSelection();
      const text = sel?.toString().trim() ?? "";
      if (!text || !sel?.anchorNode) return;
      const el = (sel.anchorNode instanceof Element ? sel.anchorNode : sel.anchorNode.parentElement)?.closest(
        "[data-local-id]",
      );
      selectionRef.current = { text, localId: el?.getAttribute("data-local-id") ?? null };
    };
    document.addEventListener("selectionchange", onChange);
    return () => document.removeEventListener("selectionchange", onChange);
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length]);

  return (
    <div className="flex flex-col gap-3">
      {messages.map((m) => {
        const mine = m.role === "user";
        return (
          <div key={m.localId} className={`flex flex-col ${mine ? "items-end" : "items-start"}`}>
            <div
              data-local-id={m.localId}
              className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-3 py-2 text-[15px] leading-relaxed ${
                mine
                  ? "rounded-br-sm bg-blue-600 text-white"
                  : "rounded-bl-sm border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900"
              } ${m.pending ? "opacity-60" : ""}`}
            >
              {m.content}
            </div>
            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-zinc-500">
              {m.failed && onRetry && (
                <button className="text-red-600 underline" onClick={() => onRetry(m)}>
                  送信に失敗 — もう一度送る
                </button>
              )}
              {!m.pending && !m.failed && (
                <button
                  className="underline"
                  onClick={() => {
                    const s = selectionRef.current;
                    const text = s.localId === m.localId ? s.text : "";
                    onAddToVocab(m, text);
                  }}
                >
                  📒 単語帳へ
                </button>
              )}
              {!mine && onSpeak && (
                <button className="underline" onClick={() => onSpeak(m.content)}>
                  🔊 読み上げ
                </button>
              )}
              {extraActions?.(m)}
            </div>
            {renderBelow?.(m)}
          </div>
        );
      })}
      <div ref={bottomRef} />
    </div>
  );
}
