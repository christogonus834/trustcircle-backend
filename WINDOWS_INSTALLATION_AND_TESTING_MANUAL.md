# Trust Circle — Windows Installation & Owner Testing Manual

**Audience:** Project owner or tester using a Windows 10/11 computer.  
**Purpose:** Set up the consolidated Trust Circle development build, connect it to a Supabase staging project, run the included checks, and test the Member, Admin and Super Admin workflows.

> **Important — this is a staging/testing build, not a production launch package.** The 12 SQL migrations are included but have not been run against your Supabase project from this development environment. Do not use real member funds or real payment transfers while testing. Use a separate staging Supabase project and fictitious test records wherever possible.

---

## 1. What you need

Before starting, prepare:

1. A Windows 10 or Windows 11 computer.
2. An internet connection.
3. **Node.js 20 or newer** (the installer also installs npm).
4. Access to your Supabase project dashboard.
5. The Supabase **service-role key** for the backend. Keep it private; never send it in chat, email, screenshots, or frontend code.
6. A Brevo account only if you want to test real transactional email. Brevo is optional for the first local run.

### Check Node.js

1. Install the current Node.js LTS release (version 20 or newer) using the official Windows installer.
2. Open **Windows PowerShell** (press Start, type `PowerShell`, then open it).
3. Run:

```powershell
node -v
npm -v
```

The Node version should be `v20` or higher. If Windows says that `node` or `npm` is not recognised, close PowerShell, reopen it, and try again after installation.

---

## 2. Extract the Trust Circle ZIP

1. Download `trust-circle-consolidated-owner-testing-build-with-manual.zip`.
2. In File Explorer, open your **Downloads** folder.
3. Right-click the ZIP and choose **Extract All…**.
4. Extract it to a simple location, for example:

```text
C:\TrustCircle\
```

5. Open the extracted folder. You should see a folder named `trust-circle-build`.
6. Inside `trust-circle-build`, you should see folders named `backend`, `database`, and `trust-circle-frontend`, plus README and test-result files.

Do not run the project from inside the ZIP preview. Extract it first.

---

## 3. Prepare Supabase (use staging first)

### 3.1 Choose the correct project

Use a separate Supabase staging project if possible. Applying migrations changes the database structure. Do not experiment on a live production database.

The `.env.example` file already contains the Trust Circle Supabase project URL and public anon key that were previously supplied for this project. Confirm that they point to the Supabase project you intend to use. If you create a different staging project, replace both values with that project's values.

### 3.2 Apply the 12 SQL migrations in order

1. Sign in to the Supabase dashboard and open the staging project.
2. Open the **SQL Editor**.
3. In File Explorer, open the extracted folder:

```text
trust-circle-build\database\migrations
```

4. Open `001_initial_schema.sql` in a text editor, copy all its contents, paste them into a new Supabase SQL Editor query, and run it.
5. Confirm that it completes successfully before moving to the next file.
6. Repeat for each file in this exact order:

```text
001_initial_schema.sql
002_atomic_payment_lifecycle.sql
003_security_and_proof_upload.sql
004_auth_registration_referrals.sql
005_admin_governance.sql
006_transactional_assignment_and_stage_guards.sql
007_email_outbox_brevo.sql
008_brevo_delivery_tracking.sql
009_api_only_privileges.sql
010_schema_and_function_hardening.sql
011_assignment_stage_bank_guards.sql
012_admin_governance_serialization.sql
```

**Do not skip a migration or change their order.** If any migration reports an error, stop there. Save the complete error message (hide any secrets) and report which migration failed. Do not continue with later migrations until the issue is understood.

Migration 009 intentionally makes the Express backend the route for application data. The browser frontend should call the Express API; it should not access protected application tables directly.

### 3.3 Configure Supabase Auth URLs

In the Supabase dashboard, open the Authentication URL/site configuration area. Set the local Site URL to:

```text
http://localhost:4000
```

Add the following local redirect destinations to the allowed redirect URL list:

```text
http://localhost:4000
http://127.0.0.1:4000
```

When you deploy to a real domain later, update the Site URL and allow-list to include the exact HTTPS domain used by the deployed frontend.

---

## 4. Configure the backend safely

### 4.1 Create your private `.env` file

1. Open:

```text
trust-circle-build\backend
```

2. Find `.env.example`.
3. Make a copy in the same folder and name the copy exactly:

```text
.env
```

If Windows hides file extensions, use File Explorer **View → Show → File name extensions** to make sure the file is not accidentally named `.env.txt`.

4. Open `.env` in Notepad.
5. Set the values below:

| Setting | What to enter |
|---|---|
| `NODE_ENV` | Keep `development` for local testing. |
| `PORT` | Keep `4000` unless that port is already in use. |
| `FRONTEND_ORIGINS` | For the default local setup, keep `http://localhost:4000,http://localhost:5500,http://127.0.0.1:5500`. |
| `SUPABASE_URL` | Confirm it is the correct Supabase project URL. |
| `SUPABASE_ANON_KEY` | Confirm it is the matching project's public anon key. |
| `SUPABASE_SERVICE_ROLE_KEY` | Replace the placeholder with the private service-role key from the same Supabase project. |
| `AUTH_EMAIL_REDIRECT_URL` | Keep `http://localhost:4000` for local testing. |
| `AUTH_PASSWORD_RESET_REDIRECT_URL` | Keep `http://localhost:4000` for local testing. |
| `BREVO_API_KEY` | Leave blank for the first local test if Brevo is not configured. |
| `BREVO_SENDER_EMAIL` | Leave blank unless Brevo is configured and the sender is verified. |
| `BREVO_WEBHOOK_TOKEN` | Needed when enabling delivery webhooks; use a long random secret of at least 32 characters. |
| `TRUST_PROXY` | Keep `0` for direct local testing. |

6. Save the file.

**Never** paste `SUPABASE_SERVICE_ROLE_KEY`, `BREVO_API_KEY`, or `BREVO_WEBHOOK_TOKEN` into `trust-circle-frontend`, a public website, a screenshot, or a message to ChatGPT. The service-role key must exist only in the backend `.env` or a secure hosting secret manager.

### 4.2 Keep demo mode separate

The URL parameter `?demo=1` selects the isolated mock-data demo. Do not use demo mode when testing real Supabase accounts. For the backend-connected application, open the normal address without `?demo=1`.

---

## 5. Install dependencies and run local checks

1. Open Windows PowerShell.
2. Change directory to the backend folder. If you extracted to `C:\TrustCircle`, run:

```powershell
cd C:\TrustCircle\trust-circle-build\backend
```

If you extracted somewhere else, adjust the path to match your folder.

3. Install the backend packages:

```powershell
npm install
```

4. Run the automated test suite:

```powershell
npm test
```

The package currently reports **78 automated contract/static tests**. A successful run ends with a summary showing 78 tests passed and 0 failed. These checks do not prove that your Supabase migrations or live services work; those require the next steps.

5. Start the backend and frontend together:

```powershell
npm start
```

Keep this PowerShell window open while using the application. The server should report that the Trust Circle API is listening on port 4000.

6. Open a browser and visit:

```text
http://localhost:4000
```

The Express server serves the frontend and API from the same local origin. If port 4000 is already being used, stop the other application using that port or change `PORT` in `.env` and update the Supabase redirect URLs accordingly.

To stop the server, return to PowerShell and press **Ctrl + C**.

---

## 6. Check that the backend is ready

With the server running, open these addresses in your browser:

| Address | Expected result |
|---|---|
| `http://localhost:4000/api/health/live` | A response indicating the API process is live. |
| `http://localhost:4000/api/health/ready` | A response indicating the database is reachable. |

If the readiness endpoint returns HTTP 503, the backend cannot confirm database access. Check the Supabase URL, anon key, service-role key, network connection, and whether all migrations completed successfully. Do not treat a live-only response as proof that the database is ready.

---

## 7. Create the first Super Admin account

Public registration creates a **Member** account only. It must not create Admin or Super Admin accounts.

1. Open `http://localhost:4000`.
2. Register the owner's account through the normal Member registration screen.
3. Complete any email confirmation required by your Supabase Auth settings.
4. Return to the Supabase SQL Editor for the staging project.
5. Run the following one-time statement after replacing the email with the exact email address used for the owner account:

```sql
update public.profiles p
set role = 'superadmin', status = 'active', updated_at = now()
from auth.users u
where p.id = u.id
  and lower(u.email) = lower('owner@example.com');
```

6. Check the SQL result. It should update exactly the intended owner profile. If it updates zero rows, confirm that registration completed and that the email is exactly correct. Do not promote an account you cannot identify with certainty.
7. Sign out and sign back in so the application reloads the account's current role.

After this one-time setup, the active Super Admin can create Admin accounts from the Super Admin interface. The system displays a randomly generated temporary password once; give it to the administrator through a secure private channel. The administrator must change it at first sign-in before protected dashboard or API access is allowed. Admins cannot create other Admins. Do not create privileged accounts by editing frontend code or exposing a public role-selection option.

---

## 8. Configure Brevo (optional for initial testing)

You can first test the application without live Brevo email delivery. To test real email:

1. Create or access the Brevo account intended for Trust Circle.
2. Verify the sender email/domain in Brevo.
3. Add the private `BREVO_API_KEY` and verified `BREVO_SENDER_EMAIL` values to backend `.env`.
4. Generate a random webhook token at least 32 characters long and set it as `BREVO_WEBHOOK_TOKEN` in `.env`.
5. Configure a Brevo delivery webhook to send events to:

```text
https://YOUR_PUBLIC_API_HOST/api/webhooks/brevo
```

6. Configure the webhook to send the header `x-trust-circle-webhook-token` with the same secret value as `BREVO_WEBHOOK_TOKEN`.
7. Restart the backend after changing `.env`.

A webhook requires a publicly reachable HTTPS API address. It cannot call `localhost` on your computer from Brevo's servers. Do not publish the webhook token in screenshots or messages.

---

## 9. Owner testing checklist

Use test accounts and test records. Do not send real money during this round. Create separate accounts for the Member, Admin and Super Admin roles.

### A. Member account

- [ ] Register a new Member account.
- [ ] Confirm that public registration cannot select Admin or Super Admin.
- [ ] Sign out and sign in again.
- [ ] Try the forgot-password flow and complete a password reset.
- [ ] Update profile details.
- [ ] Add or update test bank details.
- [ ] Open the Member dashboard and check the current stage.
- [ ] Open Board, Stages, Team, Notifications and Account sections.
- [ ] Submit a support request.
- [ ] Confirm that a member cannot view another member's private bank details or payment proof.

### B. Payment workflow

Use a staging environment and fictitious/test details only.

- [ ] Have an Admin create an eligible assignment using the payer's current stage and configured amount.
- [ ] Sign in as the payer and open the payment instructions.
- [ ] Confirm that the instructions show the assigned recipient and expected amount.
- [ ] Upload a permitted test proof file.
- [ ] Sign in as the recipient and inspect the submitted proof.
- [ ] Confirm that the recipient can approve or dispute the payment.
- [ ] Confirm that Admin and Super Admin can inspect evidence and investigate disputes but have no action to approve receipt on the recipient's behalf.
- [ ] If testing expiry, use the staging configuration/process and verify the database-controlled expiry and cooldown. Do not alter production data to force an expiry test.

### C. Admin account

- [ ] Sign in with the Admin account created by the Super Admin using its temporary password.
- [ ] Open the member directory and search for a test member.
- [ ] Review assignments and payment proofs.
- [ ] Open and update a support ticket.
- [ ] Open the dispute queue and inspect a test dispute.
- [ ] Open operational reports and try the CSV export.
- [ ] Confirm that Admin cannot create another Admin or change Super Admin governance.
- [ ] Confirm that Admin cannot approve a recipient's payment.

### D. Super Admin account

- [ ] Sign in with the owner Super Admin account.
- [ ] Create an Admin account and securely share the displayed temporary password.
- [ ] Confirm the Admin must set a new password before accessing the dashboard.
- [ ] Review administrator status controls.
- [ ] Confirm that the last active Super Admin cannot be deactivated.
- [ ] Review audit information.
- [ ] Confirm that the merge screen is preview-only and does not create pairings.

### E. Mobile/Android browser

After the local desktop checks work, open the deployed HTTPS test site on your Android phone. Local `localhost` on your Windows computer is not automatically accessible as `localhost` on the phone. Test the deployed staging URL on Android and record the phone model, browser, page, action and error message for any issue.

---

## 10. Important Trust Circle rules to verify

These are intentional safeguards, not bugs:

- The payer sends money directly to the assigned recipient; the platform does not receive or hold that transfer under the current model.
- The payer uploads proof, but **only the recipient** independently checks their bank account and approves receipt.
- Admins and Super Admins may inspect evidence and investigate disputes. They must not approve payment receipt on the recipient's behalf.
- An unpaid assignment expires after the configured 24-hour window. The payer then enters the configured additional 24-hour cooldown. Database time is authoritative.
- Public registration creates Member accounts only. Admin invitations and administrator governance are restricted to an active Super Admin.
- Merge preview is read-only. Merge execution and automatic merging remain disabled until the owner approves the matching, repeat-pairing, capacity, timing, fairness and member-data-sharing rules.
- No payout workflow or guaranteed-return promise is enabled by this build.

---

## 11. Troubleshooting

| Problem | What to check |
|---|---|
| `node` or `npm` is not recognised | Reinstall Node.js 20+ and reopen PowerShell. |
| `npm install` fails | Check internet access, then retry from the `backend` folder. Copy the full error if it persists. |
| Server says an environment variable is missing | Confirm `.env` exists in `backend`, is not `.env.txt`, and contains the required values. |
| Server cannot connect to Supabase | Check that URL, anon key and service-role key all belong to the same Supabase project. Never send the service-role key to anyone. |
| Health live works but health ready fails | Check migrations, Supabase credentials and database availability. |
| Registration email or password reset does not return to the app | Check Supabase Site URL and redirect allow-list, plus the `AUTH_EMAIL_REDIRECT_URL` and `AUTH_PASSWORD_RESET_REDIRECT_URL` values. |
| Admin account creation fails | Confirm the owner is signed in as an active Super Admin and the email address is not already registered in Supabase Auth. |
| Emails are not sent | Confirm Brevo credentials, sender verification, and that both `BREVO_API_KEY` and `BREVO_SENDER_EMAIL` are set together. |
| Brevo webhook does not update delivery status | It needs a public HTTPS API URL and the correct `x-trust-circle-webhook-token` header. |
| Browser reports a CORS/origin error | Add the exact frontend origin (scheme, host and port) to `FRONTEND_ORIGINS`, then restart the backend. |
| Page opens in demo mode | Remove `?demo=1` from the address bar and reload. |
| A migration fails | Stop; do not skip it. Record the migration filename and full error with all secrets removed. |

When reporting a bug, include: **(1)** role used, **(2)** page/screen, **(3)** exact steps, **(4)** what you expected, **(5)** what happened, **(6)** exact error text, and **(7)** screenshot if safe. Hide email addresses, phone numbers, bank details, tokens and keys in screenshots.

---

## 12. What is not yet a production sign-off

The package contains 78 automated local contract/static tests. They are not live Supabase SQL tests, live Auth/Storage tests, live Brevo delivery tests, Android end-to-end tests, penetration tests, or a professional security audit.

Before real participants or real transfers are involved:

1. Apply all migrations to staging and verify them there.
2. Complete the full workflow tests above.
3. Resolve every defect found.
4. Review the hosting provider's Node.js process, environment-secret, HTTPS, persistent-worker and scheduled-task support.
5. Obtain jurisdiction-specific legal, financial-regulatory and privacy advice. The peer-to-peer contribution model may raise regulatory issues depending on how it operates. Do not promise guaranteed returns.
6. Only then plan a controlled production launch.

**End of manual.** Keep this file with the project. The main `README.md` remains the technical overview; this manual is the step-by-step Windows owner guide.
