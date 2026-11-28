import Link from "next/link";

export function PrivacyNotice({ compact = false }: { compact?: boolean }) {
  return (
    <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
      {compact ? (
        <>
          ⚠ 入力した文章は Google の AI（Gemini 無料枠）に送られ、Google のサービス改善に使われる場合があります。
          名前・住所・パスワードなどの個人情報や機密は入力しないでください。
          <Link href="/privacy" className="ml-1 underline">
            詳しく
          </Link>
        </>
      ) : (
        <>
          <p className="font-semibold">⚠ AI に送られる内容について</p>
          <p className="mt-1">
            このアプリは Google Gemini API の無料枠を使っています。無料枠では、入力した文章や AI の返答が
            Google のサービス改善に使われ、人が確認する場合があります。
          </p>
          <p className="mt-1">名前・住所・電話番号・パスワード・仕事の機密などは入力しないでください。</p>
        </>
      )}
    </div>
  );
}
