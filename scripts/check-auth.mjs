// 未ログイン時の動作確認: 画面はログインへ移動し、API は 401 を返すか
// 使い方: node scripts/check-auth.mjs http://localhost:3000
const base = (process.argv[2] || "http://localhost:3000").replace(/\/$/, "");

const pages = ["/", "/chat", "/voice", "/reading", "/vocabulary", "/review", "/settings"];
const apis = [
  ["GET", "/api/conversations"],
  ["POST", "/api/chat"],
  ["POST", "/api/explain"],
  ["POST", "/api/reading/quiz"],
  ["GET", "/api/vocabulary"],
  ["POST", "/api/vocabulary"],
  ["GET", "/api/review"],
  ["POST", "/api/review"],
  ["GET", "/api/settings"],
  ["POST", "/api/push/subscribe"],
  ["POST", "/api/cron/review-reminders"],
];
const publicPages = ["/login", "/signup", "/privacy", "/sw.js", "/manifest.webmanifest"];

let failed = 0;
function check(ok, label) {
  console.log(`${ok ? "✅" : "❌"} ${label}`);
  if (!ok) failed++;
}

for (const p of pages) {
  const res = await fetch(base + p, { redirect: "manual" });
  const loc = res.headers.get("location") || "";
  check(res.status >= 300 && res.status < 400 && new URL(loc, base).pathname === "/login", `画面 ${p} → ${res.status} ${loc}`);
}
for (const [method, p] of apis) {
  const res = await fetch(base + p, {
    method,
    redirect: "manual",
    headers: { "Content-Type": "application/json" },
    body: method === "GET" ? undefined : "{}",
  });
  check(res.status === 401, `API ${method} ${p} → ${res.status}`);
}
const wrong = await fetch(base + "/api/cron/review-reminders", {
  method: "POST",
  headers: { Authorization: "Bearer wrong-secret-value-xxxxxxxx" },
});
check(wrong.status === 401, `API 通知（間違った CRON_SECRET） → ${wrong.status}`);
for (const p of publicPages) {
  const res = await fetch(base + p, { redirect: "manual" });
  check(res.status === 200, `公開ページ ${p} → ${res.status}`);
}

process.exit(failed ? 1 : 0);
