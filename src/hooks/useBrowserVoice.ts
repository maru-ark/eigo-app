"use client";

// ブラウザ内蔵の音声認識（Web Speech API）と読み上げ（speechSynthesis）
// このアプリは音声を録音・アップロードしない。確定した文字だけを呼び出し元に渡す。
// ※ 音声認識の処理場所はブラウザ次第（Chrome は Google、Safari は Apple のサーバーで処理する場合がある）

import { useCallback, useEffect, useRef, useState } from "react";

type RecognitionAlternative = { transcript: string };
type RecognitionResult = { isFinal: boolean; length: number; [index: number]: RecognitionAlternative };
type RecognitionEvent = { resultIndex: number; results: { length: number; [index: number]: RecognitionResult } };
type RecognitionErrorEvent = { error: string };

interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: RecognitionEvent) => void) | null;
  onerror: ((e: RecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type RecognitionCtor = new () => Recognition;

function getRecognitionCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export type VoiceStatus = "idle" | "listening" | "thinking" | "speaking";

export interface UseBrowserVoiceOptions {
  /** 確定した発話を受け取り、AI の返答文を返す。null を返すと読み上げない */
  onFinalTranscript: (text: string) => Promise<string | null>;
  lang?: string;
}

function errorMessage(code: string): string {
  switch (code) {
    case "not-allowed":
    case "service-not-allowed":
      return "マイクの使用が許可されていません。ブラウザの設定でこのサイトのマイクを「許可」にしてください。";
    case "audio-capture":
      return "マイクが見つかりません。マイクが接続・有効になっているか確認してください。";
    case "network":
      return "音声認識の通信に失敗しました。インターネット接続を確認してください。";
    case "language-not-supported":
      return "このブラウザは英語の音声認識に対応していません。";
    default:
      return "音声認識でエラーが発生しました。もう一度お試しください。";
  }
}

export function useBrowserVoice({ onFinalTranscript, lang = "en-US" }: UseBrowserVoiceOptions) {
  const [supported, setSupported] = useState<{ recognition: boolean; synthesis: boolean } | null>(null);
  const [status, setStatus] = useState<VoiceStatus>("idle");
  const [interim, setInterim] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState(false);

  const recognitionRef = useRef<Recognition | null>(null);
  const activeRef = useRef(false);
  const finalRef = useRef("");
  const handlerRef = useRef(onFinalTranscript);
  const voiceRef = useRef<SpeechSynthesisVoice | null>(null);
  // listen と speak はお互いを呼び合うので、最新の関数を ref 経由で呼ぶ
  const listenRef = useRef<() => void>(() => {});
  const speakRef = useRef<(text: string) => void>(() => {});

  useEffect(() => {
    handlerRef.current = onFinalTranscript;
  }, [onFinalTranscript]);

  useEffect(() => {
    const synthesis = typeof window !== "undefined" && "speechSynthesis" in window;
    // 対応状況はブラウザでしか分からないため、マウント後に判定する
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSupported({ recognition: !!getRecognitionCtor(), synthesis });
    if (!synthesis) return;
    const pickVoice = () => {
      const voices = window.speechSynthesis.getVoices();
      voiceRef.current =
        voices.find((v) => v.lang === lang && v.localService) ??
        voices.find((v) => v.lang === lang) ??
        voices.find((v) => v.lang.startsWith("en")) ??
        null;
    };
    pickVoice();
    window.speechSynthesis.addEventListener?.("voiceschanged", pickVoice);
    return () => window.speechSynthesis.removeEventListener?.("voiceschanged", pickVoice);
  }, [lang]);

  const listen = useCallback(() => {
    const Ctor = getRecognitionCtor();
    if (!Ctor || !activeRef.current || recognitionRef.current) return;
    const rec = new Ctor();
    rec.lang = lang;
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    finalRef.current = "";
    setInterim("");

    rec.onresult = (e) => {
      let interimText = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finalRef.current += r[0].transcript;
        else interimText += r[0].transcript;
      }
      setInterim(interimText);
    };

    rec.onerror = (e) => {
      if (e.error === "no-speech" || e.error === "aborted") return;
      setError(errorMessage(e.error));
      activeRef.current = false;
      setActive(false);
    };

    rec.onend = () => {
      recognitionRef.current = null;
      setInterim("");
      const text = finalRef.current.trim();
      finalRef.current = "";
      if (!activeRef.current) {
        setStatus("idle");
        return;
      }
      if (!text) {
        // 何も聞き取れなかった: もう一度聞く
        listenRef.current();
        return;
      }
      setStatus("thinking");
      handlerRef
        .current(text)
        .then((reply) => {
          if (!activeRef.current) return;
          if (reply) speakRef.current(reply);
          else listenRef.current();
        })
        .catch(() => {
          if (activeRef.current) listenRef.current();
        });
    };

    recognitionRef.current = rec;
    setStatus("listening");
    try {
      rec.start();
    } catch {
      setError("音声認識を開始できませんでした。もう一度お試しください。");
      setStatus("idle");
    }
  }, [lang]);

  const speak = useCallback(
    (text: string) => {
      if (!("speechSynthesis" in window)) {
        listen();
        return;
      }
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = lang;
      if (voiceRef.current) u.voice = voiceRef.current;
      u.rate = 0.95;
      u.onend = () => {
        if (activeRef.current) listen();
        else setStatus("idle");
      };
      u.onerror = () => {
        if (activeRef.current) listen();
        else setStatus("idle");
      };
      setStatus("speaking");
      window.speechSynthesis.speak(u);
    },
    [lang, listen],
  );

  useEffect(() => {
    listenRef.current = listen;
    speakRef.current = speak;
  }, [listen, speak]);

  /** 「音声で会話する」ボタンから呼ぶ（ユーザー操作の中で呼ぶ必要がある） */
  const start = useCallback(() => {
    setError(null);
    if (!getRecognitionCtor()) {
      setError("このブラウザは音声認識に対応していません。Android は Chrome、iPhone は Safari をお使いください。");
      return;
    }
    // iPhone では、最初の読み上げをユーザー操作の中で行う必要がある
    if ("speechSynthesis" in window) {
      const unlock = new SpeechSynthesisUtterance("");
      unlock.volume = 0;
      window.speechSynthesis.speak(unlock);
    }
    activeRef.current = true;
    setActive(true);
    listen();
  }, [listen]);

  /** AI の読み上げを止めて、すぐに話せる状態にする */
  const interrupt = useCallback(() => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    if (activeRef.current && !recognitionRef.current) listen();
  }, [listen]);

  /** 会話を終了 */
  const stop = useCallback(() => {
    activeRef.current = false;
    setActive(false);
    recognitionRef.current?.abort();
    recognitionRef.current = null;
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setInterim("");
    setStatus("idle");
  }, []);

  useEffect(() => () => stop(), [stop]);

  return { supported, status, interim, error, active, start, stop, interrupt, speak, setError };
}
