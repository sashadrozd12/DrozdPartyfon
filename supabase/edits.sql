-- Upgrade existing Partyfon installations only. No table or policy changes.
do $upgrade$
begin
set local lock_timeout = '4s';
create or replace function partyfon_private.check_job_change() returns trigger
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
alter trigger partyfon_lock_confirmed on public.partyfon_jobs rename to partyfon_record_change;
end
$upgrade$;
