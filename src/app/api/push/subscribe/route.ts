import { NextResponse } from "next/server";
import { checkRateLimit, jsonError, logDbError, parseBody, requireUser } from "@/lib/api";
import { pushSubscribeSchema, pushUnsubscribeSchema } from "@/lib/validation";

export async function POST(request: Request) {
  const auth = await requireUser();
  if (!auth.ok) return auth.response;
  const limited = await checkRateLimit(auth.supabase, "write");
  if (limited) return limited;

  const parsed = await parseBody(request, pushSubscribeSchema);
  if (!parsed.ok) return parsed.response;
  const { endpoint, keys } = parsed.data;

  const { error } = await auth.supabase.from("push_subscriptions").upsert(
    {
      user_id: auth.user.id,
      endpoint,
      p256dh: keys.p256dh,
      auth: keys.auth,
      user_agent: (request.headers.get("user-agent") ?? "").slice(0, 500) || null,
      is_active: true,
      failure_count: 0,
    },
    { onConflict: "user_id,endpoint" },
  );
  if (error) {
    logDbError("push subscribe", error);
    return jsonError("通知の登録に失敗しました。", 500);
  }
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: Request) {
  const auth = await requireUser();
  if (!auth.ok) return auth.response;
  const limited = await checkRateLimit(auth.supabase, "write");
  if (limited) return limited;

  const parsed = await parseBody(request, pushUnsubscribeSchema);
  if (!parsed.ok) return parsed.response;

  const { error } = await auth.supabase
    .from("push_subscriptions")
    .delete()
    .eq("endpoint", parsed.data.endpoint);
  if (error) {
    logDbError("push unsubscribe", error);
    return jsonError("通知の解除に失敗しました。", 500);
  }
  return NextResponse.json({ ok: true });
}
