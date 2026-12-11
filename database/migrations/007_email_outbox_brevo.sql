-- Transaction-safe email delivery queue. All access is server-side via service_role.
create table if not exists public.email_outbox (
  id uuid primary key default gen_random_uuid(),
  recipient_user_id uuid references auth.users(id) on delete set null,
  recipient_email text not null,
  template_key text not null,
  subject text not null,
  html_content text not null,
  text_content text not null,
  status text not null default 'pending' check (status in ('pending','processing','sent','failed')),
  attempts integer not null default 0,
  max_attempts integer not null default 6,
  next_attempt_at timestamptz not null default now(),
  locked_at timestamptz,
  sent_at timestamptz,
  last_error text,
  provider_message_id text,
  created_at timestamptz not null default now()
);
create index if not exists email_outbox_pending_idx on public.email_outbox(status,next_attempt_at,created_at);
alter table public.email_outbox enable row level security;
revoke all on public.email_outbox from anon, authenticated;
grant all on public.email_outbox to service_role;

create or replace function public.tc_claim_email_outbox(p_limit integer default 10)
returns setof public.email_outbox
language plpgsql security definer set search_path = public
as $$
begin
  if auth.role() <> 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  update public.email_outbox set status='failed',locked_at=null,last_error=coalesce(last_error,'Worker lease expired after final attempt')
    where status='processing' and locked_at < now()-interval '10 minutes' and attempts >= max_attempts;
  return query
  with picked as (
    select id from public.email_outbox
    where ((status='pending' and next_attempt_at<=now()) or (status='processing' and locked_at < now()-interval '10 minutes'))
      and attempts < max_attempts
    order by next_attempt_at,created_at
    for update skip locked
    limit greatest(1,least(coalesce(p_limit,10),50))
  )
  update public.email_outbox e set status='processing',locked_at=now(),attempts=e.attempts+1
  from picked where e.id=picked.id
  returning e.*;
end;
$$;
revoke all on function public.tc_claim_email_outbox(integer) from public, anon, authenticated;
grant execute on function public.tc_claim_email_outbox(integer) to service_role;

create or replace function public.tc_finish_email_outbox(
  p_id uuid, p_success boolean, p_provider_message_id text default null, p_error text default null
) returns void language plpgsql security definer set search_path=public as $$
declare r public.email_outbox%rowtype;
begin
  if auth.role() <> 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  select * into r from public.email_outbox where id=p_id for update;
  if not found then return; end if;
  if p_success then
    update public.email_outbox set status='sent',sent_at=now(),locked_at=null,last_error=null,provider_message_id=p_provider_message_id where id=p_id;
  elsif r.attempts >= r.max_attempts then
    update public.email_outbox set status='failed',locked_at=null,last_error=left(coalesce(p_error,'Delivery failed'),1000) where id=p_id;
  else
    update public.email_outbox set status='pending',locked_at=null,last_error=left(coalesce(p_error,'Delivery failed'),1000),next_attempt_at=now()+make_interval(secs => least(3600, power(2,r.attempts)::integer*30)) where id=p_id;
  end if;
end; $$;
revoke all on function public.tc_finish_email_outbox(uuid,boolean,text,text) from public, anon, authenticated;
grant execute on function public.tc_finish_email_outbox(uuid,boolean,text,text) to service_role;
