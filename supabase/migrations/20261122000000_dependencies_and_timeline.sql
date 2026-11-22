-- Task dependencies ("blocked by") with automatic forward rescheduling,
-- plus start dates for the timeline and a launch task that drives the countdown.

alter table public.tasks add column start_date date;
alter table public.tasks add constraint tasks_start_before_due check (start_date is null or start_date <= due);

alter table public.workspaces add column launch_task_id uuid references public.tasks(id) on delete set null;

create table public.task_dependencies (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  task_id uuid not null references public.tasks(id) on delete cascade,
  depends_on_id uuid not null references public.tasks(id) on delete cascade,
  lag_days integer not null default 0 check (lag_days between 0 and 365),
  created_at timestamptz not null default now(),
  primary key (task_id, depends_on_id),
  check (task_id <> depends_on_id)
);
create index task_dependencies_depends_on_idx on public.task_dependencies(depends_on_id);
create index task_dependencies_workspace_idx on public.task_dependencies(workspace_id);

-- Both tasks must be in the dependency's workspace, and the link must not create a loop.
create function private.check_task_dependency() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from public.tasks where id = new.task_id and workspace_id = new.workspace_id)
     or not exists (select 1 from public.tasks where id = new.depends_on_id and workspace_id = new.workspace_id) then
    raise exception 'Both tasks must be in the same workspace';
  end if;
  if exists (
    with recursive upstream(id) as (
      select depends_on_id from public.task_dependencies where task_id = new.depends_on_id
      union
      select d.depends_on_id from public.task_dependencies d join upstream u on d.task_id = u.id
    )
    select 1 from upstream where id = new.task_id
  ) then
    raise exception 'This link would create a loop';
  end if;
  return new;
end $$;
create trigger task_dependencies_check before insert or update on public.task_dependencies
  for each row execute function private.check_task_dependency();

-- A dependent task may start the day after its blocker is due (plus lag).
-- When a blocker's due date moves later, push dependents later by the same gap.
-- Their own updates fire this trigger again, so the whole chain moves.
create function private.push_dependents() returns trigger
language plpgsql set search_path = '' as $$
declare
  dep record;
  earliest date;
  current_start date;
  shift integer;
begin
  for dep in
    select t.id, t.start_date, t.due, d.lag_days
    from public.task_dependencies d
    join public.tasks t on t.id = d.task_id
    where d.depends_on_id = new.id and t.status <> 'done'
  loop
    earliest := new.due + 1 + dep.lag_days;
    current_start := coalesce(dep.start_date, dep.due);
    if current_start < earliest then
      shift := earliest - current_start;
      update public.tasks
        set start_date = case when start_date is null then null else start_date + shift end,
            due = due + shift
        where id = dep.id;
    end if;
  end loop;
  return new;
end $$;
create trigger tasks_push_dependents after update of due on public.tasks
  for each row when (new.due > old.due) execute function private.push_dependents();

-- Adding a link to a blocker that already ends later also pushes the dependent.
create function private.push_on_new_dependency() returns trigger
language plpgsql set search_path = '' as $$
declare
  blocker_due date;
  t record;
  shift integer;
begin
  select due into blocker_due from public.tasks where id = new.depends_on_id;
  select id, start_date, due, status into t from public.tasks where id = new.task_id;
  if t.status <> 'done' and coalesce(t.start_date, t.due) < blocker_due + 1 + new.lag_days then
    shift := blocker_due + 1 + new.lag_days - coalesce(t.start_date, t.due);
    update public.tasks
      set start_date = case when start_date is null then null else start_date + shift end,
          due = due + shift
      where id = t.id;
  end if;
  return new;
end $$;
create trigger task_dependencies_push after insert on public.task_dependencies
  for each row execute function private.push_on_new_dependency();

-- The launch task's due date is the workspace launch date. Runs as definer so a
-- non-owner member moving the chain still updates the countdown.
create function private.sync_launch_date() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.workspaces set launch_date = new.due
    where launch_task_id = new.id and launch_date <> new.due;
  return new;
end $$;
create trigger tasks_sync_launch_date after update of due on public.tasks
  for each row execute function private.sync_launch_date();

alter table public.task_dependencies enable row level security;

create policy "members read dependencies" on public.task_dependencies
  for select to authenticated using (private.is_member(workspace_id));
create policy "members add dependencies" on public.task_dependencies
  for insert to authenticated with check (private.is_member(workspace_id));
create policy "members edit dependencies" on public.task_dependencies
  for update to authenticated using (private.is_member(workspace_id)) with check (private.is_member(workspace_id));
create policy "members delete dependencies" on public.task_dependencies
  for delete to authenticated using (private.is_member(workspace_id));
