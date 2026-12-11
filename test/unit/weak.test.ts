import { describe, expect, it } from "vitest";
import {
  compareByMistakes,
  orderByIds,
  selectWeakItemIds,
  sortByMistakes,
  summarizeMistakes,
  WEAK_WINDOW_DAYS,
  weakCutoff,
  type MistakeRecord,
} from "@/lib/weak";

const NOW = new Date("2026-12-12T00:00:00Z");
const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (n: number) => new Date(NOW.getTime() - n * DAY).toISOString();
const rec = (id: string, at: string): MistakeRecord => ({ vocabulary_item_id: id, reviewed_at: at });

describe("summarizeMistakes（間違いの集計）", () => {
  it("語句ごとに回数を数え、最後に間違えた日時を求める（記録の順番に依存しない）", () => {
    const stats = summarizeMistakes([
      rec("a", daysAgo(5)),
      rec("b", daysAgo(40)),
      rec("a", daysAgo(1)),
      rec("a", daysAgo(10)),
    ]);
    expect(stats).toEqual({
      a: { count: 3, lastAt: daysAgo(1) },
      b: { count: 1, lastAt: daysAgo(40) },
    });
  });

  it("記録がなければ空", () => {
    expect(summarizeMistakes([])).toEqual({});
  });

  it("日時として読めない記録は数えない", () => {
    expect(summarizeMistakes([rec("a", "not-a-date"), rec("a", daysAgo(2))])).toEqual({
      a: { count: 1, lastAt: daysAgo(2) },
    });
  });

  it("タイムゾーン表記が違っても日時で比べる", () => {
    // 2026-12-11T10:00:00+09:00 = 01:00Z、2026-12-11T02:00:00Z の方が新しい
    const stats = summarizeMistakes([rec("a", "2026-12-11T02:00:00Z"), rec("a", "2026-12-11T10:00:00+09:00")]);
    expect(stats.a.lastAt).toBe("2026-12-11T02:00:00Z");
  });
});

describe("weakCutoff（苦手の対象期間）", () => {
  it("既定は30日前", () => {
    expect(WEAK_WINDOW_DAYS).toBe(30);
    expect(weakCutoff(NOW).toISOString()).toBe(daysAgo(30));
  });
});

describe("compareByMistakes（間違いが多い順）", () => {
  it("回数が多い方が先、同じなら最後に間違えた日時が新しい方が先", () => {
    expect(compareByMistakes({ count: 3, lastAt: daysAgo(9) }, { count: 1, lastAt: daysAgo(1) })).toBeLessThan(0);
    expect(compareByMistakes({ count: 2, lastAt: daysAgo(9) }, { count: 2, lastAt: daysAgo(1) })).toBeGreaterThan(0);
    expect(compareByMistakes({ count: 2, lastAt: daysAgo(1) }, { count: 2, lastAt: daysAgo(1) })).toBe(0);
  });

  it("間違いのない語句は最後", () => {
    expect(compareByMistakes(undefined, { count: 1, lastAt: daysAgo(100) })).toBeGreaterThan(0);
    expect(compareByMistakes(undefined, undefined)).toBe(0);
  });
});

describe("selectWeakItemIds（苦手モードの出題）", () => {
  it("直近30日に間違えた語句だけを、間違いが多い順に返す", () => {
    const stats = summarizeMistakes([
      rec("old", daysAgo(31)),
      rec("old", daysAgo(45)),
      rec("old", daysAgo(60)),
      rec("once", daysAgo(3)),
      rec("twice", daysAgo(20)),
      rec("twice", daysAgo(2)),
    ]);
    expect(selectWeakItemIds(stats, NOW)).toEqual(["twice", "once"]);
  });

  it("30日以内に1回でも間違えていれば、回数は30日より前の分も含めて数える", () => {
    const stats = summarizeMistakes([
      rec("long", daysAgo(90)),
      rec("long", daysAgo(80)),
      rec("long", daysAgo(29)),
      rec("recent", daysAgo(1)),
      rec("recent", daysAgo(2)),
    ]);
    expect(selectWeakItemIds(stats, NOW)).toEqual(["long", "recent"]);
  });

  it("ちょうど30日前は対象、それより前は対象外", () => {
    const edge = new Date(NOW.getTime() - 30 * DAY).toISOString();
    const justBefore = new Date(NOW.getTime() - 30 * DAY - 1).toISOString();
    const stats = summarizeMistakes([rec("edge", edge), rec("before", justBefore)]);
    expect(selectWeakItemIds(stats, NOW)).toEqual(["edge"]);
  });

  it("回数が同じなら最後に間違えた日が新しい順、それも同じなら ID 順", () => {
    const stats = summarizeMistakes([
      rec("c", daysAgo(5)),
      rec("b", daysAgo(5)),
      rec("a", daysAgo(10)),
    ]);
    expect(selectWeakItemIds(stats, NOW)).toEqual(["b", "c", "a"]);
  });

  it("間違えた語句がなければ空", () => {
    expect(selectWeakItemIds({}, NOW)).toEqual([]);
  });

  it("件数の上限と期間を変えられる", () => {
    const stats = summarizeMistakes([rec("a", daysAgo(1)), rec("a", daysAgo(2)), rec("b", daysAgo(1)), rec("c", daysAgo(8))]);
    expect(selectWeakItemIds(stats, NOW, { limit: 1 })).toEqual(["a"]);
    expect(selectWeakItemIds(stats, NOW, { windowDays: 7 })).toEqual(["a", "b"]);
  });
});

describe("sortByMistakes（単語帳の並べ替え）", () => {
  const items = [{ id: "n1" }, { id: "m1" }, { id: "n2" }, { id: "m3" }, { id: "m1b" }];
  const stats = summarizeMistakes([
    rec("m1", daysAgo(10)),
    rec("m3", daysAgo(50)),
    rec("m3", daysAgo(40)),
    rec("m3", daysAgo(30)),
    rec("m1b", daysAgo(2)),
  ]);

  it("間違いが多い順。間違いのない語句は元の順のまま最後", () => {
    expect(sortByMistakes(items, stats).map((i) => i.id)).toEqual(["m3", "m1b", "m1", "n1", "n2"]);
  });

  it("元の配列は変更しない", () => {
    const before = items.map((i) => i.id);
    sortByMistakes(items, stats);
    expect(items.map((i) => i.id)).toEqual(before);
  });
});

describe("orderByIds", () => {
  it("ID の順に並べ、見つからない ID は飛ばす", () => {
    const items = [{ id: "a" }, { id: "b" }, { id: "c" }];
    expect(orderByIds(items, ["c", "x", "a"]).map((i) => i.id)).toEqual(["c", "a"]);
  });
});
