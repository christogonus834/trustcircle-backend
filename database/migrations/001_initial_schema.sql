-- Trust Circle initial schema. Apply to a fresh Supabase project after reviewing access policies.
create extension if not exists pgcrypto;

do $$ begin
  create type public.app_role as enum ('member','admin','superadmin');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.account_status as enum ('active','suspended','inactive');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.assignment_status as enum ('awaiting_payment','proof_submitted','verified','disputed','expired','cancelled');
exception when duplicate_object then null; end $$;

create table if not exists public.stages (
  id uuid primary key default gen_random_uuid(), name text not null unique, position integer not null unique check(position > 0), package_amount numeric(14,2) not null check(package_amount > 0), active boolean not null default true, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete restrict,
  full_name text not null, phone text unique, role public.app_role not null default 'member', status public.account_status not null default 'active', stage_id uuid references public.stages(id), referral_code text unique not null default upper(substr(encode(gen_random_bytes(8),'hex'),1,8)), referred_by uuid references public.profiles(id), bank_name text, bank_account_name text, bank_account_number text, suspended_until timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.app_settings (
  key text primary key, value jsonb not null, updated_by uuid references public.profiles(id), updated_at timestamptz not null default now()
);
create table if not exists public.payment_assignments (
  id uuid primary key default gen_random_uuid(), payer_id uuid not null references public.profiles(id), recipient_id uuid not null references public.profiles(id), stage_id uuid references public.stages(id), amount numeric(14,2) not null check(amount > 0), status public.assignment_status not null default 'awaiting_payment', assigned_at timestamptz not null default now(), payment_deadline timestamptz not null, proof_submitted_at timestamptz, recipient_decided_at timestamptz, expires_at timestamptz, idempotency_key text unique, payer_note text, recipient_note text, created_by uuid references public.profiles(id), created_at timestamptz not null default now(), updated_at timestamptz not null default now(), check(payer_id <> recipient_id)
);
create index if not exists assignments_payer_status_idx on public.payment_assignments(payer_id,status);
create index if not exists assignments_recipient_status_idx on public.payment_assignments(recipient_id,status);
create index if not exists assignments_deadline_idx on public.payment_assignments(status,payment_deadline);
create table if not exists public.payment_proofs (
  id uuid primary key default gen_random_uuid(), assignment_id uuid not null references public.payment_assignments(id) on delete restrict, uploaded_by uuid not null references public.profiles(id), storage_path text not null, original_filename text not null, mime_type text not null, file_size bigint not null check(file_size > 0), note text, created_at timestamptz not null default now()
);
create table if not exists public.payment_events (
  id uuid primary key default gen_random_uuid(), assignment_id uuid not null references public.payment_assignments(id), actor_id uuid references public.profiles(id), event_type text not null, from_status public.assignment_status, to_status public.assignment_status, details jsonb not null default '{}'::jsonb, created_at timestamptz not null default now()
);
create table if not exists public.disputes (
  id uuid primary key default gen_random_uuid(), assignment_id uuid not null unique references public.payment_assignments(id), raised_by uuid not null references public.profiles(id), reason text not null, status text not null default 'open' check(status in ('open','under_investigation','resolved','closed')), resolution_note text, resolved_by uuid references public.profiles(id), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.member_stages (
  id uuid primary key default gen_random_uuid(), member_id uuid not null references public.profiles(id), stage_id uuid not null references public.stages(id), status text not null default 'in_progress' check(status in ('locked','in_progress','completed')), started_at timestamptz, completed_at timestamptz, unique(member_id,stage_id)
);
create table if not exists public.merge_records (
  id uuid primary key default gen_random_uuid(), member_a uuid not null references public.profiles(id), member_b uuid not null references public.profiles(id), mode text not null check(mode in ('manual','automatic')), status text not null default 'completed' check(status in ('pending','completed','failed','reversed')), merged_by uuid references public.profiles(id), idempotency_key text unique, merged_at timestamptz not null default now(), metadata jsonb not null default '{}'::jsonb, check(member_a <> member_b)
);
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(id), title text not null, message text not null, category text not null default 'info', action text, read_at timestamptz, created_at timestamptz not null default now()
);
create table if not exists public.support_requests (
  id uuid primary key default gen_random_uuid(), member_id uuid not null references public.profiles(id), subject text not null, message text not null, status text not null default 'new', created_at timestamptz not null default now()
);
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(), actor_id uuid references public.profiles(id), actor_role text not null, action text not null, entity_type text not null, entity_id uuid, before_data jsonb, after_data jsonb, request_id text, created_at timestamptz not null default now()
);
create index if not exists audit_logs_created_idx on public.audit_logs(created_at desc);

-- Seed configurable stages and operational settings; these are configuration rows, not frontend constants.
insert into public.stages(name,position,package_amount) values
 ('Basic',1,3000),('Bronze',2,5000),('Silver',3,10000),('Gold',4,20000),('Diamond',5,30000),('Legend',6,50000)
on conflict(name) do nothing;
insert into public.app_settings(key,value) values
 ('payment_window_hours','24'::jsonb),('cooldown_hours','24'::jsonb),('merge_mode','"manual"'::jsonb),('automatic_merge_enabled','false'::jsonb),('automation_paused','true'::jsonb)
on conflict(key) do nothing;

-- RLS is enabled on all user data. API uses service role only after Express authentication/authorization.
alter table public.profiles enable row level security;
alter table public.stages enable row level security;
alter table public.app_settings enable row level security;
alter table public.payment_assignments enable row level security;
alter table public.payment_proofs enable row level security;
alter table public.payment_events enable row level security;
alter table public.disputes enable row level security;
alter table public.member_stages enable row level security;
alter table public.merge_records enable row level security;
alter table public.notifications enable row level security;
alter table public.support_requests enable row level security;
alter table public.audit_logs enable row level security;

-- Authenticated members may read/update their own profile; privileged mutations remain API-only.
drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles for select to authenticated using (id = auth.uid());
drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid() and role = (select p.role from public.profiles p where p.id = auth.uid()));
drop policy if exists stages_read_active on public.stages;
create policy stages_read_active on public.stages for select to authenticated using (active = true);
drop policy if exists notifications_own on public.notifications;
create policy notifications_own on public.notifications for select to authenticated using (user_id = auth.uid());
drop policy if exists notifications_update_own on public.notifications;
create policy notifications_update_own on public.notifications for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
-- No direct client insert/update/delete policies for payments, proofs, disputes, merges or audit logs.
