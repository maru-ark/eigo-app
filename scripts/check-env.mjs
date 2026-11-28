// .env.local の値を確認する（値そのものは表示しない）
// 使い方: node scripts/check-env.mjs [--gemini]
import { readFileSync } from "node:fs";

const env = {};
for (const line of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
  const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
  if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, "").trim();
}

let ng = 0;
const ok = (cond, label) => {
  console.log(`${cond ? "✅" : "❌"} ${label}`);
  if (!cond) ng++;
  return cond;
};

const url = env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const pub = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
const secret = env.SUPABASE_SERVICE_ROLE_KEY ?? "";

ok(/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(url), "Supabase の URL の形式");
ok(pub.startsWith("sb_publishable_") || pub.startsWith("eyJ"), "Publishable key の形式");
ok((secret.startsWith("sb_secret_") || secret.startsWith("eyJ")) && secret !== pub, "Secret key の形式");
ok(!!env.NEXT_PUBLIC_VAPID_PUBLIC_KEY && !!env.VAPID_PRIVATE_KEY, "通知用の鍵（VAPID）");
ok((env.CRON_SECRET ?? "").length >= 32, "CRON_SECRET");

if (ng === 0) {
  const base = url.replace(/\/$/, "");
  try {
    const r = await fetch(`${base}/auth/v1/settings`, { headers: { apikey: pub } });
    ok(r.ok, `Supabase に Publishable key で接続（HTTP ${r.status}）`);
  } catch {
    ok(false, "Supabase に接続できない（URL を確認）");
  }
  try {
    const r = await fetch(`${base}/rest/v1/user_settings?select=user_id&limit=1`, {
      headers: { apikey: secret, Authorization: `Bearer ${secret}` },
    });
    ok(r.ok, `Secret key でデータベースの表を確認（HTTP ${r.status}）`);
  } catch {
    ok(false, "Secret key での接続に失敗");
  }
  try {
    const r = await fetch(`${base}/rest/v1/vocabulary_items?select=id&limit=1`, { headers: { apikey: pub } });
    const body = await r.json().catch(() => null);
    const hidden = (r.ok && Array.isArray(body) && body.length === 0) || r.status === 401 || r.status === 403;
    ok(hidden, `未ログインでは単語帳のデータが見えない（HTTP ${r.status}）`);
  } catch {
    ok(false, "RLS の確認に失敗");
  }
}

if (process.argv.includes("--gemini")) {
  const key = env.GEMINI_API_KEY ?? "";
  const model = env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  if (ok(key.length > 20, "Gemini API キーの形式")) {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: "Say hello in one short sentence." }] }] }),
      });
      const body = await r.json().catch(() => ({}));
      const text = body?.candidates?.[0]?.content?.parts?.filter((p) => !p.thought).map((p) => p.text).join("") ?? "";
      ok(r.ok && text.length > 0, `Gemini（${model}）から返答あり（HTTP ${r.status}）${text ? `: "${text.trim().slice(0, 60)}"` : ""}`);
      if (!r.ok) console.log(`   理由: ${body?.error?.status ?? ""} ${String(body?.error?.message ?? "").slice(0, 160)}`);
    } catch {
      ok(false, "Gemini に接続できない");
    }
  }
}

process.exit(ng ? 1 : 0);
