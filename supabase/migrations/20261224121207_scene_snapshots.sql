create table public.scene_versions (
  project_id uuid references public.projects on delete cascade,
  revision integer check (revision > 0),
  saved_at timestamptz not null default now(),
  scene jsonb not null check (jsonb_typeof(scene) = 'object' and scene @> '{"schema":1}' and octet_length(scene::text) <= 65536),
  primary key (project_id, revision)
);
alter table public.scene_versions enable row level security;
revoke all on public.scene_versions from public, anon, authenticated;
grant select, insert(project_id,revision,scene) on public.scene_versions to authenticated;
create policy read_scenes on public.scene_versions for select to authenticated using (exists (select from public.projects p where p.id = project_id and p.owner_id = (select auth.uid())));
create policy add_scenes on public.scene_versions for insert to authenticated with check (exists (select from public.projects p where p.id = project_id and p.owner_id = (select auth.uid()) and not p.archived));
create function public.check_scene_revision() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.revision <> coalesce((select max(revision) from public.scene_versions where project_id = new.project_id),0) + 1 then
    raise exception 'Scene conflict' using errcode = '23505';
  end if;
  return new;
end;
$$;
revoke execute on function public.check_scene_revision() from public, anon, authenticated;
create trigger verify_scene before insert on public.scene_versions for each row execute function public.check_scene_revision();
