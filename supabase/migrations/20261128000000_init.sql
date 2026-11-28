-- 英語学習アプリ 初期スキーマ
-- すべての日時は timestamptz（UTC で保存）
-- gen_random_uuid() は PostgreSQL 13 以降の標準機能

-- ---------------------------------------------------------------------------
-- 共通: updated_at を自動更新するトリガー関数
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text check (display_name is null or char_length(display_name) <= 50),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- user_settings
-- ---------------------------------------------------------------------------
create table public.user_settings (
  user_id uuid primary key references auth.users (id) on delete cascade,
  english_level text not null default 'intermediate'
    check (english_level in ('beginner', 'elementary', 'intermediate', 'upper_intermediate', 'advanced')),
  explanation_language text not null default 'ja'
    check (explanation_language in ('ja', 'en')),
  notifications_enabled boolean not null default false,
  notify_time time not null default '20:00',
  timezone text not null default 'Asia/Tokyo'
    check (char_length(timezone) between 1 and 64),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- conversations / messages
-- ---------------------------------------------------------------------------
create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  mode text not null default 'text' check (mode in ('text', 'voice')),
  title text check (title is null or char_length(title) <= 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index conversations_user_updated_idx on public.conversations (user_id, updated_at desc);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null check (char_length(content) between 1 and 8000),
  -- ブラウザが発行する ID。同じ送信の再試行で二重保存しないための一意キー
  client_message_id uuid,
  -- assistant の返答がどの user メッセージへの返答か（1つの発言に返答は1つ）
  reply_to uuid references public.messages (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint messages_client_id_unique unique (conversation_id, client_message_id),
  constraint messages_reply_to_unique unique (reply_to)
);
create index messages_conversation_created_idx on public.messages (conversation_id, created_at);

-- ---------------------------------------------------------------------------
-- vocabulary_items
-- ---------------------------------------------------------------------------
create table public.vocabulary_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  expression text not null check (char_length(btrim(expression)) between 1 and 200),
  -- 重複判定用（小文字化・前後空白除去・連続空白を1つに）
  expression_normalized text generated always as (
    lower(btrim(regexp_replace(expression, '\s+', ' ', 'g')))
  ) stored,
  meaning text not null default '' check (char_length(meaning) <= 1000),
  nuance text not null default '' check (char_length(nuance) <= 2000),
  example text not null default '' check (char_length(example) <= 1000),
  example_translation text not null default '' check (char_length(example_translation) <= 1000),
  notes text not null default '' check (char_length(notes) <= 2000),
  source_message_id uuid references public.messages (id) on delete set null,
  -- SM-2 の状態
  ease_factor numeric(4, 2) not null default 2.50 check (ease_factor >= 1.30),
  interval_days integer not null default 0 check (interval_days >= 0),
  repetitions integer not null default 0 check (repetitions >= 0),
  due_at timestamptz not null default now(),
  last_reviewed_at timestamptz,
  -- 楽観的ロック用。復習するたびに +1
  version integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint vocabulary_user_expression_unique unique (user_id, expression_normalized)
);
create index vocabulary_user_due_idx on public.vocabulary_items (user_id, due_at);

-- ---------------------------------------------------------------------------
-- review_history
-- ---------------------------------------------------------------------------
create table public.review_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  vocabulary_item_id uuid not null references public.vocabulary_items (id) on delete cascade,
  -- 1=もう一度 2=難しい 3=普通 4=簡単
  rating smallint not null check (rating between 1 and 4),
  -- ブラウザが発行する ID。二重送信を拒否するための一意キー
  request_id uuid not null,
  prev_ease_factor numeric(4, 2) not null,
  new_ease_factor numeric(4, 2) not null,
  prev_interval_days integer not null,
  new_interval_days integer not null,
  new_due_at timestamptz not null,
  reviewed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint review_history_request_unique unique (user_id, request_id)
);
create index review_history_item_idx on public.review_history (vocabulary_item_id, reviewed_at desc);

-- ---------------------------------------------------------------------------
-- push_subscriptions
-- ---------------------------------------------------------------------------
create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  endpoint text not null check (char_length(endpoint) <= 2000),
  p256dh text not null check (char_length(p256dh) <= 500),
  auth text not null check (char_length(auth) <= 500),
  user_agent text check (user_agent is null or char_length(user_agent) <= 500),
  is_active boolean not null default true,
  failure_count integer not null default 0,
  last_success_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint push_subscriptions_user_endpoint_unique unique (user_id, endpoint)
);

-- ---------------------------------------------------------------------------
-- notification_log
-- ---------------------------------------------------------------------------
create table public.notification_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('review_reminder')),
  -- ユーザーの現地日付
  local_date date not null,
  status text not null default 'sending' check (status in ('sending', 'sent', 'failed', 'skipped')),
  sent_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint notification_log_unique unique (user_id, kind, local_date)
);

-- ---------------------------------------------------------------------------
-- api_rate_limits（1分あたりの回数制限用）
-- ---------------------------------------------------------------------------
create table public.api_rate_limits (
  user_id uuid not null references auth.users (id) on delete cascade,
  bucket text not null check (char_length(bucket) <= 32),
  window_start timestamptz not null,
  request_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, bucket, window_start)
);

-- ---------------------------------------------------------------------------
-- updated_at トリガー
-- ---------------------------------------------------------------------------
create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();
create trigger user_settings_updated_at before update on public.user_settings
  for each row execute function public.set_updated_at();
create trigger conversations_updated_at before update on public.conversations
  for each row execute function public.set_updated_at();
create trigger messages_updated_at before update on public.messages
  for each row execute function public.set_updated_at();
create trigger vocabulary_items_updated_at before update on public.vocabulary_items
  for each row execute function public.set_updated_at();
create trigger review_history_updated_at before update on public.review_history
  for each row execute function public.set_updated_at();
create trigger push_subscriptions_updated_at before update on public.push_subscriptions
  for each row execute function public.set_updated_at();
create trigger notification_log_updated_at before update on public.notification_log
  for each row execute function public.set_updated_at();
create trigger api_rate_limits_updated_at before update on public.api_rate_limits
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 新規登録時に profiles と user_settings を自動作成
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id) values (new.id) on conflict (id) do nothing;
  insert into public.user_settings (user_id) values (new.id) on conflict (user_id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- RLS（本人のデータだけ読み書きできる）
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.user_settings enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.vocabulary_items enable row level security;
alter table public.review_history enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.notification_log enable row level security;
alter table public.api_rate_limits enable row level security;

-- profiles
create policy "profiles_select_own" on public.profiles
  for select to authenticated using ((select auth.uid()) = id);
create policy "profiles_update_own" on public.profiles
  for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

-- user_settings
create policy "settings_select_own" on public.user_settings
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "settings_insert_own" on public.user_settings
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "settings_update_own" on public.user_settings
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- conversations
create policy "conversations_select_own" on public.conversations
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "conversations_insert_own" on public.conversations
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "conversations_update_own" on public.conversations
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "conversations_delete_own" on public.conversations
  for delete to authenticated using ((select auth.uid()) = user_id);

-- messages（自分の会話にだけ追加できる）
create policy "messages_select_own" on public.messages
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "messages_insert_own" on public.messages
  for insert to authenticated with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.conversations c
      where c.id = conversation_id and c.user_id = (select auth.uid())
    )
  );
create policy "messages_delete_own" on public.messages
  for delete to authenticated using ((select auth.uid()) = user_id);

-- vocabulary_items
create policy "vocab_select_own" on public.vocabulary_items
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "vocab_insert_own" on public.vocabulary_items
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "vocab_update_own" on public.vocabulary_items
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "vocab_delete_own" on public.vocabulary_items
  for delete to authenticated using ((select auth.uid()) = user_id);

-- review_history（追加は apply_review 関数経由。閲覧は本人のみ）
create policy "review_select_own" on public.review_history
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "review_insert_own" on public.review_history
  for insert to authenticated with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.vocabulary_items v
      where v.id = vocabulary_item_id and v.user_id = (select auth.uid())
    )
  );

-- push_subscriptions
create policy "push_select_own" on public.push_subscriptions
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "push_insert_own" on public.push_subscriptions
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "push_update_own" on public.push_subscriptions
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "push_delete_own" on public.push_subscriptions
  for delete to authenticated using ((select auth.uid()) = user_id);

-- notification_log（書き込みはサーバーの通知処理のみ。本人は閲覧だけ）
create policy "notification_log_select_own" on public.notification_log
  for select to authenticated using ((select auth.uid()) = user_id);

-- api_rate_limits（check_rate_limit 関数経由のみ。直接の操作は不可）

-- ---------------------------------------------------------------------------
-- 復習結果の記録と次回日時の更新を 1 トランザクションで行う
--   - 同じ request_id の二重送信は 'duplicate_request' で拒否
--   - 別タブなどで先に復習済み（version 不一致）は 'version_conflict' で拒否
-- ---------------------------------------------------------------------------
create or replace function public.apply_review(
  p_item_id uuid,
  p_request_id uuid,
  p_rating smallint,
  p_expected_version integer,
  p_new_ease_factor numeric,
  p_new_interval_days integer,
  p_new_repetitions integer,
  p_new_due_at timestamptz
)
returns public.vocabulary_items
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_item public.vocabulary_items;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if p_rating < 1 or p_rating > 4 then
    raise exception 'invalid_rating' using errcode = '22023';
  end if;

  select * into v_item
  from public.vocabulary_items
  where id = p_item_id and user_id = v_uid
  for update;

  if not found then
    raise exception 'item_not_found' using errcode = 'P0002';
  end if;

  if exists (
    select 1 from public.review_history
    where user_id = v_uid and request_id = p_request_id
  ) then
    raise exception 'duplicate_request' using errcode = '23505';
  end if;

  if v_item.version <> p_expected_version then
    raise exception 'version_conflict' using errcode = '40001';
  end if;

  insert into public.review_history (
    user_id, vocabulary_item_id, rating, request_id,
    prev_ease_factor, new_ease_factor, prev_interval_days, new_interval_days, new_due_at
  ) values (
    v_uid, p_item_id, p_rating, p_request_id,
    v_item.ease_factor, p_new_ease_factor, v_item.interval_days, p_new_interval_days, p_new_due_at
  );

  update public.vocabulary_items
  set ease_factor = p_new_ease_factor,
      interval_days = p_new_interval_days,
      repetitions = p_new_repetitions,
      due_at = p_new_due_at,
      last_reviewed_at = now(),
      version = version + 1
  where id = p_item_id
  returning * into v_item;

  return v_item;
end;
$$;

revoke all on function public.apply_review(uuid, uuid, smallint, integer, numeric, integer, integer, timestamptz) from public;
grant execute on function public.apply_review(uuid, uuid, smallint, integer, numeric, integer, integer, timestamptz) to authenticated;

-- ---------------------------------------------------------------------------
-- 1分あたりの回数制限。上限内なら true を返して回数を加算する
-- ---------------------------------------------------------------------------
create or replace function public.check_rate_limit(p_bucket text, p_limit integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_window timestamptz := date_trunc('minute', now());
  v_count integer;
begin
  if v_uid is null then
    return false;
  end if;

  insert into public.api_rate_limits (user_id, bucket, window_start, request_count)
  values (v_uid, p_bucket, v_window, 1)
  on conflict (user_id, bucket, window_start)
  do update set request_count = public.api_rate_limits.request_count + 1
  returning request_count into v_count;

  -- 古い記録を掃除（自分の分だけ）
  delete from public.api_rate_limits
  where user_id = v_uid and window_start < v_window - interval '10 minutes';

  return v_count <= p_limit;
end;
$$;

revoke all on function public.check_rate_limit(text, integer) from public;
grant execute on function public.check_rate_limit(text, integer) to authenticated;
