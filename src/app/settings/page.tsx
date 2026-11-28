"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { apiFetch, ApiError } from "@/lib/fetcher";

interface Settings {
  english_level: string;
  explanation_language: "ja" | "en";
  notifications_enabled: boolean;
  notify_time: string;
  timezone: string;
}

const LEVELS = [
  { value: "beginner", label: "入門（ほとんど話せない）" },
  { value: "elementary", label: "初級（簡単な会話ならできる）" },
  { value: "intermediate", label: "中級（日常会話はだいたいできる）" },
  { value: "upper_intermediate", label: "中上級（いろいろな話題で話せる）" },
  { value: "advanced", label: "上級（ほぼ自由に話せる）" },
];

function urlBase64ToUint8Array(base64: string) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const b64 = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(b64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function timeZones(current: string): string[] {
  let list: string[] = [];
  try {
    list = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.("timeZone") ?? [];
  } catch {
    list = [];
  }
  if (!list.includes(current)) list = [current, ...list];
  if (!list.includes("Asia/Tokyo")) list.unshift("Asia/Tokyo");
  return list;
}

export default function SettingsPage() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [pushState, setPushState] = useState<"unknown" | "unsupported" | "ios-needs-home" | "denied" | "off" | "on">("unknown");

  useEffect(() => {
    apiFetch<{ settings: Settings; email: string | null }>("/api/settings")
      .then(({ settings, email }) => {
        setSettings(settings);
        setEmail(email);
      })
      .catch((e) => setError(e instanceof ApiError ? e.message : "読み込めませんでした。"));

    (async () => {
      const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
      const standalone =
        window.matchMedia("(display-mode: standalone)").matches ||
        (navigator as unknown as { standalone?: boolean }).standalone === true;
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        setPushState(isIOS && !standalone ? "ios-needs-home" : "unsupported");
        return;
      }
      if (Notification.permission === "denied") {
        setPushState("denied");
        return;
      }
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      setPushState(sub ? "on" : "off");
    })().catch(() => setPushState("unsupported"));
  }, []);

  async function save(next: Settings) {
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const { settings } = await apiFetch<{ settings: Settings }>("/api/settings", {
        method: "PUT",
        body: JSON.stringify(next),
      });
      setSettings(settings);
      setMessage("保存しました。");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "保存できませんでした。");
    } finally {
      setSaving(false);
    }
  }

  async function enablePush() {
    setError(null);
    const vapid = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    if (!vapid) {
      setError("通知の設定がまだ完了していません（管理者向け: VAPID 鍵を設定してください）。");
      return;
    }
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setPushState(permission === "denied" ? "denied" : "off");
        return;
      }
      const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      await navigator.serviceWorker.ready;
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(vapid) }));
      const json = sub.toJSON();
      await apiFetch("/api/push/subscribe", {
        method: "POST",
        body: JSON.stringify({ endpoint: json.endpoint, keys: json.keys }),
      });
      setPushState("on");
      if (settings && !settings.notifications_enabled) await save({ ...settings, notifications_enabled: true });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "通知を有効にできませんでした。");
    }
  }

  async function disablePush() {
    setError(null);
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await apiFetch("/api/push/subscribe", { method: "DELETE", body: JSON.stringify({ endpoint: sub.endpoint }) });
        await sub.unsubscribe();
      }
      setPushState("off");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "通知を解除できませんでした。");
    }
  }

  async function logout() {
    await createClient().auth.signOut();
    window.location.href = "/login";
  }

  if (!settings) {
    return (
      <main className="flex flex-col gap-3">
        <h1 className="text-xl font-bold">設定</h1>
        {error ? <p className="text-sm text-red-600">{error}</p> : <p className="text-sm text-zinc-500">読み込み中…</p>}
      </main>
    );
  }

  const update = (patch: Partial<Settings>) => setSettings({ ...settings, ...patch });

  return (
    <main className="flex flex-col gap-4">
      <h1 className="text-xl font-bold">設定</h1>

      <section className="card flex flex-col gap-3">
        <label className="flex flex-col gap-1 text-sm">
          英語レベル（自己申告）
          <select className="input" value={settings.english_level} onChange={(e) => update({ english_level: e.target.value })}>
            {LEVELS.map((l) => (
              <option key={l.value} value={l.value}>
                {l.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          解説の言語
          <select
            className="input"
            value={settings.explanation_language}
            onChange={(e) => update({ explanation_language: e.target.value as "ja" | "en" })}
          >
            <option value="ja">日本語</option>
            <option value="en">英語</option>
          </select>
        </label>
      </section>

      <section className="card flex flex-col gap-3">
        <h2 className="font-semibold">復習の通知</h2>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="h-5 w-5"
            checked={settings.notifications_enabled}
            onChange={(e) => update({ notifications_enabled: e.target.checked })}
          />
          毎日決まった時刻に復習をお知らせする
        </label>
        <label className="flex flex-col gap-1 text-sm">
          通知時刻
          <input className="input" type="time" value={settings.notify_time} onChange={(e) => update({ notify_time: e.target.value })} />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          タイムゾーン
          <select className="input" value={settings.timezone} onChange={(e) => update({ timezone: e.target.value })}>
            {timeZones(settings.timezone).map((tz) => (
              <option key={tz} value={tz}>
                {tz}
              </option>
            ))}
          </select>
        </label>
        <p className="text-xs text-zinc-500">
          復習する表現があるときだけ、1日1回お知らせします。通知の確認は10分ごとのため、数分〜数十分遅れることがあります。
        </p>

        <div className="rounded-lg bg-zinc-100 p-3 text-sm dark:bg-zinc-800">
          <p className="font-medium">この端末への通知</p>
          {pushState === "on" && (
            <div className="mt-2 flex items-center justify-between gap-2">
              <span>✅ 受け取る設定になっています</span>
              <button className="btn-secondary px-3" onClick={disablePush}>
                解除
              </button>
            </div>
          )}
          {pushState === "off" && (
            <button className="btn-primary mt-2 w-full" onClick={enablePush}>
              この端末で通知を受け取る
            </button>
          )}
          {pushState === "denied" && (
            <p className="mt-1 text-red-600">通知がブロックされています。ブラウザ（または端末）の設定で、このサイトの通知を許可してください。</p>
          )}
          {pushState === "ios-needs-home" && (
            <p className="mt-1">
              iPhone / iPad で通知を受け取るには、Safari の共有ボタン（□に↑）から「ホーム画面に追加」を選び、ホーム画面のアイコンからアプリを開いてください。
            </p>
          )}
          {pushState === "unsupported" && <p className="mt-1">このブラウザは通知に対応していません。</p>}
          {pushState === "unknown" && <p className="mt-1 text-zinc-500">確認中…</p>}
        </div>
      </section>

      {error && <p className="text-sm text-red-600">{error}</p>}
      {message && <p className="text-sm text-green-600">{message}</p>}
      <button className="btn-primary" onClick={() => save(settings)} disabled={saving}>
        {saving ? "保存中…" : "設定を保存"}
      </button>

      <section className="card flex flex-col gap-2 text-sm">
        <p className="text-zinc-500">ログイン中: {email}</p>
        <Link href="/privacy" className="underline">
          データの取り扱い
        </Link>
        <button className="btn-secondary" onClick={logout}>
          ログアウト
        </button>
      </section>
    </main>
  );
}
