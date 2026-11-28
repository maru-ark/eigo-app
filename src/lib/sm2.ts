// SM-2 方式の間隔反復（4段階評価版）
// 評価: 1=もう一度 2=難しい 3=普通 4=簡単
// SM-2 の品質値 q（0〜5）への対応: もう一度→1, 難しい→3, 普通→4, 簡単→5

export type Rating = 1 | 2 | 3 | 4;

export const RATING_LABELS: Record<Rating, string> = {
  1: "もう一度",
  2: "難しい",
  3: "普通",
  4: "簡単",
};

export interface Sm2State {
  easeFactor: number;
  intervalDays: number;
  repetitions: number;
}

export interface Sm2Result extends Sm2State {
  dueAt: Date;
}

const MIN_EASE = 1.3;
const MAX_EASE = 3.0;
/** 「もう一度」の場合の再出題までの時間（分） */
export const AGAIN_DELAY_MINUTES = 10;
const DAY_MS = 24 * 60 * 60 * 1000;

const QUALITY: Record<Rating, number> = { 1: 1, 2: 3, 3: 4, 4: 5 };

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function nextReview(state: Sm2State, rating: Rating, now: Date = new Date()): Sm2Result {
  const q = QUALITY[rating];

  // 易しさ係数の更新（SM-2 の式）
  let ease = state.easeFactor + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02));
  ease = Math.min(MAX_EASE, Math.max(MIN_EASE, round2(ease)));

  if (q < 3) {
    // 思い出せなかった: 連続正解をリセットし、少し後にもう一度
    return {
      easeFactor: ease,
      intervalDays: 0,
      repetitions: 0,
      dueAt: new Date(now.getTime() + AGAIN_DELAY_MINUTES * 60 * 1000),
    };
  }

  const repetitions = state.repetitions + 1;
  let intervalDays: number;
  if (repetitions === 1) {
    intervalDays = rating === 4 ? 2 : 1;
  } else if (repetitions === 2) {
    intervalDays = rating === 2 ? 3 : rating === 4 ? 8 : 6;
  } else {
    const base = Math.max(1, state.intervalDays);
    const factor = rating === 2 ? 1.2 : rating === 4 ? ease * 1.3 : ease;
    intervalDays = Math.max(base + 1, Math.round(base * factor));
  }

  intervalDays = Math.min(intervalDays, 3650);

  return {
    easeFactor: ease,
    intervalDays,
    repetitions,
    dueAt: new Date(now.getTime() + intervalDays * DAY_MS),
  };
}
