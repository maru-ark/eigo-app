import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import * as webpush from "web-push";
import { createAdminClient } from "@/lib/supabase/admin";
import { shouldNotifyNow } from "@/lib/notify/schedule";

// GitHub Actions から 10 分ごとに呼ばれる。
// Authorization: Bearer $CRON_SECRET で保護（proxy のログイン確認は対象外）

const KIND = "review_reminder";

function isAuthorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16) return false;
  const header = request.headers.get("authorization") ?? "";
  const expected = Buffer.from(`Bearer ${secret}`);
  const actual = Buffer.from(header);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

async function handle(request: Request) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  if (!publicKey || !privateKey) {
    return NextResponse.json({ error: "vapid not configured" }, { status: 500 });
  }
  const subject = process.env.VAPID_SUBJECT || new URL(request.url).origin;
  webpush.setVapidDetails(subject, publicKey, privateKey);

  const admin = createAdminClient();
  const now = new Date();
  const summary = { checked: 0, due: 0, sent: 0, skipped: 0, failed: 0, deactivated: 0 };

  const { data: settingsRows, error } = await admin
    .from("user_settings")
    .select("user_id, notify_time, timezone")
    .eq("notifications_enabled", true)
    .limit(5000);
  if (error) {
    console.error(`[cron] settings query failed: code=${error.code}`);
    return NextResponse.json({ error: "db error" }, { status: 500 });
  }

  for (const row of settingsRows ?? []) {
    summary.checked++;
    const { due, localDate } = shouldNotifyNow(now, row.timezone, String(row.notify_time));
    if (!due) continue;

    // 復習する語句があるか
    const { count } = await admin
      .from("vocabulary_items")
      .select("id", { count: "exact", head: true })
      .eq("user_id", row.user_id)
      .lte("due_at", now.toISOString());
    if (!count) {
      summary.skipped++;
      continue;
    }

    const { data: subs } = await admin
      .from("push_subscriptions")
      .select("id, endpoint, p256dh, auth, failure_count")
      .eq("user_id", row.user_id)
      .eq("is_active", true);
    if (!subs || subs.length === 0) {
      summary.skipped++;
      continue;
    }

    // 同じ日・同じ種類の通知は一度だけ（一意制約で「送信権」を確保）
    const { data: claimed, error: claimError } = await admin
      .from("notification_log")
      .upsert(
        { user_id: row.user_id, kind: KIND, local_date: localDate, status: "sending" },
        { onConflict: "user_id,kind,local_date", ignoreDuplicates: true },
      )
      .select("id");
    if (claimError) {
      console.error(`[cron] claim failed: code=${claimError.code}`);
      summary.failed++;
      continue;
    }
    if (!claimed || claimed.length === 0) continue; // 今日はもう送った
    summary.due++;

    const payload = JSON.stringify({
      title: "英語の復習の時間です",
      body: `復習する表現が ${count} 件あります。`,
      url: "/review",
      tag: `${KIND}-${localDate}`,
    });

    let sentCount = 0;
    for (const sub of subs) {
      try {
        await webpush.sendNotification(
          { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
          payload,
          { TTL: 60 * 60 * 6, urgency: "normal" },
        );
        sentCount++;
        await admin
          .from("push_subscriptions")
          .update({ failure_count: 0, last_success_at: new Date().toISOString() })
          .eq("id", sub.id);
      } catch (e) {
        const status = (e as { statusCode?: number })?.statusCode;
        if (status === 404 || status === 410) {
          // 失効した購読は無効化
          await admin.from("push_subscriptions").update({ is_active: false }).eq("id", sub.id);
          summary.deactivated++;
        } else {
          const failures = (sub.failure_count ?? 0) + 1;
          await admin
            .from("push_subscriptions")
            .update({ failure_count: failures, is_active: failures < 5 })
            .eq("id", sub.id);
          console.error(`[cron] push failed: status=${status ?? "unknown"}`);
        }
      }
    }

    await admin
      .from("notification_log")
      .update({ status: sentCount > 0 ? "sent" : "failed", sent_count: sentCount })
      .eq("id", claimed[0].id);
    if (sentCount > 0) summary.sent++;
    else summary.failed++;
  }

  return NextResponse.json({ ok: true, ...summary });
}

export async function POST(request: Request) {
  return handle(request);
}

export async function GET(request: Request) {
  return handle(request);
}
