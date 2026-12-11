-- Trust Circle migration 012: serialize privileged-account status changes.
-- The advisory transaction lock prevents concurrent Super Admin status changes from
-- deadlocking or racing the last-active-Super-Admin invariant.

create or replace function public.tc_set_admin_status(
  p_actor_id uuid,
  p_target_id uuid,
  p_status public.account_status
)
returns table(id uuid, full_name text, role public.app_role, status public.account_status)
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_actor_role public.app_role;
  v_actor_status public.account_status;
  v_target_role public.app_role;
  v_active_superadmins integer;
begin
  perform pg_advisory_xact_lock(hashtext('trust_circle_admin_governance')::bigint);

  if p_actor_id = p_target_id then
    raise exception 'You cannot change your own administrator status.' using errcode = 'P0001';
  end if;

  select role, status into v_actor_role, v_actor_status
  from public.profiles where profiles.id = p_actor_id for update;
  if v_actor_role is distinct from 'superadmin'::public.app_role
     or v_actor_status is distinct from 'active'::public.account_status then
    raise exception 'Only an active Super Admin may manage administrator accounts.' using errcode = '42501';
  end if;

  select role into v_target_role
  from public.profiles
  where profiles.id = p_target_id and role in ('admin','superadmin')
  for update;
  if v_target_role is null then
    raise exception 'Administrator account not found.' using errcode = 'P0002';
  end if;

  if v_target_role = 'superadmin' and p_status <> 'active' then
    select count(*) into v_active_superadmins
    from public.profiles
    where role = 'superadmin' and status = 'active';
    if v_active_superadmins <= 1 then
      raise exception 'The last active Super Admin cannot be deactivated.' using errcode = 'P0001';
    end if;
  end if;

  return query
  update public.profiles
  set status = p_status, updated_at = now()
  where profiles.id = p_target_id
  returning profiles.id, profiles.full_name, profiles.role, profiles.status;
end;
$$;

revoke all on function public.tc_set_admin_status(uuid, uuid, public.account_status)
  from public, anon, authenticated;
grant execute on function public.tc_set_admin_status(uuid, uuid, public.account_status)
  to service_role;
