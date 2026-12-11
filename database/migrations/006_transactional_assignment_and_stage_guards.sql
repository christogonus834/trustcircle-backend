-- Trust Circle migration 006
-- Make assignment creation database-authoritative and tighten stage progression.

create or replace function public.tc_create_manual_assignment(
  p_actor_id uuid,
  p_payer_id uuid,
  p_recipient_id uuid,
  p_amount numeric,
  p_stage_id uuid default null
) returns public.payment_assignments
language plpgsql security definer set search_path = public as $$
declare
  actor public.profiles%rowtype;
  payer public.profiles%rowtype;
  recipient public.profiles%rowtype;
  created public.payment_assignments%rowtype;
  payment_hours integer;
begin
  if p_payer_id = p_recipient_id then raise exception 'Payer and recipient must be different members'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'A positive assignment amount is required'; end if;

  select * into actor from profiles where id=p_actor_id for share;
  if not found or actor.status <> 'active' or actor.role not in ('admin','superadmin') then
    raise exception 'Only an active administrator may create assignments' using errcode='42501';
  end if;
  select * into payer from profiles where id=p_payer_id and role='member' for update;
  if not found then raise exception 'Payer member not found' using errcode='P0002'; end if;
  select * into recipient from profiles where id=p_recipient_id and role='member' for share;
  if not found then raise exception 'Recipient member not found' using errcode='P0002'; end if;
  if payer.status <> 'active' or (payer.suspended_until is not null and payer.suspended_until > now()) then
    raise exception 'Payer is not eligible for an assignment';
  end if;
  if recipient.status <> 'active' then raise exception 'Recipient account is not active'; end if;
  if exists(select 1 from payment_assignments where payer_id=p_payer_id and status in ('awaiting_payment','proof_submitted')) then
    raise exception 'Payer already has an active assignment' using errcode='23505';
  end if;
  payment_hours := coalesce((select (value #>> '{}')::integer from app_settings where key='payment_window_hours'),24);
  if payment_hours < 1 or payment_hours > 168 then raise exception 'Configured payment window is invalid'; end if;

  insert into payment_assignments(payer_id,recipient_id,amount,stage_id,payment_deadline,created_by)
  values(p_payer_id,p_recipient_id,p_amount,p_stage_id,now()+make_interval(hours=>payment_hours),p_actor_id)
  returning * into created;

  insert into payment_events(assignment_id,actor_id,event_type,to_status,details)
  values(created.id,p_actor_id,'manual_assignment_created','awaiting_payment',jsonb_build_object('payment_window_hours',payment_hours));
  insert into notifications(user_id,title,message,category)
  values(p_payer_id,'New payment assignment','You have been assigned a direct payment. Review the recipient instructions and deadline.','payment');
  return created;
end; $$;

create or replace function public.tc_recipient_approve_payment(p_assignment_id uuid, p_recipient_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  a public.payment_assignments%rowtype;
  payer public.profiles%rowtype;
  current_stage public.stages%rowtype;
  next_stage public.stages%rowtype;
begin
  select * into a from payment_assignments where id=p_assignment_id for update;
  if not found or a.recipient_id <> p_recipient_id then raise exception 'Incoming assignment not found'; end if;
  if a.status <> 'proof_submitted' then raise exception 'Payment is not awaiting recipient confirmation'; end if;

  update payment_assignments set status='verified',recipient_decided_at=now(),updated_at=now() where id=a.id;
  insert into payment_events(assignment_id,actor_id,event_type,from_status,to_status)
  values(a.id,p_recipient_id,'recipient_confirmed_receipt','proof_submitted','verified');

  -- A stage can advance only when it is still the payer's current stage.
  -- Historical or mismatched stage IDs never move a member backwards or skip stages.
  if a.stage_id is not null then
    select * into payer from profiles where id=a.payer_id for update;
    select * into current_stage from stages where id=a.stage_id and active=true;
    if found and payer.stage_id=current_stage.id then
      update member_stages set status='completed',completed_at=coalesce(completed_at,now())
      where member_id=a.payer_id and stage_id=current_stage.id and status='in_progress';
      if not found then
        insert into member_stages(member_id,stage_id,status,started_at,completed_at)
        values(a.payer_id,current_stage.id,'completed',now(),now())
        on conflict(member_id,stage_id) do nothing;
      end if;
      select * into next_stage from stages where active=true and position>current_stage.position order by position limit 1;
      if next_stage.id is not null then
        update profiles set stage_id=next_stage.id,updated_at=now() where id=a.payer_id and stage_id=current_stage.id;
        insert into member_stages(member_id,stage_id,status,started_at)
        values(a.payer_id,next_stage.id,'in_progress',now()) on conflict(member_id,stage_id) do nothing;
      end if;
    end if;
  end if;

  insert into notifications(user_id,title,message,category)
  values(a.payer_id,'Payment confirmed','The recipient confirmed receipt of your payment.','payment');
  return jsonb_build_object('ok',true,'assignment_id',a.id,'status','verified');
end; $$;

revoke all on function public.tc_create_manual_assignment(uuid,uuid,uuid,numeric,uuid) from public,anon,authenticated;
grant execute on function public.tc_create_manual_assignment(uuid,uuid,uuid,numeric,uuid) to service_role;
revoke all on function public.tc_recipient_approve_payment(uuid,uuid) from public,anon,authenticated;
grant execute on function public.tc_recipient_approve_payment(uuid,uuid) to service_role;
