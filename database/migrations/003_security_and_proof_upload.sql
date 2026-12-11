-- Trust Circle migration 003: concurrency guards, restricted profile writes and atomic proof submission.
-- Apply after 001 and 002. This migration is additive and safe to re-run.

-- Prevent simultaneous active assignments for the same payer, even if two admins click at once.
create unique index if not exists one_active_assignment_per_payer
  on public.payment_assignments(payer_id)
  where status in ('awaiting_payment','proof_submitted');

create index if not exists proofs_assignment_created_idx
  on public.payment_proofs(assignment_id, created_at desc);
create index if not exists notifications_user_created_idx
  on public.notifications(user_id, created_at desc);
create index if not exists profiles_referrer_idx on public.profiles(referred_by);

-- Authenticated users must not be able to self-promote or alter account status/stage/referral.
-- Profile edits are performed through the Express API using the service-role client.
revoke update on public.profiles from authenticated;
grant update (full_name, phone, bank_name, bank_account_name, bank_account_number, updated_at)
  on public.profiles to authenticated;

-- Ensure private proof bucket exists. Only the trusted backend service role uploads/downloads objects.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('trust-circle-payment-proofs','trust-circle-payment-proofs',false,5242880,
        array['image/jpeg','image/png','image/webp','application/pdf'])
on conflict (id) do update set public=false, file_size_limit=5242880,
  allowed_mime_types=array['image/jpeg','image/png','image/webp','application/pdf'];

drop policy if exists tc_proofs_no_direct_access on storage.objects;
-- No authenticated/anon object policies are intentionally created. Express uses service role.

create or replace function public.tc_submit_payment_proof(
  p_assignment_id uuid,
  p_payer_id uuid,
  p_storage_path text,
  p_original_filename text,
  p_mime_type text,
  p_file_size bigint,
  p_note text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a public.payment_assignments%rowtype; proof_id uuid;
begin
  select * into a from payment_assignments where id=p_assignment_id for update;
  if not found or a.payer_id<>p_payer_id then raise exception 'Outgoing assignment not found'; end if;
  if a.status<>'awaiting_payment' then raise exception 'Assignment is not awaiting payment proof'; end if;
  if a.payment_deadline<=now() then raise exception 'Payment deadline has passed'; end if;
  if p_storage_path is null or p_storage_path !~ ('^'||p_payer_id::text||'/'||p_assignment_id::text||'/') then
    raise exception 'Invalid proof storage path';
  end if;
  if p_file_size<=0 or p_file_size>5242880 then raise exception 'Proof file exceeds allowed size'; end if;
  if p_mime_type not in ('image/jpeg','image/png','image/webp','application/pdf') then raise exception 'Unsupported proof file type'; end if;
  insert into payment_proofs(assignment_id,uploaded_by,storage_path,original_filename,mime_type,file_size,note)
    values(a.id,p_payer_id,p_storage_path,left(p_original_filename,255),p_mime_type,p_file_size,left(coalesce(p_note,''),500))
    returning id into proof_id;
  update payment_assignments set status='proof_submitted',proof_submitted_at=now(),payer_note=left(coalesce(p_note,''),500),updated_at=now()
    where id=a.id;
  insert into payment_events(assignment_id,actor_id,event_type,from_status,to_status,details)
    values(a.id,p_payer_id,'payment_proof_submitted','awaiting_payment','proof_submitted',jsonb_build_object('proof_id',proof_id));
  insert into notifications(user_id,title,message,category)
    values(a.recipient_id,'Payment proof submitted','A payer has submitted payment proof. Please check your bank account before responding.','payment');
  return jsonb_build_object('ok',true,'assignment_id',a.id,'proof_id',proof_id,'status','proof_submitted');
end; $$;

revoke all on function public.tc_submit_payment_proof(uuid,uuid,text,text,text,bigint,text) from public,anon,authenticated;
grant execute on function public.tc_submit_payment_proof(uuid,uuid,text,text,text,bigint,text) to service_role;
