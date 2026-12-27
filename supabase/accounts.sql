-- Apply once after partyfon.sql. No changes to the owner's records or shared Auth.
begin;
create schema partyfon_accounts;
revoke all on schema partyfon_accounts from public, anon, authenticated;
grant usage on schema partyfon_accounts to anon, authenticated;

create table partyfon_accounts.members(
  id uuid primary key default gen_random_uuid(),
  email text unique not null,
  name text not null check(length(name) between 1 and 100),
  secret text not null,
  created_at timestamptz not null default now(),
  blocked boolean not null default false
);
create table partyfon_accounts.sessions(
  fingerprint bytea primary key,
  member_id uuid not null references partyfon_accounts.members,
  expires_at timestamptz not null
);
create index on partyfon_accounts.sessions(member_id);
create table partyfon_accounts.invites(
  id uuid primary key default gen_random_uuid(),
  token uuid unique default gen_random_uuid(),
  created_at timestamptz not null default now(),
  used_by uuid unique references partyfon_accounts.members,
  revoked boolean not null default false
);
create table partyfon_accounts.attempts(
  bucket int primary key,
  since timestamptz not null,
  hits int not null
);
create table partyfon_accounts.jobs(
  like public.partyfon_jobs including constraints,
  primary key(owner_id,id),
  foreign key(owner_id) references partyfon_accounts.members
);
create trigger partyfon_initial_plan after insert on partyfon_accounts.jobs
  for each row execute function partyfon_private.check_job_change();
create trigger partyfon_record_change before update on partyfon_accounts.jobs
  for each row execute function partyfon_private.check_job_change();
revoke all on all tables in schema partyfon_accounts from public, anon, authenticated;
alter table partyfon_accounts.members enable row level security;
alter table partyfon_accounts.sessions enable row level security;
alter table partyfon_accounts.invites enable row level security;
alter table partyfon_accounts.attempts enable row level security;
alter table partyfon_accounts.jobs enable row level security;

-- Guest RPCs do not mint shared Supabase Auth identities. Never accept a member
-- or owner ID from the caller to identify whose jobs are being read or written.
create function partyfon_accounts.guest(op text, args jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  m partyfon_accounts.members;
  address text:=lower(btrim(args->>'email'));
  pass text:=args->>'password';
  display text:=btrim(args->>'name');
  invitation uuid;
  ticket text;
  signature bytea;
  attempts_count int;
  result jsonb;
begin
  if op in ('register','login') then
    if address is null or length(address)>254 or address !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'
      or pass is null or length(pass)<8 or octet_length(pass)>72 then return '"invalid"'::jsonb; end if;
    if op='register' then
      if display is null or length(display) not between 1 and 100 then return '"invalid"'::jsonb; end if;
      select id into invitation from partyfon_accounts.invites
        where token=(args->>'invite')::uuid and not revoked and used_by is null for update;
      if invitation is null then return '"expired"'::jsonb; end if;
      insert into partyfon_accounts.members(email,name,secret)
        values(address,display,extensions.crypt(pass,extensions.gen_salt('bf',11)))
        on conflict(email) do nothing returning * into m;
      if m.id is null then return '"taken"'::jsonb; end if;
      update partyfon_accounts.invites set used_by=m.id,token=null where id=invitation;
    else
      -- Fixed bucket count limits storage even for many unknown addresses.
      insert into partyfon_accounts.attempts as t values(hashtext(address)&65535,now(),1)
        on conflict(bucket) do update set
          since=case when t.since<now()-interval '1 minute' then now() else t.since end,
          hits=case when t.since<now()-interval '1 minute' then 1 else t.hits+1 end
        returning hits into attempts_count;
      if attempts_count>10 then return '"limit"'::jsonb; end if;
      select * into m from partyfon_accounts.members where email=address for update;
      if m.id is null or m.blocked or extensions.crypt(pass,m.secret) is distinct from m.secret
        then return '"invalid"'::jsonb; end if;
    end if;
    ticket:=encode(extensions.gen_random_bytes(32),'hex');
    delete from partyfon_accounts.sessions where expires_at<=now();
    insert into partyfon_accounts.sessions values(extensions.digest(ticket,'sha256'),m.id,now()+interval '30 days');
    return jsonb_build_object('token',ticket,'id',m.id);
  end if;
  signature:=extensions.digest(args->>'token','sha256');
  if op='logout' then
    delete from partyfon_accounts.sessions where fingerprint=signature;
    return 'true'::jsonb;
  end if;
  select u.* into m from partyfon_accounts.members u join partyfon_accounts.sessions s on s.member_id=u.id
    where s.fingerprint=signature and s.expires_at>now() and not u.blocked for share of u;
  if m.id is null then return '"denied"'::jsonb; end if;
  if op='check' then return to_jsonb(m.id); end if;
  if op='load' then
    update partyfon_accounts.sessions set expires_at=now()+interval '30 days'
      where fingerprint=signature and expires_at<now()+interval '29 days';
    select coalesce(jsonb_agg(payload order by id),'[]') into result from partyfon_accounts.jobs where owner_id=m.id;
    return jsonb_build_object('id',m.id,'jobs',result);
  end if;
  if op='save' then
    with saved as (
      insert into partyfon_accounts.jobs(id,owner_id,payload)
        select item->>'id',m.id,item from jsonb_array_elements(args->'jobs') item
        on conflict(owner_id,id) do update set payload=excluded.payload returning payload
    ) select jsonb_agg(payload) into result from saved;
    return result;
  end if;
  return '"invalid"'::jsonb;
end;
$$;
revoke all on function partyfon_accounts.guest(text,jsonb) from public,anon,authenticated;
grant execute on function partyfon_accounts.guest(text,jsonb) to anon;

create function public.partyfon_guest(op text,args jsonb) returns jsonb
language sql security invoker set search_path='' as $$
  select partyfon_accounts.guest(op,args);
$$;
revoke all on function public.partyfon_guest(text,jsonb) from public,anon,authenticated;
grant execute on function public.partyfon_guest(text,jsonb) to anon;
-- Owner management exposes only profile and invitation fields.
create function partyfon_accounts.manage(op text,args jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  target uuid;
  pass text:=nullif(args->>'password','');
  address text:=lower(btrim(args->>'email'));
  display text:=btrim(args->>'name');
begin
  if auth.uid() is null or not public.partyfon_is_owner() then
    raise exception 'Access denied' using errcode='42501';
  end if;
  target:=(args->>'id')::uuid;
  case op
    when 'invite' then insert into partyfon_accounts.invites default values;
    when 'revoke' then
      update partyfon_accounts.invites set token=null,revoked=true where id=target and used_by is null;
    when 'edit' then
      if address is null or length(address)>254 or address !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'
        or display is null or length(display) not between 1 and 100
        or (pass is not null and (length(pass)<8 or octet_length(pass)>72)) then
          raise exception 'Invalid profile' using errcode='22023';
      end if;
      update partyfon_accounts.members set name=display,email=address,
        secret=case when pass is null then secret else extensions.crypt(pass,extensions.gen_salt('bf',11)) end
        where id=target;
      if pass is not null then delete from partyfon_accounts.sessions where member_id=target; end if;
    when 'block' then
      update partyfon_accounts.members set blocked=(args->>'blocked')::boolean where id=target;
      if (args->>'blocked')::boolean then delete from partyfon_accounts.sessions where member_id=target; end if;
    when 'list' then null;
    else raise exception 'Unknown operation';
  end case;
  return jsonb_build_object(
    'members',coalesce((select jsonb_agg(m order by created_at desc) from
      (select id,email,name,blocked,created_at from partyfon_accounts.members) m),'[]'),
    'invites',coalesce((select jsonb_agg(i order by created_at desc) from partyfon_accounts.invites i),'[]')
  );
end;
$$;
revoke all on function partyfon_accounts.manage(text,jsonb) from public,anon,authenticated;
grant execute on function partyfon_accounts.manage(text,jsonb) to authenticated;
create function public.partyfon_admin(op text,args jsonb) returns jsonb
language sql security invoker set search_path='' as $$
  select partyfon_accounts.manage(op,args);
$$;
revoke all on function public.partyfon_admin(text,jsonb) from public,anon,authenticated;
grant execute on function public.partyfon_admin(text,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
