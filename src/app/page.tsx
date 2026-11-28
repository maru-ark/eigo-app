"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/fetcher";

export default function HomePage() {
  const [dueCount, setDueCount] = useState<number | null>(null);

  useEffect(() => {
    apiFetch<{ items: unknown[] }>("/api/review")
      .then((d) => setDueCount(d.items.length))
      .catch(() => setDueCount(null));
  }, []);

  const tiles = [
    { href: "/chat", icon: "💬", title: "テキストチャット", desc: "AI の先生と英語でやりとり" },
    { href: "/voice", icon: "🎤", title: "音声で会話", desc: "話して、聞いて、英語に慣れる" },
    { href: "/vocabulary", icon: "📒", title: "単語帳", desc: "会話で出会った表現を保存" },
    {
      href: "/review",
      icon: "🔁",
      title: "復習",
      desc: dueCount === null ? "間隔反復で覚える" : dueCount > 0 ? `今日の復習 ${dueCount} 件` : "今日の復習は完了",
    },
  ];

  return (
    <main className="flex flex-col gap-4">
      <header>
        <h1 className="text-2xl font-bold">えいごトーク</h1>
        <p className="text-sm text-zinc-500">今日は何をしますか？</p>
      </header>
      <div className="grid grid-cols-2 gap-3">
        {tiles.map((t) => (
          <Link key={t.href} href={t.href} className="card flex flex-col gap-1 hover:border-blue-400">
            <span className="text-3xl" aria-hidden>
              {t.icon}
            </span>
            <span className="font-semibold">{t.title}</span>
            <span className="text-xs text-zinc-500">{t.desc}</span>
          </Link>
        ))}
      </div>
      <Link href="/settings" className="text-center text-sm text-zinc-500 underline">
        ⚙ 設定（英語レベル・通知）
      </Link>
    </main>
  );
}
