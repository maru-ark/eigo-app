import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { fetchMistakeRecords } from "@/lib/weak-server";
import type { MistakeRecord } from "@/lib/weak";

/** review_history の問い合わせだけを真似る簡易クライアント（1回に返す件数の上限 maxRows） */
function fakeClient(rows: MistakeRecord[], opts: { maxRows?: number; failAt?: number } = {}) {
  const calls: { table: string; filters: [string, unknown][]; range: [number, number]; count?: string }[] = [];
  const client = {
    from(table: string) {
      const call = { table, filters: [] as [string, unknown][], range: [0, 0] as [number, number], count: undefined as string | undefined };
      const builder = {
        select(_cols: string, options?: { count?: string }) {
          call.count = options?.count;
          return builder;
        },
        eq(col: string, value: unknown) {
          call.filters.push([col, value]);
          return builder;
        },
        order() {
          return builder;
        },
        range(from: number, to: number) {
          call.range = [from, to];
          calls.push(call);
          if (opts.failAt === calls.length) {
            return Promise.resolve({ data: null, error: { code: "XX000" }, count: null });
          }
          const size = Math.min(to - from + 1, opts.maxRows ?? 1000);
          return Promise.resolve({
            data: rows.slice(from, from + size),
            error: null,
            count: call.count === "exact" ? rows.length : null,
          });
        },
      };
      return builder;
    },
  };
  return { client: client as unknown as SupabaseClient, calls };
}

const make = (n: number): MistakeRecord[] =>
  Array.from({ length: n }, (_, i) => ({ vocabulary_item_id: `id-${i % 7}`, reviewed_at: new Date(Date.UTC(2026, 0, 1) + i * 1000).toISOString() }));

describe("fetchMistakeRecords（rating = 1 の記録を読む）", () => {
  it("review_history の rating = 1 だけを読む", async () => {
    const { client, calls } = fakeClient(make(3));
    const r = await fetchMistakeRecords(client);
    expect(r).toEqual({ ok: true, records: make(3) });
    expect(calls).toHaveLength(1);
    expect(calls[0].table).toBe("review_history");
    expect(calls[0].filters).toEqual([["rating", 1]]);
  });

  it("1000 件を超える分はページに分けてすべて読む", async () => {
    const rows = make(2500);
    const { client, calls } = fakeClient(rows);
    const r = await fetchMistakeRecords(client);
    expect(r.ok && r.records.length).toBe(2500);
    expect(calls.map((c) => c.range)).toEqual([
      [0, 999],
      [1000, 1999],
      [2000, 2999],
    ]);
  });

  it("サーバー側の1回の上限が 1000 より小さくても、件数を見て最後まで読む", async () => {
    const { client, calls } = fakeClient(make(1200), { maxRows: 500 });
    const r = await fetchMistakeRecords(client);
    expect(r.ok && r.records.length).toBe(1200);
    expect(calls.map((c) => c.range[0])).toEqual([0, 500, 1000]);
  });

  it("記録がなければ1回で終わる", async () => {
    const { client, calls } = fakeClient([]);
    expect(await fetchMistakeRecords(client)).toEqual({ ok: true, records: [] });
    expect(calls).toHaveLength(1);
  });

  it("途中で失敗したらエラーを返す", async () => {
    const { client } = fakeClient(make(1500), { failAt: 2 });
    expect(await fetchMistakeRecords(client)).toEqual({ ok: false, error: { code: "XX000" } });
  });
});
