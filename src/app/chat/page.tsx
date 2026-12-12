"use client";

import { useCallback, useRef, useState } from "react";
import { AddToVocabDialog } from "@/components/AddToVocabDialog";
import { CorrectionsPanel } from "@/components/CorrectionsPanel";
import { MessageList, type ChatMessage } from "@/components/MessageList";
import { PrivacyNotice } from "@/components/PrivacyNotice";
import { useCorrections } from "@/hooks/useCorrections";
import { newId, sendChat, type ServerMessage } from "@/lib/chat-client";
import { correctionNotes } from "@/lib/corrections";
import { apiFetch, ApiError, formatLocal } from "@/lib/fetcher";

interface ConversationSummary {
  id: string;
  mode: "text" | "voice";
  title: string | null;
  updated_at: string;
}

interface VocabTarget {
  text: string;
  context: string;
  messageId: string | null;
  notes?: string;
  /** 直された表現から開いたとき、登録済みの印を付けるためのキー */
  correctionKey?: string;
}

function toChatMessage(m: ServerMessage): ChatMessage {
  return { id: m.id, localId: m.id ?? newId(), role: m.role, content: m.content };
}

export default function ChatPage() {
  // 会話 ID は最初に送信するときにブラウザで発行する
  const conversationRef = useRef<string | null>(null);
  const getConversationId = () => (conversationRef.current ??= newId());
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<ConversationSummary[] | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [vocabTarget, setVocabTarget] = useState<VocabTarget | null>(null);
  const corrections = useCorrections();
  const [savedCorrections, setSavedCorrections] = useState<ReadonlySet<string>>(new Set());

  const loadHistory = useCallback(async () => {
    try {
      const { conversations } = await apiFetch<{ conversations: ConversationSummary[] }>("/api/conversations");
      setHistory(conversations);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "履歴を読み込めませんでした。");
    }
  }, []);

  async function openConversation(id: string) {
    setError(null);
    try {
      const data = await apiFetch<{ messages: ServerMessage[] }>(`/api/conversations/${id}`);
      conversationRef.current = id;
      setMessages(data.messages.map(toChatMessage));
      corrections.reset();
      setShowHistory(false);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "会話を開けませんでした。");
    }
  }

  function newConversation() {
    conversationRef.current = null;
    setMessages([]);
    corrections.reset();
    setShowHistory(false);
    setError(null);
  }

  async function deliver(localId: string, clientMessageId: string, text: string) {
    setSending(true);
    setError(null);
    try {
      const res = await sendChat({ conversationId: getConversationId(), clientMessageId, text, mode: "text" });
      setMessages((prev) => [
        ...prev.map((m) =>
          m.localId === localId ? { ...m, id: res.userMessage.id, pending: false, failed: false } : m,
        ),
        { ...toChatMessage(res.reply), localId: res.reply.id ?? newId() },
      ]);
    } catch (e) {
      setMessages((prev) => prev.map((m) => (m.localId === localId ? { ...m, pending: false, failed: true } : m)));
      setError(e instanceof ApiError ? e.message : "送信できませんでした。");
    } finally {
      setSending(false);
    }
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const text = input.trim();
    if (!text || sending) return;
    const clientMessageId = newId();
    setMessages((prev) => [...prev, { id: null, localId: clientMessageId, role: "user", content: text, pending: true }]);
    setInput("");
    await deliver(clientMessageId, clientMessageId, text);
  }

  async function retry(m: ChatMessage) {
    if (sending) return;
    setMessages((prev) => prev.map((x) => (x.localId === m.localId ? { ...x, pending: true, failed: false } : x)));
    // 同じ ID で再送するので、サーバー側で二重保存されない
    await deliver(m.localId, m.localId, m.content);
  }

  return (
    <main className="flex flex-1 flex-col gap-3">
      <header className="flex items-center justify-between">
        <h1 className="text-xl font-bold">テキストチャット</h1>
        <div className="flex gap-2">
          <button
            className="btn-secondary px-3"
            onClick={() => {
              setShowHistory((v) => !v);
              if (!history) loadHistory();
            }}
          >
            履歴
          </button>
          <button className="btn-secondary px-3" onClick={newConversation}>
            新しい会話
          </button>
        </div>
      </header>

      <PrivacyNotice compact />

      {showHistory && (
        <div className="card flex max-h-72 flex-col gap-1 overflow-y-auto">
          {history === null ? (
            <p className="text-sm text-zinc-500">読み込み中…</p>
          ) : history.length === 0 ? (
            <p className="text-sm text-zinc-500">まだ会話はありません。</p>
          ) : (
            history.map((c) => (
              <button
                key={c.id}
                onClick={() => openConversation(c.id)}
                className="flex justify-between gap-2 rounded px-2 py-2 text-left text-sm hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <span className="truncate">
                  {c.mode === "voice" ? "🎤 " : "💬 "}
                  {c.title || "（無題）"}
                </span>
                <span className="shrink-0 text-xs text-zinc-500">{formatLocal(c.updated_at)}</span>
              </button>
            ))
          )}
        </div>
      )}

      <section className="flex-1">
        {messages.length === 0 ? (
          <div className="card text-sm leading-relaxed text-zinc-600 dark:text-zinc-300">
            <p className="font-semibold">英語で話しかけてみましょう。</p>
            <p className="mt-1">例: “Hi! I want to talk about my weekend.”</p>
            <p className="mt-1">日本語で「〇〇って英語でどう言う？」と聞くこともできます。</p>
            <p className="mt-1">気になる語句は、指でなぞって選んでから「📒 単語帳へ」を押すと登録できます。</p>
            <p className="mt-1">先生の返信の「✏️ 直された表現を見る」で、直された言い方を単語帳に入れられます。</p>
          </div>
        ) : (
          <MessageList
            messages={messages}
            onRetry={retry}
            onAddToVocab={(m, selected) =>
              setVocabTarget({ text: selected || (m.role === "user" ? m.content : ""), context: m.content, messageId: m.id })
            }
            extraActions={(m) => {
              const id = m.id;
              if (m.role !== "assistant" || !id) return null;
              const open = corrections.entries[id]?.open ?? false;
              return (
                <button className="underline" aria-expanded={open} onClick={() => corrections.toggle(id)}>
                  {open ? "✏️ 直された表現を閉じる" : "✏️ 直された表現を見る"}
                </button>
              );
            }}
            renderBelow={(m) => {
              const id = m.id;
              const entry = id ? corrections.entries[id] : undefined;
              if (!id || !entry?.open) return null;
              return (
                <CorrectionsPanel
                  entry={entry}
                  isSaved={(i) => savedCorrections.has(`${id}:${i}`)}
                  onRetry={() => corrections.retry(id)}
                  onAdd={(c, i, userMessageId) =>
                    setVocabTarget({
                      text: c.corrected,
                      context: m.content,
                      messageId: userMessageId,
                      notes: correctionNotes(c),
                      correctionKey: `${id}:${i}`,
                    })
                  }
                />
              );
            }}
          />
        )}
        {sending && <p className="mt-2 text-sm text-zinc-500">先生が考えています…</p>}
      </section>

      {error && <p className="text-sm text-red-600">{error}</p>}

      <form onSubmit={onSubmit} className="sticky bottom-20 flex gap-2 bg-zinc-50 py-2 dark:bg-zinc-950">
        <textarea
          className="input max-h-40 min-h-11 flex-1 resize-none"
          rows={1}
          value={input}
          maxLength={2000}
          placeholder="英語で入力…"
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              (e.currentTarget.form as HTMLFormElement | null)?.requestSubmit();
            }
          }}
        />
        <button className="btn-primary" disabled={sending || !input.trim()}>
          送信
        </button>
      </form>

      {vocabTarget && (
        <AddToVocabDialog
          initialExpression={vocabTarget.text}
          initialNotes={vocabTarget.notes}
          context={vocabTarget.context}
          sourceMessageId={vocabTarget.messageId}
          onClose={() => setVocabTarget(null)}
          onSaved={() => {
            const key = vocabTarget.correctionKey;
            if (key) setSavedCorrections((prev) => new Set(prev).add(key));
          }}
        />
      )}
    </main>
  );
}
