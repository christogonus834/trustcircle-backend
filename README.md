# Trust Circle — consolidated owner testing build

This is the consolidated development package for Trust Circle. It contains the mobile-first Vanilla JavaScript frontend, Node.js/Express API, Supabase database migrations, Brevo worker/webhook integration, and automated contract tests.

## Project structure

- `trust-circle-frontend/` — Member, Admin and Super Admin interfaces.
- `backend/` — Express API, Supabase Auth/database/storage integration, background workers and tests.
- `database/migrations/` — SQL migrations `001` through `012`, applied in numeric order.
- `README_BACKEND_PROGRESS.md` — current implementation status, outstanding decisions and verification notes.

## Main workflows included

- Member registration, login, password reset (token-hash, PKCE and access/refresh-token callbacks), profile and bank-detail updates.
- Super Admin-only Admin account creation with a one-time temporary password, forced password change at first sign-in, and administrator status governance.
- Member dashboard, referral team, stage status, notifications, support requests and payment history.
- Admin dashboard, member status management, manual payment assignment, proof inspection, dispute queue, support queue, stage configuration, merge preview and operational reports/CSV.
- Private payment-proof uploads and short-lived signed proof links.
- Database-time payment deadlines, expiry suspension and cooldown reactivation.
- Recipient-only payment approval and dispute handling.
- Brevo email outbox with bounded retries and authenticated delivery-status webhook.
- Health/readiness endpoints, graceful shutdown and background-worker lifecycle handling.

## Critical business safeguards

- The payer transfers directly to the assigned recipient. Trust Circle does not receive or hold the transfer under the current model.
- The payer uploads proof; the recipient independently checks their bank account and alone may approve receipt.
- Admin/Super Admin can inspect evidence and investigate disputes, but cannot approve receipt on behalf of a recipient.
- An unpaid assignment expires after the configured 24-hour window; the payer is suspended for the configured additional 24-hour cooldown. Database time is authoritative.
- Public registration always creates a Member. Only an active Super Admin can create and govern Admin accounts. The creator receives a random temporary password once; it is not emailed or stored in audit logs. The new Admin must change it before accessing protected features.
- A manual assignment must match the payer's current active stage package amount and the recipient must have bank details configured.
- Automatic merge execution is disabled. Manual merge execution is also withheld until the matching, repeat-pairing, fairness, capacity, launch timing, exception and member-data-sharing rules are approved.
- Configured package amounts are not the same as rewards, money earned, or actual payouts. The financial meaning of rewards/payouts remains unapproved.

## Local setup

### 1. Requirements

- Node.js 20 or newer.
- A Supabase project.
- A Brevo account only if transactional email delivery is to be enabled.

### 2. Apply the database migrations

Use a **staging Supabase project first**. Open the Supabase SQL editor and apply these files in order, one at a time:

1. `database/migrations/001_initial_schema.sql`
2. `database/migrations/002_atomic_payment_lifecycle.sql`
3. `database/migrations/003_security_and_proof_upload.sql`
4. `database/migrations/004_auth_registration_referrals.sql`
5. `database/migrations/005_admin_governance.sql`
6. `database/migrations/006_transactional_assignment_and_stage_guards.sql`
7. `database/migrations/007_email_outbox_brevo.sql`
8. `database/migrations/008_brevo_delivery_tracking.sql`
9. `database/migrations/009_api_only_privileges.sql`
10. `database/migrations/010_schema_and_function_hardening.sql`
11. `database/migrations/011_assignment_stage_bank_guards.sql`
12. `database/migrations/012_admin_governance_serialization.sql`

Migration 009 deliberately removes direct browser-role access to application tables and RPCs. The frontend must use the Express API; the API uses the server-only service-role key after checking the Supabase user and role.

### 3. Configure the backend

Copy `backend/.env.example` to `backend/.env` and set the values privately:

- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` — server only; never place it in frontend files or send it in chat.
- `FRONTEND_ORIGINS` — exact browser origin(s) allowed to call the API.
- `API_PUBLIC_ORIGIN` — required in the frontend's CSP when frontend and API are deployed on separate hosts.
- `AUTH_EMAIL_REDIRECT_URL` and `AUTH_PASSWORD_RESET_REDIRECT_URL` — Supabase Auth redirect destinations; add each destination to the Supabase Auth redirect allow-list. Admin creation uses a temporary password and does not send an invitation email.
- `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, and a random `BREVO_WEBHOOK_TOKEN` of at least 32 characters for production email delivery and webhook authentication.
- `TRUST_PROXY` — exact trusted reverse-proxy hop count; default is `0`.

Set Supabase Auth Site URL and redirect allow-lists to the deployed frontend origin. Password recovery supports Supabase token-hash, PKCE `?code=` and hash access/refresh token callbacks.

### 4. Bootstrap the first Super Admin

Public registration cannot create an Admin or Super Admin. First register and confirm the owner account through the normal Member registration flow, then run a one-time owner-controlled SQL statement in the Supabase SQL editor, replacing the email with the exact owner email:

```sql
update public.profiles p
set role = 'superadmin', status = 'active', updated_at = now()
from auth.users u
where p.id = u.id
  and lower(u.email) = lower('owner@example.com');
```

Verify the affected row is the intended owner. Thereafter, that active Super Admin can create Admin accounts from the Super Admin dashboard. The interface displays a randomly generated temporary password once; share it with the administrator using a secure private channel. The administrator must set a new password at first sign-in before any protected dashboard or API access is allowed. Do not expose a public role-promotion endpoint.

### 5. Install and run

```bash
cd backend
npm install
npm test
npm start
```

By default the Express server also serves `trust-circle-frontend/` from the same origin. Open `http://localhost:4000` when using the local environment and ensure that origin is in `FRONTEND_ORIGINS`.

For separate frontend and backend hosts:

1. Set `window.TRUST_CIRCLE_API_URL` in `trust-circle-frontend/js/config.js` to the API base URL ending in `/api`.
2. Set `API_PUBLIC_ORIGIN` to the backend's public origin.
3. Add the frontend's exact origin to `FRONTEND_ORIGINS`.
4. Use HTTPS for production origins.

The `?demo=1` query selects the isolated fictitious demo adapter. Do not use demo mode for real member accounts or payments.

### 6. Configure Brevo

- Verify the sender email/domain in Brevo.
- Set `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, and `BREVO_WEBHOOK_TOKEN` in the backend environment.
- Configure a Brevo webhook to call `POST /api/webhooks/brevo` with header `x-trust-circle-webhook-token` set to the same secret.
- Email delivery is asynchronous; provider acceptance is distinct from final delivery status.

## Health endpoints

- `GET /api/health/live` — API process liveness.
- `GET /api/health/ready` — Supabase dependency readiness; returns HTTP 503 when the database is unavailable.

## Verification

From `backend/` run:

```bash
npm test
```

The current local suite contains 78 automated contract/static tests. Backend and frontend syntax checks are also run before packaging. These checks do **not** replace SQL execution against staging, live Supabase/Brevo tests, browser/device testing, or a professional security review.

## Items intentionally awaiting owner decisions

The supplied requirements blueprint marks these as “to confirm”: exact merge matching/order/capacity and repeat-pairing rules; launch date/time/time zone and manual-to-automatic cutover; meaning of “merged”; which member fields may be shared; stage completion exceptions; package purchase rules; financial meaning of reward amounts; payout authorization; reporting time zone/week boundary; retention/consent/KYC requirements; and hosting capabilities. Consequently, this package includes a read-only merge preview but does not execute merges or payouts.

## Before real-money onboarding

The migrations have not been applied to the live Supabase project from this environment, and no live account, database transaction, storage upload, Brevo delivery, or Android device flow has been verified. Apply and test against staging first. Obtain jurisdiction-specific legal/regulatory and privacy advice before onboarding participants or facilitating real transfers. Do not promise guaranteed returns.

## Windows owner installation and testing manual

For a step-by-step guide written for a Windows 10/11 owner or tester, read:

- `WINDOWS_INSTALLATION_AND_TESTING_MANUAL.pdf` — print-friendly manual.
- `WINDOWS_INSTALLATION_AND_TESTING_MANUAL.docx` — editable Word version.
- `WINDOWS_INSTALLATION_AND_TESTING_MANUAL.md` — plain-text/Markdown version.

The manual covers Node.js setup, ZIP extraction, Supabase staging migrations 001–012, backend `.env` configuration, first Super Admin bootstrap, local startup, Brevo configuration, role-based testing, troubleshooting and production-readiness cautions.
