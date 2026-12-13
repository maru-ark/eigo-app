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
        <h2 className="mt-2 font-semibold">音声について</h2>
        <p>
          このアプリは音声を録音・保存・アップロードしません。音声認識はブラウザに内蔵された機能を使い、確定した文字だけをサーバーに送ります。
          ただし、ブラウザによっては音声認識の処理をブラウザの提供元（Chrome は Google、Safari は Apple）のサーバーで行う場合があります。
        </p>
        <h2 className="mt-2 font-semibold">AI について</h2>
        <p>会話と表現の解説には Google Gemini API の無料枠を使っています。送った文章は Google の改善に使われる場合があります。</p>
        <p>
          「単語を増やす」で単語を提案してもらうときは、選んだ分野と英語レベルに加えて、単語帳と重ならないよう単語帳の表現（新しい順に最大
          200 件。意味やメモは送りません）も Gemini に送ります。
        </p>
      </section>
      <Link href="/" className="btn-secondary">
        戻る
      </Link>
    </main>
  );
}
