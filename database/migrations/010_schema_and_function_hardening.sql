-- Trust Circle migration 010: harden the public schema and SECURITY DEFINER function resolution.
-- Apply after migrations 001-009. This migration does not change business workflow behaviour.

-- Browser-facing roles must not be able to create objects in public. This prevents
-- untrusted objects from shadowing names used by SECURITY DEFINER routines.
revoke create on schema public from public, anon, authenticated;
grant usage on schema public to service_role;

-- Put trusted system objects before application objects and the temporary schema last.
-- The functions continue to use their existing fully/partly-qualified object names,
-- but built-ins can no longer be shadowed by objects in public or pg_temp.
alter function public.tc_handle_new_auth_user()
  set search_path = pg_catalog, public, pg_temp;
alter function public.tc_recipient_approve_payment(uuid, uuid)
  set search_path = pg_catalog, public, pg_temp;
alter function public.tc_recipient_dispute_payment(uuid, uuid, text)
  set search_path = pg_catalog, public, pg_temp;
alter function public.tc_expire_payment_assignments()
  set search_path = pg_catalog, public, pg_temp;
alter function public.tc_reactivate_expired_members()
  set search_path = pg_catalog, public, pg_temp;
alter function public.tc_submit_payment_proof(uuid, uuid, text, text, text, bigint, text)
  set search_path = pg_catalog, public, pg_temp;
alter function public.tc_set_admin_status(uuid, uuid, public.account_status)
  set search_path = pg_catalog, public, pg_temp;
alter function public.tc_create_manual_assignment(uuid, uuid, uuid, numeric, uuid)
  set search_path = pg_catalog, public, pg_temp;
alter function public.tc_claim_email_outbox(integer)
  set search_path = pg_catalog, public, pg_temp;
alter function public.tc_finish_email_outbox(uuid, boolean, text, text)
  set search_path = pg_catalog, public, pg_temp;

-- Reassert service-role-only execution after the function-level hardening.
revoke all on function public.tc_recipient_approve_payment(uuid, uuid) from public, anon, authenticated;
revoke all on function public.tc_recipient_dispute_payment(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.tc_expire_payment_assignments() from public, anon, authenticated;
revoke all on function public.tc_reactivate_expired_members() from public, anon, authenticated;
revoke all on function public.tc_submit_payment_proof(uuid, uuid, text, text, text, bigint, text) from public, anon, authenticated;
revoke all on function public.tc_set_admin_status(uuid, uuid, public.account_status) from public, anon, authenticated;
revoke all on function public.tc_create_manual_assignment(uuid, uuid, uuid, numeric, uuid) from public, anon, authenticated;
revoke all on function public.tc_claim_email_outbox(integer) from public, anon, authenticated;
revoke all on function public.tc_finish_email_outbox(uuid, boolean, text, text) from public, anon, authenticated;

grant execute on function public.tc_recipient_approve_payment(uuid, uuid) to service_role;
grant execute on function public.tc_recipient_dispute_payment(uuid, uuid, text) to service_role;
grant execute on function public.tc_expire_payment_assignments() to service_role;
grant execute on function public.tc_reactivate_expired_members() to service_role;
grant execute on function public.tc_submit_payment_proof(uuid, uuid, text, text, text, bigint, text) to service_role;
grant execute on function public.tc_set_admin_status(uuid, uuid, public.account_status) to service_role;
grant execute on function public.tc_create_manual_assignment(uuid, uuid, uuid, numeric, uuid) to service_role;
grant execute on function public.tc_claim_email_outbox(integer) to service_role;
grant execute on function public.tc_finish_email_outbox(uuid, boolean, text, text) to service_role;
