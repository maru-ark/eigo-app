// ビルド後のブラウザ向けファイル（.next/static）に秘密の値や名前が含まれていないか確認する
// 使い方: npm run check:secrets
//   - 環境変数に入っているサーバー専用の値（あれば）をそのまま検索
//   - サーバー専用の変数名も検索
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";

const SERVER_ONLY = ["GEMINI_API_KEY", "SUPABASE_SERVICE_ROLE_KEY", "VAPID_PRIVATE_KEY", "CRON_SECRET"];
const dir = ".next/static";

if (!existsSync(dir)) {
  console.error("先に npm run build を実行してください。");
  process.exit(2);
}

function* walk(d) {
  for (const name of readdirSync(d)) {
    const p = join(d, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else yield p;
  }
}

const needles = [];
for (const name of SERVER_ONLY) {
  needles.push({ label: `変数名 ${name}`, value: name });
  const v = process.env[name];
  if (v && v.length >= 8) needles.push({ label: `${name} の値`, value: v });
}

let files = 0;
const hits = [];
for (const file of walk(dir)) {
  if (!/\.(js|css|json|html|txt|map)$/.test(file)) continue;
  files++;
  const text = readFileSync(file, "utf8");
  for (const n of needles) {
    if (text.includes(n.value)) hits.push(`${n.label} → ${file}`);
  }
}

if (hits.length) {
  console.error("❌ ブラウザ向けファイルに秘密情報が含まれています:");
  for (const h of hits) console.error("  " + h);
  process.exit(1);
}
const valueChecks = needles.filter((n) => n.label.endsWith("の値")).length;
console.log(`✅ ${files} 個のブラウザ向けファイルを検査しました。秘密の値・変数名は含まれていません（値の検査 ${valueChecks} 件）。`);
