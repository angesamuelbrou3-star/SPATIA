alter table public.ai_renders drop constraint ai_renders_style_check,
  add constraint ai_renders_style_check check (style in ('linen','garden','clay','scene'));

-- Keep finished versions for comparison; only one active job per source.
create unique index ai_running_scene on public.ai_renders(project_id,revision,brief_revision,photo)
  where state = 'running' and style = 'scene';
drop index public.ai_active_slot;
create unique index ai_active_slot on public.ai_renders(project_id,revision,brief_revision,photo,style)
  where state <> 'failed' and style <> 'scene';
