import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { AppNav } from "@/components/AppNav";
import { ServiceWorkerRegister } from "@/components/ServiceWorkerRegister";
import "./globals.css";

export const metadata: Metadata = {
  title: "えいごトーク",
  description: "AI の先生と英語で会話して、単語帳と復習で表現を身につける学習アプリ",
  appleWebApp: { capable: true, title: "えいごトーク", statusBarStyle: "default" },
  icons: { icon: "/icon.svg" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#2563eb",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ja" className="h-full antialiased">
      <body className="min-h-full bg-zinc-50 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
        <div className="mx-auto flex min-h-dvh max-w-2xl flex-col px-4 pb-24 pt-4">{children}</div>
        <Suspense fallback={null}>
          <AppNav />
        </Suspense>
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
