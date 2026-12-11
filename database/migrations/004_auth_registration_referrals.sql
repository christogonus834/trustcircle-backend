-- Trust Circle: safe public member registration and referral attribution.
-- Public signup metadata is untrusted: role/status/stage are always assigned here.

create or replace function public.tc_handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_name text;
  v_phone text;
  v_referral_code text;
  v_referrer_id uuid;
  v_first_stage_id uuid;
begin
  v_name := nullif(btrim(coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', '')), '');
  if v_name is null or char_length(v_name) < 2 or char_length(v_name) > 100 then
    raise exception 'A valid full name is required for registration.';
  end if;

  v_phone := nullif(btrim(coalesce(new.raw_user_meta_data->>'phone', '')), '');
  if v_phone is not null and (char_length(v_phone) < 7 or char_length(v_phone) > 20) then
    raise exception 'A valid phone number is required.';
  end if;

  v_referral_code := nullif(upper(btrim(coalesce(new.raw_user_meta_data->>'referral_code', ''))), '');
  if v_referral_code is not null then
    select id into v_referrer_id
    from public.profiles
    where referral_code = v_referral_code and status = 'active' and role = 'member';
    if v_referrer_id is null then
      raise exception 'The referral code is invalid or unavailable.';
    end if;
  end if;

  select id into v_first_stage_id
  from public.stages
  where active = true
  order by position asc
  limit 1;

  if v_first_stage_id is null then
    raise exception 'Registration is temporarily unavailable because no active stage is configured.';
  end if;

  insert into public.profiles(id, full_name, phone, role, status, stage_id, referred_by)
  values (new.id, v_name, v_phone, 'member', 'active', v_first_stage_id, v_referrer_id);

  insert into public.member_stages(member_id, stage_id, status, started_at)
  values (new.id, v_first_stage_id, 'in_progress', now());

  if v_referrer_id is not null then
    insert into public.notifications(user_id, title, message, category)
    values (v_referrer_id, 'New team member', v_name || ' joined using your referral code.', 'team');
  end if;

  return new;
end;
$$;

revoke all on function public.tc_handle_new_auth_user() from public, anon, authenticated;
drop trigger if exists on_auth_user_created_trust_circle on auth.users;
create trigger on_auth_user_created_trust_circle
after insert on auth.users
for each row execute function public.tc_handle_new_auth_user();

-- Keep signup metadata from being mistaken for privileged account attributes.
comment on function public.tc_handle_new_auth_user() is
'Creates a member-only profile and first stage for Supabase Auth signups; ignores client-supplied role/status/stage.';
