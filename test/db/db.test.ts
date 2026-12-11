// PGlite（ブラウザ・Node で動く PostgreSQL）でマイグレーションと RLS を検証する
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";

const ROOT = join(__dirname, "..", "..");
const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";

let db: PGlite;

async function asUser(uid: string | null) {
  await db.exec("reset role");
  if (uid === null) return;
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [uid]);
  await db.exec("set role authenticated");
}

async function asAdmin() {
  await db.exec("reset role");
  await db.query("select set_config('request.jwt.claim.sub', '', false)");
}

async function q<T = Record<string, unknown>>(sql: string, params: unknown[] = []) {
  return (await db.query<T>(sql, params)).rows;
}

async function errorOf(sql: string, params: unknown[] = []): Promise<string> {
  try {
    await db.query(sql, params);
    return "";
  } catch (e) {
    return (e as Error).message;
  }
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(readFileSync(join(ROOT, "test/db/supabase-stub.sql"), "utf8"));
  // 本番と同じく、権限はマイグレーションで付けたものだけ（自動付与なし）
  await db.exec(readFileSync(join(ROOT, "supabase/migrations/20261128000000_init.sql"), "utf8"));
  await db.exec(readFileSync(join(ROOT, "supabase/migrations/20261128000100_grants.sql"), "utf8"));
  await db.query("insert into auth.users (id, email) values ($1, 'a@example.com'), ($2, 'b@example.com')", [A, B]);
});

beforeEach(async () => {
  await asAdmin();
  await db.exec(`
    delete from public.review_history;
    delete from public.vocabulary_items;
    delete from public.messages;
    delete from public.conversations;
    delete from public.notification_log;
    delete from public.api_rate_limits;
  `);
});

describe("新規登録", () => {
  it("auth.users 追加時に profiles と user_settings が自動作成される", async () => {
    await asAdmin();
    const profiles = await q("select id from public.profiles where id in ($1, $2)", [A, B]);
    const settings = await q<{ timezone: string; notify_time: string }>(
      "select timezone, notify_time::text from public.user_settings where user_id = $1",
      [A],
    );
    expect(profiles).toHaveLength(2);
    expect(settings[0]).toEqual({ timezone: "Asia/Tokyo", notify_time: "20:00:00" });
  });
});

describe("ユーザー間のデータ分離（RLS）", () => {
  it("他人の単語帳は見えない・変更できない・削除できない", async () => {
    await asUser(A);
    const [item] = await q<{ id: string }>(
      "insert into public.vocabulary_items (user_id, expression) values ($1, 'break the ice') returning id",
      [A],
    );

    await asUser(B);
    expect(await q("select * from public.vocabulary_items")).toHaveLength(0);
    const upd = await db.query("update public.vocabulary_items set meaning = 'x' where id = $1", [item.id]);
    expect(upd.affectedRows).toBe(0);
    const del = await db.query("delete from public.vocabulary_items where id = $1", [item.id]);
    expect(del.affectedRows).toBe(0);

    await asUser(A);
    const mine = await q<{ meaning: string }>("select meaning from public.vocabulary_items");
    expect(mine).toEqual([{ meaning: "" }]);
  });

  it("他人の user_id ではデータを作れない", async () => {
    await asUser(B);
    const err = await errorOf("insert into public.vocabulary_items (user_id, expression) values ($1, 'hello')", [A]);
    expect(err).toMatch(/row-level security/);
  });

  it("他人の会話にメッセージを追加できない", async () => {
    await asUser(A);
    const [conv] = await q<{ id: string }>("insert into public.conversations (user_id) values ($1) returning id", [A]);
    await asUser(B);
    const err = await errorOf(
      "insert into public.messages (conversation_id, user_id, role, content) values ($1, $2, 'user', 'hi')",
      [conv.id, B],
    );
    expect(err).toMatch(/row-level security/);
  });

  it("設定・通知ログ・通知購読も本人の分しか見えない", async () => {
    await asUser(A);
    expect(await q("select user_id from public.user_settings")).toEqual([{ user_id: A }]);
    await db.query(
      "insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values ($1, 'https://push.example/a', 'k', 'a')",
      [A],
    );
    await asUser(B);
    expect(await q("select * from public.push_subscriptions")).toHaveLength(0);
    await asAdmin();
    await db.query("delete from public.push_subscriptions");
  });

  it("利用者は通知ログに直接書き込めない（サーバーの通知処理だけが書く）", async () => {
    await asUser(A);
    const err = await errorOf(
      "insert into public.notification_log (user_id, kind, local_date) values ($1, 'review_reminder', '2026-01-01')",
      [A],
    );
    expect(err).toMatch(/permission denied|row-level security/);
  });
});

describe("重複の防止", () => {
  it("同じ表現（大文字小文字・空白の違いのみ）は重複登録できない", async () => {
    await asUser(A);
    await db.query("insert into public.vocabulary_items (user_id, expression) values ($1, 'Break the ice')", [A]);
    const err = await errorOf("insert into public.vocabulary_items (user_id, expression) values ($1, '  break   THE ice ')", [A]);
    expect(err).toMatch(/vocabulary_user_expression_unique/);
  });

  it("別のユーザーなら同じ表現を登録できる", async () => {
    await asUser(A);
    await db.query("insert into public.vocabulary_items (user_id, expression) values ($1, 'see you')", [A]);
    await asUser(B);
    await db.query("insert into public.vocabulary_items (user_id, expression) values ($1, 'see you')", [B]);
    expect(await q("select * from public.vocabulary_items")).toHaveLength(1);
  });

  it("同じ clientMessageId のメッセージは二重保存されない", async () => {
    await asUser(A);
    const [conv] = await q<{ id: string }>("insert into public.conversations (user_id) values ($1) returning id", [A]);
    const cid = "33333333-3333-4333-8333-333333333333";
    const sql = `insert into public.messages (conversation_id, user_id, role, content, client_message_id)
                 values ($1, $2, 'user', 'hello', $3)
                 on conflict (conversation_id, client_message_id) do nothing`;
    await db.query(sql, [conv.id, A, cid]);
    await db.query(sql, [conv.id, A, cid]);
    expect(await q("select * from public.messages where conversation_id = $1", [conv.id])).toHaveLength(1);
  });

  it("1つの発言への AI の返答は1つだけ", async () => {
    await asUser(A);
    const [conv] = await q<{ id: string }>("insert into public.conversations (user_id) values ($1) returning id", [A]);
    const [msg] = await q<{ id: string }>(
      "insert into public.messages (conversation_id, user_id, role, content) values ($1, $2, 'user', 'hi') returning id",
      [conv.id, A],
    );
    await db.query(
      "insert into public.messages (conversation_id, user_id, role, content, reply_to) values ($1, $2, 'assistant', 'Hello!', $3)",
      [conv.id, A, msg.id],
    );
    const err = await errorOf(
      "insert into public.messages (conversation_id, user_id, role, content, reply_to) values ($1, $2, 'assistant', 'Hi!', $3)",
      [conv.id, A, msg.id],
    );
    expect(err).toMatch(/messages_reply_to_unique/);
  });

  it("同じユーザー・種類・現地日付の通知ログは1件だけ", async () => {
    await asAdmin();
    const sql = `insert into public.notification_log (user_id, kind, local_date) values ($1, 'review_reminder', '2026-03-01')
                 on conflict (user_id, kind, local_date) do nothing returning id`;
    expect(await q(sql, [A])).toHaveLength(1);
    expect(await q(sql, [A])).toHaveLength(0);
    // 別の日なら送れる
    expect(
      await q(
        "insert into public.notification_log (user_id, kind, local_date) values ($1, 'review_reminder', '2026-03-02') returning id",
        [A],
      ),
    ).toHaveLength(1);
  });
});

describe("復習の記録（apply_review）", () => {
  const call = `select * from public.apply_review($1, $2, $3::smallint, $4, 2.6, 1, 1, now() + interval '1 day')`;

  async function newItem() {
    await asUser(A);
    const [item] = await q<{ id: string }>(
      "insert into public.vocabulary_items (user_id, expression) values ($1, 'by the way') returning id",
      [A],
    );
    return item.id;
  }

  it("記録と次回日時の更新が一緒に行われる", async () => {
    const id = await newItem();
    const [row] = await q<{ version: number; interval_days: number; repetitions: number }>(call, [
      id,
      "44444444-4444-4444-8444-444444444444",
      3,
      0,
    ]);
    expect(row).toMatchObject({ version: 1, interval_days: 1, repetitions: 1 });
    expect(await q("select * from public.review_history where vocabulary_item_id = $1", [id])).toHaveLength(1);
  });

  it("同じ requestId の二重送信は拒否され、記録も増えない", async () => {
    const id = await newItem();
    const rid = "55555555-5555-4555-8555-555555555555";
    await db.query(call, [id, rid, 3, 0]);
    const err = await errorOf(call, [id, rid, 3, 1]);
    expect(err).toMatch(/duplicate_request/);
    expect(await q("select * from public.review_history where vocabulary_item_id = $1", [id])).toHaveLength(1);
    const [item] = await q<{ version: number }>("select version from public.vocabulary_items where id = $1", [id]);
    expect(item.version).toBe(1);
  });

  it("古い状態からの送信（別タブで先に復習済み）は拒否される", async () => {
    const id = await newItem();
    await db.query(call, [id, "66666666-6666-4666-8666-666666666666", 3, 0]);
    const err = await errorOf(call, [id, "77777777-7777-4777-8777-777777777777", 4, 0]);
    expect(err).toMatch(/version_conflict/);
    expect(await q("select * from public.review_history where vocabulary_item_id = $1", [id])).toHaveLength(1);
  });

  it("他人の語句は復習できない", async () => {
    const id = await newItem();
    await asUser(B);
    const err = await errorOf(call, [id, "88888888-8888-4888-8888-888888888888", 3, 0]);
    expect(err).toMatch(/item_not_found/);
  });

  it("苦手の集計（rating = 1 の記録）は本人の分しか読めない", async () => {
    const id = await newItem();
    await db.query(call, [id, "abababab-abab-4bab-8bab-abababababab", 1, 0]);
    await db.query(call, [id, "cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd", 3, 1]);
    const mistakes = "select vocabulary_item_id, reviewed_at from public.review_history where rating = 1";
    expect(await q(mistakes)).toEqual([{ vocabulary_item_id: id, reviewed_at: expect.any(Date) }]);
    await asUser(B);
    expect(await q(mistakes)).toHaveLength(0);
  });

  it("途中で失敗したら履歴も残らない（トランザクション）", async () => {
    const id = await newItem();
    // 易しさ係数 1.0 は CHECK 制約違反 → 更新が失敗し、先に入れた履歴も取り消される
    const err = await errorOf(
      `select * from public.apply_review($1, $2, 3::smallint, 0, 1.0, 1, 1, now())`,
      [id, "99999999-9999-4999-8999-999999999999"],
    );
    expect(err).not.toBe("");
    expect(await q("select * from public.review_history where vocabulary_item_id = $1", [id])).toHaveLength(0);
    const [item] = await q<{ version: number }>("select version from public.vocabulary_items where id = $1", [id]);
    expect(item.version).toBe(0);
  });
});

describe("回数制限（check_rate_limit）", () => {
  it("1分あたりの上限を超えると false", async () => {
    await asUser(A);
    const r = [];
    for (let i = 0; i < 3; i++) {
      const [row] = await q<{ ok: boolean }>("select public.check_rate_limit('chat', 2) as ok");
      r.push(row.ok);
    }
    expect(r).toEqual([true, true, false]);
    // 別のユーザーには影響しない
    await asUser(B);
    const [row] = await q<{ ok: boolean }>("select public.check_rate_limit('chat', 2) as ok");
    expect(row.ok).toBe(true);
  });

  it("利用者は回数の記録を直接見たり消したりできない", async () => {
    await asUser(A);
    await q("select public.check_rate_limit('chat', 5)");
    expect(await errorOf("select * from public.api_rate_limits")).toMatch(/permission denied/);
    expect(await errorOf("delete from public.api_rate_limits")).toMatch(/permission denied/);
  });
});

describe("権限（未ログイン）", () => {
  it("未ログイン（anon）はどの表も読めない", async () => {
    await db.exec("reset role");
    await db.exec("set role anon");
    for (const t of ["profiles", "user_settings", "conversations", "messages", "vocabulary_items", "review_history"]) {
      expect(await errorOf(`select * from public.${t}`)).toMatch(/permission denied/);
    }
    await db.exec("reset role");
  });
});
