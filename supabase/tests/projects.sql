begin;
set local statement_timeout='5s';
insert into auth.users(id) values ('00000000-1111-4111-8111-111111111111'), ('00000000-2222-4222-8222-222222222222');
set local role authenticated;
set local request.jwt.claim.sub='00000000-1111-4111-8111-111111111111';
insert into public.projects(title,room) values ('Test','Salon');
update public.projects set archived=true where revision=1;
update public.projects set archived=false where revision=2;
do $$ begin
  if (select count(*) from public.project_versions) <> 3 then raise exception 'history'; end if;
  update public.projects set notes='stale' where revision=1;
  if found then raise exception 'conflict'; end if;
end $$;
set local request.jwt.claim.sub='00000000-2222-4222-8222-222222222222';
do $$ begin
  if exists(select from public.projects) or exists(select from public.project_versions) then raise exception 'isolation'; end if;
  update public.projects set title='interdit';
  if found then raise exception 'update'; end if;
end $$;
select 'ok' as isolation;
rollback;
