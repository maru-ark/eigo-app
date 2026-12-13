// 「単語を増やす」の重複の判定（normalizeExpression）が、DB の expression_normalized と一致するか PGlite で確かめる
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { dedupeKey, normalizeExpression } from "@/lib/suggest";

const ROOT = join(__dirname, "..", "..");
const A = "11111111-1111-4111-8111-111111111111";

let db: PGlite;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(readFileSync(join(ROOT, "test/db/supabase-stub.sql"), "utf8"));
  await db.exec(readFileSync(join(ROOT, "supabase/migrations/20261128000000_init.sql"), "utf8"));
  await db.exec(readFileSync(join(ROOT, "supabase/migrations/20261128000100_grants.sql"), "utf8"));
  await db.query("insert into auth.users (id, email) values ($1, 'a@example.com')", [A]);
});

const SAMPLES = [
  "take into account",
  "  Take   Into Account  ",
  "Look\tforward\nto",
  "a\r\n\r\nb",
  "Thank you!",
  "  Yield.  ",
  "\"quoted\"",
  "X-ray diffraction (XRD)",
  "go\fon\vnow",
];

describe("normalizeExpression と DB の expression_normalized", () => {
  it("同じ文字列になる", async () => {
    for (const [i, expression] of SAMPLES.entries()) {
      const rows = (
        await db.query<{ expression_normalized: string }>(
          "insert into public.vocabulary_items (user_id, expression) values ($1, $2) returning expression_normalized",
          [A, `${expression} #${i}`],
        )
      ).rows;
      expect(rows[0].expression_normalized).toBe(normalizeExpression(`${expression} #${i}`));
    }
  });

  it("DB が重複として拒否する表現は、dedupeKey でも重複になる", async () => {
    await db.query("insert into public.vocabulary_items (user_id, expression) values ($1, $2)", [A, "Carry Out"]);
    const err = await db
      .query("insert into public.vocabulary_items (user_id, expression) values ($1, $2)", [A, "  carry   out "])
      .then(() => "")
      .catch((e: Error) => e.message);
    expect(err).toContain("vocabulary_user_expression_unique");
    expect(dedupeKey("Carry Out")).toBe(dedupeKey("  carry   out "));
  });
});
