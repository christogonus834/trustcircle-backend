-- Trust Circle migration 009: API-only database access hardening.
-- All application data access is routed through the Express API, which authenticates
-- Supabase users and applies role/ownership checks before using the server-only service key.
-- This removes direct browser access even where an older permissive grant or RLS policy exists.

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'profiles','stages','app_settings','payment_assignments','payment_proofs',
    'payment_events','disputes','member_stages','merge_records','notifications',
    'support_requests','audit_logs','email_outbox','email_delivery_events'
  ] loop
    execute format('revoke all privileges on table public.%I from public, anon, authenticated', table_name);
    execute format('grant all privileges on table public.%I to service_role', table_name);
  end loop;
end $$;

-- No browser role should be able to invoke application RPCs directly. The backend
-- invokes these using service_role after checking the authenticated profile and role.
revoke all on function public.tc_recipient_approve_payment(uuid,uuid) from public, anon, authenticated;
revoke all on function public.tc_recipient_dispute_payment(uuid,uuid,text) from public, anon, authenticated;
revoke all on function public.tc_expire_payment_assignments() from public, anon, authenticated;
revoke all on function public.tc_reactivate_expired_members() from public, anon, authenticated;
revoke all on function public.tc_submit_payment_proof(uuid,uuid,text,text,text,bigint,text) from public, anon, authenticated;
revoke all on function public.tc_set_admin_status(uuid,uuid,public.account_status) from public, anon, authenticated;
revoke all on function public.tc_create_manual_assignment(uuid,uuid,uuid,numeric,uuid) from public, anon, authenticated;
revoke all on function public.tc_claim_email_outbox(integer) from public, anon, authenticated;
revoke all on function public.tc_finish_email_outbox(uuid,boolean,text,text) from public, anon, authenticated;

grant execute on function public.tc_recipient_approve_payment(uuid,uuid) to service_role;
grant execute on function public.tc_recipient_dispute_payment(uuid,uuid,text) to service_role;
grant execute on function public.tc_expire_payment_assignments() to service_role;
grant execute on function public.tc_reactivate_expired_members() to service_role;
grant execute on function public.tc_submit_payment_proof(uuid,uuid,text,text,text,bigint,text) to service_role;
grant execute on function public.tc_set_admin_status(uuid,uuid,public.account_status) to service_role;
grant execute on function public.tc_create_manual_assignment(uuid,uuid,uuid,numeric,uuid) to service_role;
grant execute on function public.tc_claim_email_outbox(integer) to service_role;
grant execute on function public.tc_finish_email_outbox(uuid,boolean,text,text) to service_role;

-- Prevent newly-created application tables from inheriting browser grants when created
-- by the migration owner. Existing tables are handled explicitly above.
alter default privileges in schema public revoke all on tables from public, anon, authenticated;
alter default privileges in schema public revoke all on sequences from public, anon, authenticated;
