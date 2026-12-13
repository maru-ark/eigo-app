"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const ITEMS = [
  { href: "/", label: "ホーム", icon: "🏠" },
  { href: "/chat", label: "チャット", icon: "💬" },
  { href: "/voice", label: "音声", icon: "🎤" },
  { href: "/vocabulary", label: "単語帳", icon: "📒" },
  { href: "/learn", label: "単語を増やす", icon: "🌱" },
  { href: "/review", label: "復習", icon: "🔁" },
  { href: "/settings", label: "設定", icon: "⚙" },
];

const HIDDEN_ON = ["/login", "/signup", "/auth"];

export function AppNav() {
  const pathname = usePathname();
  if (HIDDEN_ON.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return null;
  return (
    <nav className="fixed inset-x-0 bottom-0 z-20 border-t border-zinc-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur dark:border-zinc-800 dark:bg-zinc-950/95">
      <ul className="mx-auto flex max-w-2xl justify-between px-1">
        {ITEMS.map((item) => {
          const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
          return (
            <li key={item.href} className="flex-1">
              <Link
                href={item.href}
                className={`flex flex-col items-center gap-0.5 whitespace-nowrap py-2 text-[11px] ${
                  active ? "font-semibold text-blue-600 dark:text-blue-400" : "text-zinc-500"
                }`}
              >
                <span aria-hidden className="text-lg leading-none">
                  {item.icon}
                </span>
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
