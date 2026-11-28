"use client";

import Link from "next/link";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { PrivacyNotice } from "@/components/PrivacyNotice";

export default function SignupPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (password.length < 8) {
      setError("パスワードは8文字以上にしてください。");
      return;
    }
    setLoading(true);
    const supabase = createClient();
    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
    });
    setLoading(false);
    if (error) {
      setError(
        error.status === 429
          ? "登録の受付が混み合っています。しばらく待ってからお試しください。"
          : "登録できませんでした。メールアドレスとパスワードを確認してください。",
      );
      return;
    }
    if (data.session) {
      // メール確認が不要な設定の場合はそのままログイン
      window.location.href = "/";
      return;
    }
    setDone(true);
  }

  if (done) {
    return (
      <main className="flex flex-1 flex-col justify-center gap-4">
        <div className="card flex flex-col gap-3">
          <h1 className="text-lg font-semibold">確認メールを送りました</h1>
          <p className="text-sm">届いたメールのリンクを開くと登録が完了します。メールが見つからない場合は迷惑メールフォルダも確認してください。</p>
          <Link href="/login" className="btn-secondary">
            ログイン画面へ
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="flex flex-1 flex-col justify-center gap-6">
      <div className="text-center">
        <h1 className="text-2xl font-bold">えいごトーク</h1>
        <p className="mt-1 text-sm text-zinc-500">新規登録（無料）</p>
      </div>
      <form onSubmit={onSubmit} className="card flex flex-col gap-4">
        <label className="flex flex-col gap-1 text-sm">
          メールアドレス
          <input className="input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          パスワード（8文字以上）
          <input className="input" type="password" autoComplete="new-password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <PrivacyNotice />
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button className="btn-primary" disabled={loading}>
          {loading ? "登録中…" : "上記を理解して登録する"}
        </button>
        <p className="text-center text-sm">
          登録済みの方は{" "}
          <Link href="/login" className="text-blue-600 underline">
            ログイン
          </Link>
        </p>
      </form>
    </main>
  );
}
