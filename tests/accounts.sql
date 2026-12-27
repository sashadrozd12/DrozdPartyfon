-- Run in a private administrative Postgres session after accounts.sql.
-- All fixture accounts, work and invitations are rolled back.
begin;
do $test$
declare
  admin_id uuid;
  directory jsonb;
  invite uuid;
  a jsonb;
  b jsonb;
  fixture jsonb := jsonb_build_object('id','test','confirmed',false,'earnings','','load','','setup','','ready','','start','','end','','warehouse','',
    'originalPlan',jsonb_build_object('load','','setup','','ready','','start','','end','','warehouse',''));
  credentials jsonb := jsonb_build_object('email',gen_random_uuid()::text||'@test.invalid','password',gen_random_uuid(),'name','Test');
  other jsonb := credentials||jsonb_build_object('email',gen_random_uuid()::text||'@test.invalid');
begin
  select uid into strict admin_id from partyfon_private.owner;
  perform set_config('request.jwt.claims',json_build_object('sub',gen_random_uuid())::text,true);
  set local role authenticated;
  begin
    perform public.partyfon_admin('list','{}');
    raise exception 'Unexpected access for unrelated account';
  exception when insufficient_privilege then null;
  end;
  reset role;
  perform set_config('request.jwt.claims',json_build_object('sub',admin_id)::text,true);
  set local role authenticated;
  directory:=public.partyfon_admin('invite','{}');
  select (x->>'token')::uuid into invite from jsonb_array_elements(directory->'invites') x
    where (x->>'created_at')::timestamptz=now() and x->>'token' is not null;
  set local role anon;
  assert not has_table_privilege('partyfon_accounts.jobs','SELECT');
  assert not has_function_privilege('public.partyfon_admin(text,jsonb)','EXECUTE');
  a:=public.partyfon_guest('register',credentials||jsonb_build_object('invite',invite));
  assert a?'token';
  assert public.partyfon_guest('register',other||jsonb_build_object('invite',invite))='"expired"';
  reset role;
  insert into partyfon_accounts.invites default values returning token into invite;
  set local role anon;
  b:=public.partyfon_guest('register',other||jsonb_build_object('invite',invite));
  assert b?'token' and a->>'id'<>b->>'id';
  perform public.partyfon_guest('save',a||jsonb_build_object('jobs',jsonb_build_array(fixture)));
  assert public.partyfon_guest('load',b||jsonb_build_object('id',a->>'id'))->'jobs'='[]'::jsonb;
  perform public.partyfon_guest('save',b||jsonb_build_object('jobs',jsonb_build_array(fixture)));
  perform public.partyfon_guest('save',a||jsonb_build_object('jobs',jsonb_build_array(fixture||'{"note":"new"}'::jsonb)));
  assert jsonb_array_length(public.partyfon_guest('load',a)#>'{jobs,0,history}')=1;
  assert public.partyfon_guest('load',b)#>>'{jobs,0,note}' is null;
  set local role authenticated;
  directory:=public.partyfon_admin('block',jsonb_build_object('id',a->>'id','blocked',true));
  assert not exists(select from jsonb_array_elements(directory->'members') x where x?'secret' or x?'jobs');
  perform public.partyfon_admin('edit',other||jsonb_build_object('id',b->>'id','password',gen_random_uuid()));
  set local role anon;
  assert public.partyfon_guest('check',a)='"denied"';
  assert public.partyfon_guest('load',b)='"denied"';
  assert public.partyfon_guest('login',other)='"invalid"';
  assert public.partyfon_guest('login',credentials)='"invalid"';
  set local role authenticated;
  perform public.partyfon_admin('block',jsonb_build_object('id',a->>'id','blocked',false));
  set local role anon;
  assert public.partyfon_guest('check',a)='"denied"';
  assert public.partyfon_guest('login',credentials)?'token';
  reset role;
end;
$test$;
rollback;
