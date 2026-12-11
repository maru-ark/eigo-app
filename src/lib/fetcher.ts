"use client";

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public body: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

/** API 呼び出し。未ログイン(401)ならログイン画面へ移動 */
export async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    });
  } catch {
    throw new ApiError("通信できませんでした。インターネット接続を確認してください。", 0);
  }
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (res.status === 401) {
    window.location.href = "/login";
    throw new ApiError("ログインが必要です。", 401, body);
  }
  if (!res.ok) {
    throw new ApiError(typeof body.error === "string" ? body.error : "エラーが発生しました。", res.status, body);
  }
  return body as T;
}

export function formatLocal(iso: string, timeZone?: string) {
  try {
    return new Intl.DateTimeFormat("ja-JP", {
      timeZone,
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return new Date(iso).toLocaleString("ja-JP");
  }
}

/** 日付だけ（例: 2026/12/12） */
export function formatLocalDate(iso: string, timeZone?: string) {
  try {
    return new Intl.DateTimeFormat("ja-JP", {
      timeZone,
      year: "numeric",
      month: "numeric",
      day: "numeric",
    }).format(new Date(iso));
  } catch {
    return new Date(iso).toLocaleDateString("ja-JP");
  }
}
