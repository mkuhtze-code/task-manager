# Email (Resend) + Stripe — production setup

## Email paths

Dokkit sends email from two places:

1. **Supabase Auth** (project `Docket`, `mmxazcmhckngolecgyxw`): magic link, sign-up confirmation and password reset. Supabase sends these through its own SMTP settings in the Supabase dashboard. It does not read Vercel env vars.
2. **The Next.js app** (Vercel project `task-manager`): contact form, team invites, task offers, work assignments, admin error digest and error alerts. These use `lib/email/resend.ts` and the `RESEND_API_KEY` env var.
3. **Stripe**: payment receipts come from Stripe itself. The app has welcome/payment-failed templates, but no route sends them today.

Reminders are push notifications, not email.

## Resend

1. Create an account at resend.com and verify domain **dokkit.space** (SPF, DKIM, DMARC). The sender must be on this verified domain: `Dokkit <noreply@dokkit.space>`.
2. Create an API key in Resend → API Keys. Give it access to the domain `dokkit.space` (Full access also covers Receiving).
3. Set these Vercel `task-manager` env vars (Production):
   - `RESEND_API_KEY` = the new key
   - `EMAIL_FROM` = `Dokkit <noreply@dokkit.space>`
   - `CONTACT_INBOX` = `support@dokkit.space`
   - `NEXT_PUBLIC_APP_URL` = `https://www.dokkit.space` (no trailing slash; the code adds `/app`)
4. Set the **same** Resend API key as the Supabase SMTP password:
   - Supabase Dashboard → project `Docket` → **Project Settings → Authentication → SMTP Settings** (or **Authentication → Emails → SMTP Settings** in the newer layout).
   - Enable custom SMTP.
   - Host: `smtp.resend.com`
   - Port: `465` (use `587` if 465 is blocked)
   - Username: `resend` (literal word, not the key)
   - Password: the new Resend API key
   - Sender email: `noreply@dokkit.space`
   - Sender name: `Dokkit`
   - Save, then use **Send test email** if the button is shown.
5. Set Supabase Auth URLs so email links return to the live app:
   - Supabase Dashboard → project `Docket` → **Authentication → URL Configuration**.
   - Site URL: `https://www.dokkit.space/app`
   - Redirect URLs: add `https://www.dokkit.space/app` and `https://www.dokkit.space/app/**` (this covers `/app/reset-password` and `/app/account?section=teams`).
   - In **Authentication → Emails**, check the Magic Link, Confirm Signup and Reset Password templates use `{{ .ConfirmationURL }}`. A template that hard-codes an old URL will break the return.
   - Keep old keys out of code, chat and git. After both places use the new key, revoke the old key in Resend → API Keys.
6. Contact form (`POST /api/contact`) will:
   - Store a row in the `feedback` table (existing)
   - Email the support inbox and send an optional acknowledgement to the user

If Resend rejects the key, the app returns “Resend rejected the API key” and logs it on `email:resend`. If Supabase SMTP fails, the sign-in card says it could not send the email and asks the person to use Google or a password.

## Stripe (finalize)

### Env (task-manager Vercel)

- `STRIPE_SECRET_KEY` (live when ready)
- `STRIPE_WEBHOOK_SECRET` (from webhook endpoint signing secret)
- `STRIPE_PRICE_MONTHLY` (price id for USD $6/month)
- `NEXT_PUBLIC_APP_URL` = app origin **without** trailing slash (e.g. `https://your-app.vercel.app`)

### Webhook endpoint

URL: `https://<app-host>/api/billing/webhook`

Events:

- `checkout.session.completed`
- `customer.subscription.created`
- `customer.subscription.updated`
- `customer.subscription.deleted`
- `invoice.paid` / `invoice.payment_succeeded`
- `invoice.payment_failed`

### Customer portal

Stripe Dashboard → Settings → Billing → Customer portal:

- Allow cancel at period end
- Allow update payment method
- Invoice history on

### Receipts

Stripe sends payment receipts. Dokkit sends:

- Welcome email after successful checkout (Resend)
- Payment-failed notice (Resend)

### Checkout URLs

Success/cancel: `{NEXT_PUBLIC_APP_URL}/account/billing?checkout=…`  
Do **not** prefix with `/app` unless the Next app itself is mounted under `/app`.

## Contact vs Feedback

- User-facing route: **`/contact`**
- Legacy **`/feedback`** redirects to `/contact`
- Database tables remain `feedback` / `feedback_replies` (no migration)
- Admin inbox continues to use the same tables


