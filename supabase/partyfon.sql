-- One-time migration. In a private administrative session, set partyfon.owner_uid
-- to the existing owner's auth.users UUID before running this file in that session.
-- Missing settings, unknown users or name collisions abort the whole transaction.
begin;

create schema partyfon_private;
revoke all on schema partyfon_private from public, anon, authenticated;

create table partyfon_private.owner (
  singleton boolean primary key default true check (singleton),
  uid uuid not null references auth.users(id)
);
revoke all on partyfon_private.owner from public, anon, authenticated;
insert into partyfon_private.owner(uid) values (current_setting('partyfon.owner_uid')::uuid);

create function public.partyfon_is_owner() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from partyfon_private.owner where uid = (select auth.uid()));
$$;
revoke all on function public.partyfon_is_owner() from public, anon, authenticated;
grant execute on function public.partyfon_is_owner() to authenticated;

create table public.partyfon_jobs (
  id text primary key check (id <> ''),
  owner_id uuid not null default auth.uid() references auth.users(id),
  payload jsonb not null,
  constraint partyfon_job_document check (
    jsonb_typeof(payload) = 'object'
    and payload ? 'id' and payload->'id' = to_jsonb(id)
    and payload ? 'confirmed' and jsonb_typeof(payload->'confirmed') = 'boolean'
    and payload ? 'earnings' and jsonb_typeof(payload->'earnings') = 'string'
    and (not (payload ? 'previousEarnings') or jsonb_typeof(payload->'previousEarnings') = 'string')
    and (not (payload ? 'paidOn') or payload->'confirmed' = 'true'::jsonb)
  )
);
alter table public.partyfon_jobs enable row level security;
revoke all on public.partyfon_jobs from public, anon, authenticated;
grant select, insert, update on public.partyfon_jobs to authenticated;

create policy partyfon_owner_only on public.partyfon_jobs for all to authenticated
  using ((select public.partyfon_is_owner()) and owner_id = (select auth.uid()))
  with check ((select public.partyfon_is_owner()) and owner_id = (select auth.uid()));

create function partyfon_private.check_job_change() returns trigger
language plpgsql set search_path = ''
as $$
declare
  source jsonb;
  expected_plan jsonb;
  expected_previous jsonb;
  changes jsonb;
  internal constant text[] := array['history','previousEarnings','paymentChange','originalPlan'];
begin
  if tg_op = 'INSERT' then
    if new.payload ? 'history' then
      raise exception 'New jobs cannot supply history';
    end if;
    source := new.payload;
  else
    if old.id <> new.id or old.owner_id <> new.owner_id then
      raise exception 'Immutable work identity';
    end if;
    if old.payload->'history' is distinct from new.payload->'history' then
      raise exception 'Stale job history' using errcode = '40001';
    end if;
    select jsonb_object_agg(k, jsonb_build_array(old.payload->k, new.payload->k))
      into changes
      from jsonb_object_keys((old.payload || new.payload) - internal) as fields(k)
      where old.payload->k is distinct from new.payload->k;
    if changes is not null then
      new.payload := jsonb_set(new.payload, '{history}',
        coalesce(old.payload->'history','[]'::jsonb) || jsonb_build_array(jsonb_build_object(
          'at', to_char(statement_timestamp() at time zone 'Europe/Minsk','YYYY-MM-DD"T"HH24:MI'),
          'changes', changes)));
    end if;
    source := old.payload;
    expected_plan := old.payload->'originalPlan';
    expected_previous := case
      when old.payload->'earnings' is distinct from new.payload->'earnings' then old.payload->'earnings'
      else old.payload->'previousEarnings' end;
  end if;
  if new.payload->'previousEarnings' is distinct from expected_previous then
    raise exception 'Previous earnings do not match';
  end if;
  if expected_plan is null then
    -- For older rows, capture the six values from BEFORE the first edit.
    select jsonb_object_agg(k, source->k) into expected_plan
    from unnest(array['load','setup','ready','start','end','warehouse']) as marks(k);
    if tg_op = 'UPDATE' and not (new.payload ? 'originalPlan') and new.payload @> expected_plan then
      return new;
    end if;
  end if;
  if new.payload->'originalPlan' is distinct from expected_plan then
    raise exception 'Original schedule is immutable';
  end if;
  return new;
end;
$$;
revoke all on function partyfon_private.check_job_change() from public, anon, authenticated;
-- AFTER INSERT checks new jobs only. BEFORE INSERT would also run on an upsert
-- that edits a schedule while retaining the original snapshot.
create trigger partyfon_initial_plan after insert on public.partyfon_jobs
  for each row execute function partyfon_private.check_job_change();
create trigger partyfon_record_change before update on public.partyfon_jobs
  for each row execute function partyfon_private.check_job_change();

commit;
