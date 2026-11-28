"use client";

import { useCallback, useRef, useState } from "react";
import { AddToVocabDialog } from "@/components/AddToVocabDialog";
import { MessageList, type ChatMessage } from "@/components/MessageList";
import { PrivacyNotice } from "@/components/PrivacyNotice";
import { useBrowserVoice } from "@/hooks/useBrowserVoice";
import { newId, sendChat } from "@/lib/chat-client";
import { ApiError } from "@/lib/fetcher";

const STATUS_LABEL = {
  idle: "停止中",
  listening: "🎙 聞いています… 英語で話してください",
  thinking: "💭 先生が考えています…",
  speaking: "🔊 先生が話しています",
} as const;

export default function VoicePage() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [apiError, setApiError] = useState<string | null>(null);
  const [vocabTarget, setVocabTarget] = useState<{ text: string; context: string; messageId: string | null } | null>(null);
  // 会話 ID は最初に送信するときにブラウザで発行する
  const conversationRef = useRef<string | null>(null);

  // 確定した文字だけをサーバーに送り、返答を読み上げる
  const onFinalTranscript = useCallback(async (text: string): Promise<string | null> => {
    const clientMessageId = newId();
    setApiError(null);
    setMessages((prev) => [...prev, { id: null, localId: clientMessageId, role: "user", content: text, pending: true }]);
    try {
      const res = await sendChat({
        conversationId: (conversationRef.current ??= newId()),
        clientMessageId,
        text,
        mode: "voice",
      });
      setMessages((prev) => [
        ...prev.map((m) => (m.localId === clientMessageId ? { ...m, id: res.userMessage.id, pending: false } : m)),
        { id: res.reply.id, localId: res.reply.id ?? newId(), role: "assistant", content: res.reply.content },
      ]);
      return res.reply.content;
    } catch (e) {
      setMessages((prev) => prev.map((m) => (m.localId === clientMessageId ? { ...m, pending: false, failed: true } : m)));
      setApiError(e instanceof ApiError ? e.message : "送信できませんでした。");
      return null;
    }
  }, []);

  const voice = useBrowserVoice({ onFinalTranscript });

  function newConversation() {
    voice.stop();
    conversationRef.current = null;
    setMessages([]);
    setApiError(null);
  }

  const unsupported = voice.supported && !voice.supported.recognition;

  return (
    <main className="flex flex-1 flex-col gap-3">
      <header className="flex items-center justify-between">
        <h1 className="text-xl font-bold">音声で会話</h1>
        <button className="btn-secondary px-3" onClick={newConversation}>
          新しい会話
        </button>
      </header>

      <PrivacyNotice compact />

      {unsupported ? (
        <div className="card text-sm leading-relaxed">
          <p className="font-semibold">このブラウザは音声認識に対応していません。</p>
          <p className="mt-1">Android は「Chrome」、iPhone は「Safari」で開いてください。テキストチャットはどのブラウザでも使えます。</p>
        </div>
      ) : (
        <div className="card flex flex-col items-center gap-3 text-center">
          <p className="text-sm font-medium" aria-live="polite">
            {voice.active ? STATUS_LABEL[voice.status] : "ボタンを押すとマイクの許可を求められます。「許可」を押してください。"}
          </p>
          {voice.interim && <p className="text-base italic text-zinc-400">{voice.interim}</p>}
          <div className="flex flex-wrap justify-center gap-2">
            {!voice.active ? (
              <button className="btn-primary px-6 py-3 text-base" onClick={voice.start}>
                🎤 音声で会話する
              </button>
            ) : (
              <>
                {voice.status === "speaking" && (
                  <button className="btn-secondary" onClick={voice.interrupt}>
                    ⏭ 先生の話を止めて話す
                  </button>
                )}
                <button className="btn-danger" onClick={voice.stop}>
                  ■ 会話を終了
                </button>
              </>
            )}
          </div>
          <p className="text-xs text-zinc-500">
            音声は録音・保存しません。確定した文字だけを送ります（音声認識はブラウザの機能を使います）。
          </p>
        </div>
      )}

      {(voice.error || apiError) && <p className="text-sm text-red-600">{voice.error ?? apiError}</p>}

      <section className="flex-1">
        <MessageList
          messages={messages}
          onSpeak={(t) => voice.speak(t)}
          onAddToVocab={(m, selected) =>
            setVocabTarget({ text: selected || (m.role === "user" ? m.content : ""), context: m.content, messageId: m.id })
          }
        />
      </section>

      {vocabTarget && (
        <AddToVocabDialog
          initialExpression={vocabTarget.text}
          context={vocabTarget.context}
          sourceMessageId={vocabTarget.messageId}
          onClose={() => setVocabTarget(null)}
        />
      )}
    </main>
  );
}
