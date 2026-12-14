# えいごトーク（英語学習 Web アプリ）

AI の先生と英語で会話し（テキスト・音声）、気になった表現を単語帳に登録して、間隔反復（SM-2）で復習するアプリです。スマホのブラウザで使えます。

**すべて無料枠で動かす構成です。** 有料プランやクレジットカード登録は使いません。

## ⚠ AI に送られる内容について（必ずお読みください）

- 会話と表現の解説には **Google Gemini API の無料枠** を使っています。
- 無料枠では、**入力した文章や AI の返答が Google のサービス改善に使われ、人が確認する場合があります。**
- **名前・住所・電話番号・パスワード・仕事の機密などは入力しないでください。** アプリの画面にも同じ案内を表示しています。
- 長文リーディングの「内容確認」では、貼り付けた英文の全文を Gemini に送ります（語句の解説では、選んだ語句とその文だけ）。貼り付けた本文はこのアプリのサーバー（データベース）には保存しません。

## 音声について

- 音声会話には、ブラウザ内蔵の **音声認識（Web Speech API）** と **読み上げ（speechSynthesis）** を使います。
- このアプリは音声を **録音・保存・アップロードしません**。確定した文字だけをサーバーに送り、保存します。
- ただし、音声認識の処理はブラウザ次第です。**Chrome は Google、Safari は Apple のサーバーで音声を処理する場合があります**（ブラウザの機能であり、このアプリの外の話です）。

## 構成

| 役割 | 使うもの |
|---|---|
| アプリ本体 | Next.js 16（App Router）+ TypeScript + Tailwind CSS 4 |
| ログイン・データ保存 | Supabase（Auth / PostgreSQL / RLS）Free プラン |
| 公開 | Vercel Hobby（無料） |
| コード管理・定期実行 | GitHub / GitHub Actions |
| AI | Google Gemini API 無料枠（`generateContent`、モデルは `GEMINI_MODEL`） |
| 音声 | ブラウザ内蔵の Web Speech API / speechSynthesis |
| 復習通知 | Web Push + Service Worker、GitHub Actions が 10 分ごとに通知 API を呼ぶ |

## 機能

1. 新規登録・ログイン（メール + パスワード）
2. テキストチャット（AI の英語の先生。過去の会話の履歴も見られる）
3. 音声会話（途中の文字は薄く表示、確定した文字だけを保存。読み上げの中断・会話の終了・エラー表示・非対応ブラウザの案内あり）
4. 単語帳（会話中の語句を選んで AI の解説を確認・編集してから登録、重複防止、編集・削除）
5. 復習（SM-2、4段階評価。記録と次回日時の更新は 1 トランザクション、二重送信を拒否）
6. 復習通知（ユーザーごとの時刻・タイムゾーン、1日1回まで、失効した購読は無効化、通知を押すと復習画面へ）
7. 設定（英語レベル（自己申告）・解説言語・通知の有効/無効・通知時刻・タイムゾーン）
8. 長文リーディング（/reading）：英文（5,000 字まで）を貼り付けて、文ごと・大きめの文字で読む。選んだ語句をその文を文脈にして単語帳へ。「内容確認」で AI が日本語の要約（3文）と内容理解の4択問題（3問、答えと解説つき）を作る。本文はサーバーに保存しない

AI の先生の振る舞い（システム指示）は [src/lib/ai/prompts/teacher.ts](src/lib/ai/prompts/teacher.ts) で調整できます。

## フォルダ構成（主なもの）

```
src/
  proxy.ts                     ログイン確認（未ログインはログイン画面へ / API は 401）
  app/
    api/chat/                  テキスト・音声会話（Gemini）
    api/explain/               表現の解説（Gemini、JSON）
    api/reading/quiz/          長文の内容確認（要約と4択問題。Gemini、JSON。本文は保存しない）
    api/conversations/         会話履歴
    api/vocabulary/            単語帳
    api/review/                復習
    api/settings/              設定
    api/push/subscribe/        通知の登録・解除
    api/cron/review-reminders/ 通知の送信（CRON_SECRET で保護）
    chat/ voice/ reading/ vocabulary/ review/ settings/ login/ signup/ privacy/
  hooks/useBrowserVoice.ts     ブラウザ音声（認識・読み上げ）
  lib/ai/gemini.ts             Gemini 呼び出し
  lib/ai/prompts/teacher.ts    AI の先生のシステム指示
  lib/ai/prompts/reading.ts    長文の内容確認（要約と問題）の指示
  lib/reading.ts               長文の文の分割・入力の検証・問題の読み取り
  lib/sm2.ts                   SM-2
  lib/notify/schedule.ts       通知時刻の判定
public/sw.js                   Service Worker
supabase/migrations/           データベース定義（RLS・関数を含む）
.github/workflows/             通知の定期実行
test/                          ユニットテスト・DB テスト（PGlite）
```

## 環境変数

`.env.example` をコピーして `.env.local` を作ります（`.env.local` は GitHub に上げません）。

| 名前 | 公開してよいか | 説明 |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | ○ | Supabase のプロジェクト URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | ○ | Supabase の publishable key（RLS で保護） |
| `SUPABASE_SERVICE_ROLE_KEY` | **×** | Supabase の secret key（service_role）。通知処理だけで使用 |
| `GEMINI_API_KEY` | **×** | Google AI Studio の API キー |
| `GEMINI_MODEL` | ○ | 無料枠のモデル名（既定 `gemini-3.5-flash-lite`） |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | ○ | Web Push の公開鍵 |
| `VAPID_PRIVATE_KEY` | **×** | Web Push の秘密鍵 |
| `VAPID_SUBJECT` | ○ | 任意（`mailto:` か `https://`）。空なら公開 URL |
| `CRON_SECRET` | **×** | 通知 API を呼ぶための合言葉 |

× の値には `NEXT_PUBLIC_` を付けないでください（ブラウザに公開されてしまいます）。VAPID 鍵と `CRON_SECRET` は `npm run gen:secrets` で作れます。

## 公開までの流れ（概要）

1. **Supabase**: プロジェクトを作成 → `supabase/migrations/` の SQL を適用 → URL とキーを取得 → Authentication の Site URL / Redirect URLs に公開 URL（と `https://公開URL/auth/callback`）を設定
2. **Google AI Studio**: 無料の API キーを取得（支払い設定はしない）
3. `npm run gen:secrets` で VAPID 鍵と `CRON_SECRET` を作成
4. **GitHub**: リポジトリを作って push（`.env.local` は含まれません）
5. **Vercel**: GitHub のリポジトリを読み込んで公開し、環境変数を登録
6. **GitHub Actions**: Secrets に `APP_URL` と `CRON_SECRET` を登録
7. スマホで公開 URL を開いて確認。**iPhone は「ホーム画面に追加」して、そのアイコンから開かないと通知が届きません。**

## 開発・テスト

```powershell
npm install
npm run dev          # http://localhost:3000
npm test             # ユニットテスト + DB テスト（PGlite）
npm run typecheck
npm run lint
npm run build
npm run check:secrets   # ビルド後のブラウザ向けファイルに秘密情報が無いか
npm run check:auth -- http://localhost:3000   # 未ログイン時のリダイレクトと 401
```

## 費用（0円で使うための注意）

| サービス | 無料の範囲（確認日: 2026-11-28） | 超えたらどうなるか |
|---|---|---|
| Gemini API 無料枠 | 無料枠の対象モデルなら料金はかからない。1分・1日あたりの回数に上限あり（上限値は AI Studio で確認） | 429 エラーになり、アプリは「上限に達しました」と表示。支払い設定をしなければ課金されない |
| Vercel Hobby | 無料。関数呼び出し 100 万回/月、Active CPU 4 時間/月など。個人・非商用向け | 機能が止まり、30日待つ必要がある（課金はされない） |
| Supabase Free | DB 500MB、MAU 5万、無料プロジェクト2つまで | 公式ページで「止まるか」の記載は未確認。無料プランには超過料金の記載なし |
| GitHub Actions | **公開リポジトリなら無料・無制限**。非公開リポジトリは月 $12 分（Linux で約 2,000 分）まで | 支払い方法を登録していなければ、使い切った時点で止まる（課金されない） |

- 10分ごとの定期実行は月に約 4,300 回です。**非公開リポジトリだと無料分を超えて途中で止まる可能性が高い**ため、公開リポジトリにするか、間隔を長くしてください（コードに秘密の値は含まれていません）。
- 公開リポジトリでは、60日間リポジトリに変更が無いと定期実行が自動で止まります。止まったら GitHub の Actions 画面で再度有効にしてください。
- Supabase の無料プロジェクトは、使われない期間が続くと一時停止されることがあります（日数は公式ページで未確認）。定期実行が DB を読むので、通常は停止しにくくなります。
- Supabase の標準のメール送信は回数制限が厳しいため、確認メールが届かないことがあります。その場合は Supabase の Authentication 設定で「Confirm email」を無効にする方法があります（その場合はメールアドレスの所有確認が行われません）。
