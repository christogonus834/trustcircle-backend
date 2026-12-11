-- Trust Circle: atomic payment decisions and server-time expiry.
-- Apply after 001_initial_schema.sql. All privileged calls are made by the Express service-role client.

create or replace function public.tc_recipient_approve_payment(p_assignment_id uuid, p_recipient_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a public.payment_assignments%rowtype; next_stage public.stages%rowtype; current_stage public.stages%rowtype;
begin
  select * into a from payment_assignments where id=p_assignment_id for update;
  if not found or a.recipient_id <> p_recipient_id then raise exception 'Incoming assignment not found'; end if;
  if a.status <> 'proof_submitted' then raise exception 'Payment is not awaiting recipient confirmation'; end if;
  update payment_assignments set status='verified', recipient_decided_at=now(), updated_at=now() where id=a.id;
  insert into payment_events(assignment_id,actor_id,event_type,from_status,to_status)
    values(a.id,p_recipient_id,'recipient_confirmed_receipt','proof_submitted','verified');
  -- Progress only the payer's current stage, and only after this assignment is recipient-verified.
  select s.* into current_stage from stages s where s.id=a.stage_id;
  if current_stage.id is not null then
    insert into member_stages(member_id,stage_id,status,started_at,completed_at)
      values(a.payer_id,current_stage.id,'completed',now(),now())
      on conflict(member_id,stage_id) do update set status='completed',completed_at=coalesce(member_stages.completed_at,now());
    select * into next_stage from stages where active=true and position>current_stage.position order by position limit 1;
    if next_stage.id is not null then
      update profiles set stage_id=next_stage.id,updated_at=now() where id=a.payer_id and stage_id=current_stage.id;
      insert into member_stages(member_id,stage_id,status,started_at)
        values(a.payer_id,next_stage.id,'in_progress',now()) on conflict(member_id,stage_id) do nothing;
    end if;
  end if;
  insert into notifications(user_id,title,message,category)
    values(a.payer_id,'Payment confirmed','The recipient confirmed receipt of your payment.','payment');
  return jsonb_build_object('ok',true,'assignment_id',a.id,'status','verified');
end; $$;

create or replace function public.tc_recipient_dispute_payment(p_assignment_id uuid,p_recipient_id uuid,p_reason text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare a public.payment_assignments%rowtype;
begin
 select * into a from payment_assignments where id=p_assignment_id for update;
 if not found or a.recipient_id<>p_recipient_id then raise exception 'Incoming assignment not found'; end if;
 if a.status<>'proof_submitted' then raise exception 'Payment is not awaiting recipient review'; end if;
 update payment_assignments set status='disputed',recipient_decided_at=now(),recipient_note=left(p_reason,500),updated_at=now() where id=a.id;
 insert into disputes(assignment_id,raised_by,reason) values(a.id,p_recipient_id,left(p_reason,500));
 insert into payment_events(assignment_id,actor_id,event_type,from_status,to_status,details)
 values(a.id,p_recipient_id,'recipient_disputed','proof_submitted','disputed',jsonb_build_object('reason',left(p_reason,500)));
 insert into notifications(user_id,title,message,category)
 values(a.payer_id,'Payment disputed','The recipient has disputed the submitted payment proof.','dispute');
 return jsonb_build_object('ok',true,'assignment_id',a.id,'status','disputed');
end; $$;

create or replace function public.tc_expire_payment_assignments()
returns integer language plpgsql security definer set search_path=public as $$
declare n integer;
begin
 with expired as (
   update payment_assignments set status='expired',expires_at=now(),updated_at=now()
   where status='awaiting_payment' and payment_deadline<=now()
   returning id,payer_id
 ), events as (
   insert into payment_events(assignment_id,actor_id,event_type,from_status,to_status)
   select id,null,'payment_expired','awaiting_payment','expired' from expired returning assignment_id
 ), suspended as (
   update profiles p set status='suspended',suspended_until=now()+make_interval(hours=>coalesce((select (value#>>'{}')::int from app_settings where key='cooldown_hours'),24)),updated_at=now()
   from expired e where p.id=e.payer_id and p.role='member'
   returning p.id,p.suspended_until
 )
 insert into notifications(user_id,title,message,category)
 select id,'Account temporarily suspended','Your payment deadline expired. Your account will be reactivated after the cooldown period.','account'
 from suspended;
 get diagnostics n=row_count;
 return n;
end; $$;

create or replace function public.tc_reactivate_expired_members()
returns integer language plpgsql security definer set search_path=public as $$
declare n integer;
begin
 update profiles set status='active',suspended_until=null,updated_at=now()
 where role='member' and status='suspended' and suspended_until is not null and suspended_until<=now()
 and not exists(select 1 from payment_assignments a where a.payer_id=profiles.id and a.status='awaiting_payment');
 get diagnostics n=row_count;
 return n;
end; $$;

revoke all on function public.tc_recipient_approve_payment(uuid,uuid) from public, anon, authenticated;
revoke all on function public.tc_recipient_dispute_payment(uuid,uuid,text) from public, anon, authenticated;
revoke all on function public.tc_expire_payment_assignments() from public, anon, authenticated;
revoke all on function public.tc_reactivate_expired_members() from public, anon, authenticated;
grant execute on function public.tc_recipient_approve_payment(uuid,uuid) to service_role;
grant execute on function public.tc_recipient_dispute_payment(uuid,uuid,text) to service_role;
grant execute on function public.tc_expire_payment_assignments() to service_role;
grant execute on function public.tc_reactivate_expired_members() to service_role;
