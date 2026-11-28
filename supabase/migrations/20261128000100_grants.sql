-- テーブルの権限（新しい Supabase プロジェクトでは自動で付与されないため明示する）
-- 実際にどの行を読み書きできるかは RLS で本人の分だけに制限される

grant usage on schema public to authenticated, service_role;

-- ログインした利用者（authenticated）: 必要な操作だけ
grant select, update on public.profiles to authenticated;
grant select, insert, update on public.user_settings to authenticated;
grant select, insert, update, delete on public.conversations to authenticated;
grant select, insert, delete on public.messages to authenticated;
grant select, insert, update, delete on public.vocabulary_items to authenticated;
-- review_history への追加は apply_review 関数（呼び出した本人の権限で動く）から行う
grant select, insert on public.review_history to authenticated;
grant select, insert, update, delete on public.push_subscriptions to authenticated;
grant select on public.notification_log to authenticated;
-- api_rate_limits は check_rate_limit 関数（security definer）からのみ操作。利用者には権限を付けない

-- サーバーの通知処理（service_role）: すべて
grant all on all tables in schema public to service_role;

-- 未ログイン（anon）には何も許可しない
revoke all on all tables in schema public from anon;
