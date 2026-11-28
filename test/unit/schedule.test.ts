import { describe, expect, it } from "vitest";
import { localClock, parseTimeOfDay, shouldNotifyNow } from "@/lib/notify/schedule";

describe("通知時刻の判定", () => {
  it("東京 20:00 設定、UTC 11:05（= 東京 20:05）は送信対象", () => {
    const r = shouldNotifyNow(new Date("2026-03-01T11:05:00Z"), "Asia/Tokyo", "20:00");
    expect(r).toEqual({ due: true, localDate: "2026-03-01" });
  });

  it("通知時刻の前は対象外", () => {
    const r = shouldNotifyNow(new Date("2026-03-01T10:55:00Z"), "Asia/Tokyo", "20:00");
    expect(r.due).toBe(false);
  });

  it("通知時刻からの幅（既定 120 分）を過ぎたら対象外", () => {
    expect(shouldNotifyNow(new Date("2026-03-01T12:59:00Z"), "Asia/Tokyo", "20:00").due).toBe(true);
    expect(shouldNotifyNow(new Date("2026-03-01T13:00:00Z"), "Asia/Tokyo", "20:00").due).toBe(false);
  });

  it("現地日付はタイムゾーンで決まる（UTC では前日でも東京では翌日）", () => {
    const r = shouldNotifyNow(new Date("2026-03-01T22:10:00Z"), "Asia/Tokyo", "07:00");
    expect(r).toEqual({ due: true, localDate: "2026-03-02" });
  });

  it("夏時間のある地域（ニューヨーク）でも現地時刻で判定", () => {
    // 2026-07-01 は EDT (UTC-4)。08:30 EDT = 12:30 UTC
    expect(shouldNotifyNow(new Date("2026-07-01T12:30:00Z"), "America/New_York", "08:30").due).toBe(true);
    // 2026-01-15 は EST (UTC-5)。08:30 EST = 13:30 UTC
    expect(shouldNotifyNow(new Date("2026-01-15T12:30:00Z"), "America/New_York", "08:30").due).toBe(false);
    expect(shouldNotifyNow(new Date("2026-01-15T13:30:00Z"), "America/New_York", "08:30").due).toBe(true);
  });

  it("DB の time 型（HH:MM:SS）も読める", () => {
    expect(parseTimeOfDay("20:00:00")).toBe(1200);
    expect(parseTimeOfDay("25:00")).toBeNull();
    expect(parseTimeOfDay("abc")).toBeNull();
  });

  it("不正なタイムゾーンは UTC として扱う", () => {
    const r = shouldNotifyNow(new Date("2026-03-01T20:10:00Z"), "Not/AZone", "20:00");
    expect(r.due).toBe(true);
  });

  it("深夜 0 時台の時刻を正しく扱う", () => {
    const c = localClock(new Date("2026-03-01T15:05:00Z"), "Asia/Tokyo");
    expect(c).toEqual({ localDate: "2026-03-02", minutesOfDay: 5 });
  });
});
