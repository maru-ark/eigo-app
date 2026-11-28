// 復習通知を「今送るべきか」を判定する（ユーザーの通知時刻とタイムゾーンで）

export interface LocalClock {
  /** YYYY-MM-DD（ユーザーの現地日付） */
  localDate: string;
  /** 0:00 からの経過分（現地時刻） */
  minutesOfDay: number;
}

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function localClock(now: Date, timeZone: string): LocalClock {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
  const hour = Number(get("hour")) % 24;
  return {
    localDate: `${get("year")}-${get("month")}-${get("day")}`,
    minutesOfDay: hour * 60 + Number(get("minute")),
  };
}

/** "HH:MM" または "HH:MM:SS" → 分 */
export function parseTimeOfDay(value: string): number | null {
  const m = /^(\d{2}):(\d{2})(?::\d{2})?$/.exec(value);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

/**
 * 通知時刻を過ぎてから windowMinutes 以内なら送信対象。
 * 定期実行（GitHub Actions）は遅れることがあるので、幅を持たせる。
 * 同じ日の重複送信は notification_log の一意制約で防ぐ。
 */
export const DEFAULT_WINDOW_MINUTES = 120;

export function shouldNotifyNow(
  now: Date,
  timeZone: string,
  notifyTime: string,
  windowMinutes: number = DEFAULT_WINDOW_MINUTES,
): { due: boolean; localDate: string } {
  const tz = isValidTimeZone(timeZone) ? timeZone : "UTC";
  const target = parseTimeOfDay(notifyTime);
  const clock = localClock(now, tz);
  if (target === null) return { due: false, localDate: clock.localDate };
  const diff = clock.minutesOfDay - target;
  return { due: diff >= 0 && diff < windowMinutes, localDate: clock.localDate };
}
