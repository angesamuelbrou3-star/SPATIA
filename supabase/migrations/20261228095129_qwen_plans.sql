create table public.design_plans (
 id uuid primary key default gen_random_uuid(), project_id uuid not null references public.projects on delete cascade,
 created_at timestamptz not null default now(), model text not null, prompt text not null, photo text,
 state text not null default 'running' check(state in ('running','ready','failed')), result jsonb, usage jsonb, duration_ms integer
);
create index design_plans_project on public.design_plans(project_id,created_at desc);
alter table public.design_plans enable row level security;
revoke all on public.design_plans from public,anon,authenticated;
grant select on public.design_plans to authenticated;
grant select,insert,update on public.design_plans to service_role;
create policy own_plans on public.design_plans for select to authenticated using (exists(select from public.projects p where p.id=project_id and p.owner_id=(select auth.uid())));
create function public.limit_design_plans() returns trigger language plpgsql set search_path='' as $$
begin
 perform pg_advisory_xact_lock(37859,2);
 if (select count(*) from public.design_plans where created_at>=date_trunc('day',now(),'UTC'))>=6 or exists(select from public.design_plans where project_id=new.project_id and state='running' and created_at>now()-interval '2 minutes') then
  raise exception 'plan_limit';
 end if;
 return new;
end;
$$;
revoke execute on function public.limit_design_plans() from public,anon,authenticated;
create trigger limit_plans before insert on public.design_plans for each row execute function public.limit_design_plans();
