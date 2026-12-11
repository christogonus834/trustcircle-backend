-- Track downstream Brevo delivery events separately from API acceptance.
-- The outbox remains private; only the authenticated server webhook writes events.
alter table public.email_outbox
  add column if not exists delivery_status text not null default 'unknown'
    check (delivery_status in ('unknown','delivered','deferred','soft_bounce','hard_bounce','blocked','spam','invalid')),
  add column if not exists delivery_updated_at timestamptz;

create index if not exists email_outbox_provider_message_idx
  on public.email_outbox(provider_message_id)
  where provider_message_id is not null;

create table if not exists public.email_delivery_events (
  id uuid primary key default gen_random_uuid(),
  event_key text not null unique,
  provider_message_id text not null,
  recipient_email text not null,
  event_type text not null,
  occurred_at timestamptz,
  received_at timestamptz not null default now()
);

alter table public.email_delivery_events enable row level security;
revoke all on public.email_delivery_events from anon, authenticated;
grant all on public.email_delivery_events to service_role;
create index if not exists email_delivery_events_message_idx
  on public.email_delivery_events(provider_message_id, received_at desc);
