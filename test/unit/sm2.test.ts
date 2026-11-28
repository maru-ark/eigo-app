import { describe, expect, it } from "vitest";
import { AGAIN_DELAY_MINUTES, nextReview, type Sm2State } from "@/lib/sm2";

const NOW = new Date("2026-01-01T00:00:00Z");
const DAY = 24 * 60 * 60 * 1000;
const fresh: Sm2State = { easeFactor: 2.5, intervalDays: 0, repetitions: 0 };

describe("SM-2", () => {
  it("新しい語句を「普通」→ 1日後、連続正解 1", () => {
    const r = nextReview(fresh, 3, NOW);
    expect(r.repetitions).toBe(1);
    expect(r.intervalDays).toBe(1);
    expect(r.dueAt.getTime()).toBe(NOW.getTime() + DAY);
    expect(r.easeFactor).toBe(2.5);
  });

  it("2回目の「普通」→ 6日後", () => {
    const r = nextReview({ easeFactor: 2.5, intervalDays: 1, repetitions: 1 }, 3, NOW);
    expect(r.intervalDays).toBe(6);
    expect(r.repetitions).toBe(2);
  });

  it("3回目以降は 前回間隔 × 易しさ係数", () => {
    const r = nextReview({ easeFactor: 2.5, intervalDays: 6, repetitions: 2 }, 3, NOW);
    expect(r.intervalDays).toBe(15);
    expect(r.repetitions).toBe(3);
  });

  it("「もう一度」は連続正解をリセットし、10分後に再出題、係数を下げる", () => {
    const r = nextReview({ easeFactor: 2.5, intervalDays: 15, repetitions: 3 }, 1, NOW);
    expect(r.repetitions).toBe(0);
    expect(r.intervalDays).toBe(0);
    expect(r.dueAt.getTime()).toBe(NOW.getTime() + AGAIN_DELAY_MINUTES * 60 * 1000);
    expect(r.easeFactor).toBeCloseTo(1.96, 2);
  });

  it("「簡単」は係数を上げ、間隔を長くする", () => {
    const easy = nextReview({ easeFactor: 2.5, intervalDays: 6, repetitions: 2 }, 4, NOW);
    const good = nextReview({ easeFactor: 2.5, intervalDays: 6, repetitions: 2 }, 3, NOW);
    expect(easy.easeFactor).toBeCloseTo(2.6, 2);
    expect(easy.intervalDays).toBeGreaterThan(good.intervalDays);
  });

  it("「難しい」は係数を下げ、間隔の伸びを抑える", () => {
    const hard = nextReview({ easeFactor: 2.5, intervalDays: 10, repetitions: 3 }, 2, NOW);
    expect(hard.easeFactor).toBeCloseTo(2.36, 2);
    expect(hard.intervalDays).toBe(12);
    expect(hard.repetitions).toBe(4);
  });

  it("易しさ係数は 1.3 を下回らない", () => {
    let s: Sm2State = fresh;
    for (let i = 0; i < 20; i++) s = nextReview(s, 1, NOW);
    expect(s.easeFactor).toBe(1.3);
  });

  it("間隔は最大 3650 日", () => {
    const r = nextReview({ easeFactor: 3, intervalDays: 3000, repetitions: 10 }, 4, NOW);
    expect(r.intervalDays).toBe(3650);
  });
});
