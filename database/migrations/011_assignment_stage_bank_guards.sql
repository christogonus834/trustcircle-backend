-- Trust Circle migration 011: validate manual assignments against the payer's current stage.
-- This closes a workflow gap where assignments created without stage_id could be verified
-- without progressing the payer, and prevents assigning funds to a recipient without bank details.

create or replace function public.tc_create_manual_assignment(
  p_actor_id uuid,
  p_payer_id uuid,
  p_recipient_id uuid,
  p_amount numeric,
  p_stage_id uuid default null
) returns public.payment_assignments
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_actor public.profiles%rowtype;
  v_payer public.profiles%rowtype;
  v_recipient public.profiles%rowtype;
  v_stage public.stages%rowtype;
  v_created public.payment_assignments%rowtype;
  v_payment_hours integer;
begin
  if auth.role() <> 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;
  if p_payer_id = p_recipient_id then
    raise exception 'Payer and recipient must be different members';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'A positive assignment amount is required';
  end if;

  select * into v_actor from public.profiles where id = p_actor_id for share;
  if not found or v_actor.status <> 'active' or v_actor.role not in ('admin','superadmin') then
    raise exception 'Only an active administrator may create assignments' using errcode = '42501';
  end if;

  select * into v_payer from public.profiles where id = p_payer_id and role = 'member' for update;
  if not found then raise exception 'Payer member not found' using errcode = 'P0002'; end if;
  select * into v_recipient from public.profiles where id = p_recipient_id and role = 'member' for share;
  if not found then raise exception 'Recipient member not found' using errcode = 'P0002'; end if;

  if v_payer.status <> 'active' or (v_payer.suspended_until is not null and v_payer.suspended_until > now()) then
    raise exception 'Payer is not eligible for an assignment';
  end if;
  if v_recipient.status <> 'active' then raise exception 'Recipient account is not active'; end if;
  if v_recipient.bank_name is null or v_recipient.bank_account_name is null or v_recipient.bank_account_number is null then
    raise exception 'Recipient bank details must be completed before assignment';
  end if;
  if exists (
    select 1 from public.payment_assignments
    where payer_id = p_payer_id and status in ('awaiting_payment','proof_submitted')
  ) then
    raise exception 'Payer already has an active assignment' using errcode = '23505';
  end if;

  if v_payer.stage_id is null then raise exception 'Payer has no current stage configured'; end if;
  if p_stage_id is not null and p_stage_id <> v_payer.stage_id then
    raise exception 'Assignment stage must match the payer current stage';
  end if;
  select * into v_stage from public.stages where id = v_payer.stage_id and active = true for share;
  if not found then raise exception 'Payer current stage is not active'; end if;
  if round(p_amount, 2) <> round(v_stage.package_amount, 2) then
    raise exception 'Assignment amount must match the payer current stage package amount';
  end if;

  v_payment_hours := coalesce(
    (select (value #>> '{}')::integer from public.app_settings where key = 'payment_window_hours'),
    24
  );
  if v_payment_hours < 1 or v_payment_hours > 168 then
    raise exception 'Configured payment window is invalid';
  end if;

  insert into public.payment_assignments(
    payer_id, recipient_id, amount, stage_id, payment_deadline, created_by
  ) values (
    p_payer_id, p_recipient_id, v_stage.package_amount, v_stage.id,
    now() + make_interval(hours => v_payment_hours), p_actor_id
  ) returning * into v_created;

  insert into public.payment_events(assignment_id, actor_id, event_type, to_status, details)
  values (
    v_created.id, p_actor_id, 'manual_assignment_created', 'awaiting_payment',
    jsonb_build_object('payment_window_hours', v_payment_hours, 'stage_id', v_stage.id)
  );
  insert into public.notifications(user_id, title, message, category)
  values (
    p_payer_id, 'New payment assignment',
    'You have been assigned a direct payment. Review the recipient instructions and deadline.',
    'payment'
  );
  return v_created;
end;
$$;

revoke all on function public.tc_create_manual_assignment(uuid, uuid, uuid, numeric, uuid)
  from public, anon, authenticated;
grant execute on function public.tc_create_manual_assignment(uuid, uuid, uuid, numeric, uuid)
  to service_role;
