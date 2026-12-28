create table public.projects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 80),
  room text not null check (room in ('Salon','Chambre','Cuisine','Bureau','Salle à manger','Autre')),
  notes text not null default '' check (length(notes) <= 1500),
  archived boolean not null default false,
  revision integer not null default 1,
  updated_at timestamptz not null default now()
);
create index projects_owner_updated on public.projects(owner_id, updated_at desc);
create table public.project_versions (
  project_id uuid references public.projects on delete cascade,
  revision integer,
  saved_at timestamptz not null,
  title text not null, room text not null, notes text not null, archived boolean not null,
  primary key(project_id, revision)
);
alter table public.projects enable row level security;
alter table public.project_versions enable row level security;
revoke all on public.projects, public.project_versions from public, anon, authenticated;
grant select on public.projects, public.project_versions to authenticated;
grant insert(title,room,notes), update(title,room,notes,archived) on public.projects to authenticated;
create policy own_projects on public.projects for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy own_versions on public.project_versions for select to authenticated using (exists (select 1 from public.projects p where p.id = project_id));
create function public.version_project() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_when = 'BEFORE' then
    if old.archived and (new.archived or (new.title,new.room,new.notes) is distinct from (old.title,old.room,old.notes)) then
      raise exception 'Restore before editing';
    end if;
    new.updated_at := clock_timestamp();
    new.revision := old.revision + 1;
  else
    insert into public.project_versions values (new.id,new.revision,new.updated_at,new.title,new.room,new.notes,new.archived);
  end if;
  return new;
end;
$$;
revoke execute on function public.version_project() from public, anon, authenticated;
create trigger bump_revision before update on public.projects for each row execute function public.version_project();
create trigger record_version after insert or update on public.projects for each row execute function public.version_project();
insert into storage.buckets(id,name,public) values ('room-photos','room-photos',false);
