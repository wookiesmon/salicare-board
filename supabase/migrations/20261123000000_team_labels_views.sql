-- Team members (profiles + email invites), assignees, labels, and saved views.

-- Profiles: a display name and email for each signed-up user, readable by people
-- who share a workspace with them.
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  display_name text check (length(display_name) <= 80),
  created_at timestamptz not null default now()
);

create function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email) values (new.id, coalesce(new.email, ''))
    on conflict (id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.handle_new_user();

insert into public.profiles (id, email)
  select id, coalesce(email, '') from auth.users
  on conflict (id) do nothing;

create function private.shares_workspace(other uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.workspace_members a
    join public.workspace_members b on a.workspace_id = b.workspace_id
    where a.user_id = (select auth.uid()) and b.user_id = other
  );
$$;
revoke execute on function private.shares_workspace(uuid) from public, anon;
grant execute on function private.shares_workspace(uuid) to authenticated;

alter table public.profiles enable row level security;
create policy "see own and teammates' profiles" on public.profiles
  for select to authenticated using (id = (select auth.uid()) or private.shares_workspace(id));
create policy "edit own profile" on public.profiles
  for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- Invites: an owner invites an email; when that person signs in, they join.
create table public.workspace_invites (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  email text not null check (email = lower(email) and email like '%@%'),
  invited_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (workspace_id, email)
);
alter table public.workspace_invites enable row level security;
create policy "members see invites" on public.workspace_invites
  for select to authenticated using (private.is_member(workspace_id));
create policy "owners invite" on public.workspace_invites
  for insert to authenticated with check (private.is_owner(workspace_id));
create policy "owners cancel invites" on public.workspace_invites
  for delete to authenticated using (private.is_owner(workspace_id));

-- Called by the app after sign-in. Uses the verified email in the caller's login token.
create function public.accept_invites() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  my_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  joined integer;
begin
  if auth.uid() is null or my_email = '' then
    return 0;
  end if;
  insert into public.workspace_members (workspace_id, user_id, role)
    select workspace_id, auth.uid(), 'member' from public.workspace_invites where email = my_email
    on conflict do nothing;
  get diagnostics joined = row_count;
  delete from public.workspace_invites where email = my_email;
  return joined;
end $$;
revoke execute on function public.accept_invites() from public, anon;
grant execute on function public.accept_invites() to authenticated;

-- Owners can remove members other than themselves (existing policy covers delete);
-- members can leave on their own.
create policy "members leave" on public.workspace_members
  for delete to authenticated using (user_id = (select auth.uid()) and role <> 'owner');

-- Assignee on tasks. Must be a member of the task's workspace.
alter table public.tasks add column assignee_id uuid references auth.users(id) on delete set null;

create function private.check_assignee() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.assignee_id is not null and not exists (
    select 1 from public.workspace_members where workspace_id = new.workspace_id and user_id = new.assignee_id
  ) then
    raise exception 'The assignee is not a member of this workspace';
  end if;
  return new;
end $$;
create trigger tasks_check_assignee before insert or update of assignee_id on public.tasks
  for each row execute function private.check_assignee();

-- Labels, e.g. partner names.
create table public.labels (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null check (length(name) between 1 and 40),
  color text not null default 'teal'
    check (color in ('teal','blue','amber','red','violet','pink','green','slate')),
  created_at timestamptz not null default now(),
  unique (workspace_id, name)
);

create table public.task_labels (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  task_id uuid not null references public.tasks(id) on delete cascade,
  label_id uuid not null references public.labels(id) on delete cascade,
  primary key (task_id, label_id)
);
create index task_labels_label_idx on public.task_labels(label_id);
create index task_labels_workspace_idx on public.task_labels(workspace_id);

create function private.check_task_label() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from public.tasks where id = new.task_id and workspace_id = new.workspace_id)
     or not exists (select 1 from public.labels where id = new.label_id and workspace_id = new.workspace_id) then
    raise exception 'Task and label must be in the same workspace';
  end if;
  return new;
end $$;
create trigger task_labels_check before insert or update on public.task_labels
  for each row execute function private.check_task_label();

-- Saved views: a named set of List filters.
create table public.saved_views (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null check (length(name) between 1 and 60),
  filters jsonb not null default '{}'::jsonb,
  position integer not null default 0,
  created_at timestamptz not null default now()
);
create index saved_views_workspace_idx on public.saved_views(workspace_id);

alter table public.labels enable row level security;
alter table public.task_labels enable row level security;
alter table public.saved_views enable row level security;

create policy "members read labels" on public.labels for select to authenticated using (private.is_member(workspace_id));
create policy "members add labels" on public.labels for insert to authenticated with check (private.is_member(workspace_id));
create policy "members edit labels" on public.labels for update to authenticated using (private.is_member(workspace_id)) with check (private.is_member(workspace_id));
create policy "members delete labels" on public.labels for delete to authenticated using (private.is_member(workspace_id));

create policy "members read task labels" on public.task_labels for select to authenticated using (private.is_member(workspace_id));
create policy "members add task labels" on public.task_labels for insert to authenticated with check (private.is_member(workspace_id));
create policy "members delete task labels" on public.task_labels for delete to authenticated using (private.is_member(workspace_id));

create policy "members read views" on public.saved_views for select to authenticated using (private.is_member(workspace_id));
create policy "members add views" on public.saved_views for insert to authenticated with check (private.is_member(workspace_id));
create policy "members edit views" on public.saved_views for update to authenticated using (private.is_member(workspace_id)) with check (private.is_member(workspace_id));
create policy "members delete views" on public.saved_views for delete to authenticated using (private.is_member(workspace_id));
