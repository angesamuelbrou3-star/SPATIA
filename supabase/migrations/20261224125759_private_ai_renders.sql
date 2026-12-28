create table public.ai_renders (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null,
  revision integer not null,
  brief_revision integer not null,
  photo text not null,
  style text not null check (style in ('linen','garden','clay')),
  model text not null,
  parameters jsonb not null,
  estimated_neurons numeric not null,
  created_at timestamptz not null default now(),
  state text not null default 'running' check (state in ('running','ready','failed')),
  duration_ms integer,
  failure text,
  foreign key (project_id,revision) references public.scene_versions on delete cascade,
  foreign key (project_id,brief_revision) references public.project_versions on delete cascade
);
create unique index ai_active_slot on public.ai_renders(project_id,revision,brief_revision,photo,style) where state <> 'failed';
create index ai_render_date on public.ai_renders(created_at);
alter table public.ai_renders enable row level security;
revoke all on public.ai_renders from public,anon,authenticated;
grant select on public.ai_renders to authenticated;
grant select,insert,update on public.ai_renders to service_role;
create policy read_own_renders on public.ai_renders for select to authenticated using (exists (select from public.projects p where p.id=project_id and p.owner_id=(select auth.uid())));
create function public.limit_ai_renders() returns trigger language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(37859, 1);
  if (select count(*) from public.ai_renders where created_at >= date_trunc('day', now(), 'UTC')) >= 24 then
    raise exception 'daily_limit';
  end if;
  if not exists (select from public.projects p where p.id=new.project_id and p.revision=new.brief_revision and not p.archived) then
    raise exception 'project_changed';
  end if;
  return new;
end;
$$;
revoke execute on function public.limit_ai_renders() from public,anon,authenticated;
create trigger limit_ai before insert on public.ai_renders for each row execute function public.limit_ai_renders();
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values ('ai-renders','ai-renders',false,8388608,array['image/png','image/jpeg','image/webp']);
create policy read_ai_images on storage.objects for select to authenticated using (bucket_id='ai-renders' and split_part(name,'/',1) in (select id::text from public.projects where owner_id=(select auth.uid())));
