"use client";

import Link from "next/link";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const supabase = createClient();
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setLoading(false);
    if (error) {
      setError(
        error.message.includes("Email not confirmed")
          ? "メールアドレスの確認が済んでいません。届いたメールのリンクを開いてください。"
          : "メールアドレスまたはパスワードが正しくありません。",
      );
      return;
    }
    window.location.href = "/";
  }

  return (
    <main className="flex flex-1 flex-col justify-center gap-6">
      <div className="text-center">
        <h1 className="text-2xl font-bold">えいごトーク</h1>
        <p className="mt-1 text-sm text-zinc-500">AI の先生と英語で話そう</p>
      </div>
      <form onSubmit={onSubmit} className="card flex flex-col gap-4">
        <h2 className="text-lg font-semibold">ログイン</h2>
        <label className="flex flex-col gap-1 text-sm">
          メールアドレス
          <input className="input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          パスワード
          <input className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button className="btn-primary" disabled={loading}>
          {loading ? "ログイン中…" : "ログイン"}
        </button>
        <p className="text-center text-sm">
          はじめての方は{" "}
          <Link href="/signup" className="text-blue-600 underline">
            新規登録
          </Link>
        </p>
      </form>
    </main>
  );
}
