import Link from "next/link";
import { PrivacyNotice } from "@/components/PrivacyNotice";

export default function PrivacyPage() {
  return (
    <main className="flex flex-col gap-4">
      <h1 className="text-xl font-bold">データの取り扱い</h1>
      <PrivacyNotice />
      <section className="card flex flex-col gap-2 text-sm leading-relaxed">
        <h2 className="font-semibold">保存するデータ</h2>
        <p>メールアドレス、設定、会話の文字、単語帳、復習の記録、通知の登録情報を Supabase に保存します。ほかの利用者からは見えません。</p>
        <p>
          長文リーディングに貼り付けた本文は保存しません。「内容確認」を押すと全文を、語句の解説を頼むと選んだ語句とその文を Gemini
          に送ります（下の「AI について」）。
        </p>
        <h2 className="mt-2 font-semibold">音声について</h2>
        <p>
          このアプリは音声を録音・保存・アップロードしません。音声認識はブラウザに内蔵された機能を使い、確定した文字だけをサーバーに送ります。
          ただし、ブラウザによっては音声認識の処理をブラウザの提供元（Chrome は Google、Safari は Apple）のサーバーで行う場合があります。
        </p>
        <h2 className="mt-2 font-semibold">AI について</h2>
        <p>会話と表現の解説には Google Gemini API の無料枠を使っています。送った文章は Google の改善に使われる場合があります。</p>
      </section>
      <Link href="/" className="btn-secondary">
        戻る
      </Link>
    </main>
  );
}
