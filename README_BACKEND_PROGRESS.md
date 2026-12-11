# Trust Circle — consolidated implementation status

## Included in this package

### Frontend
- Vanilla HTML/CSS/JavaScript; mobile-first Member area and role-based Admin/Super Admin consoles.
- Production API adapter; mock API is selected only with `?demo=1`.
- Member registration/login, role selection, password recovery including PKCE, profile/bank details, payment instructions, proof upload, recipient review, notifications, history and support.
- Admin member directory, assignments, proof inspection, disputes, stages/settings, support queue, merge preview, reports/CSV, Admin invitations and audit view.
- Same-origin API default; optional separate API URL through `trust-circle-frontend/js/config.js`.
- Live Member screens derive stage status from database member-stage records, not fabricated gift counters.

### Backend
- Express 5 API, Supabase Auth, service-role database/storage access, validation, role checks, rate limits, CORS/CSP, request IDs, health/readiness endpoints, graceful shutdown and bounded request timeouts.
- Member registration and referral trigger; public registration always creates Member.
- Super Admin-only Admin invitations and serialized administrator-status governance.
- Recipient-only payment approval/dispute; payer proof upload with file-signature checks and private storage.
- Database-clock assignment deadlines; expiry suspension and cooldown reactivation.
- Transactional manual assignment requires the payer's current active stage, exact configured package amount, eligible active payer/recipient, and recipient bank details.
- Member/Admin dashboards, paginated histories/direct referrals, support queue, operational reports and CSV export.
- Brevo outbox, retry/lease recovery, delivery webhook and status/event tracking.
- Read-only merge preview; no merge execution or automatic matching.

## Migration order

Apply these to a staging Supabase project in order:

1. `001_initial_schema.sql`
2. `002_atomic_payment_lifecycle.sql`
3. `003_security_and_proof_upload.sql`
4. `004_auth_registration_referrals.sql`
5. `005_admin_governance.sql`
6. `006_transactional_assignment_and_stage_guards.sql`
7. `007_email_outbox_brevo.sql`
8. `008_brevo_delivery_tracking.sql`
9. `009_api_only_privileges.sql`
10. `010_schema_and_function_hardening.sql`
11. `011_assignment_stage_bank_guards.sql`
12. `012_admin_governance_serialization.sql`

## Verification

- 74 automated local contract/static tests pass.
- Backend JavaScript syntax checks pass.
- Frontend JavaScript syntax checks pass.
- Package JSON validation and ZIP integrity checks are performed during final packaging.

These are not live integration or penetration tests. No migrations have been applied to the live Supabase project from this environment. Supabase and Brevo still require staging credentials and live verification.

## Owner decisions still required

The source requirements blueprint explicitly leaves merge matching, repeat pairing, capacity, timing/cutover, shared member details, reward/payout meanings, package purchase policy, weekly report time zone/week boundary, and several compliance/privacy decisions unconfirmed. Do not enable merge execution, automatic merging or payout workflows until these are approved and implemented transactionally.

## Safety rules retained

- Recipient alone confirms actual receipt of funds.
- Admin/Super Admin investigate disputes but do not approve payment receipt.
- Assignment expiry and cooldown are database-clock controlled.
- Automatic merge and payout execution remain disabled.
- Never expose service-role, Brevo API or webhook secrets to the browser.
