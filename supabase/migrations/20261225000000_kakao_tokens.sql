-- KakaoTalk "send to me" logins for the daily reminder. Only the server (service-role key)
-- reads or writes this table: row-level security is on and there are no policies,
-- so the browser can never see the tokens.
create table public.kakao_tokens (
  user_id uuid primary key references auth.users(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  access_token text not null,
  refresh_token text not null,
  access_expires_at timestamptz not null,
  refresh_expires_at timestamptz,
  last_sent_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.kakao_tokens enable row level security;
revoke all on public.kakao_tokens from anon, authenticated;
