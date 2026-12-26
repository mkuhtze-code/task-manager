[BILLING_AND_TEAMS.md](https://github.com/user-attachments/files/32643162/BILLING_AND_TEAMS.md)

# Billing & Teams — implementation notes

## Defaults (until product changes them)

| Tier | DB `account_tier` | Meetings | Create team |
|------|-------------------|----------|-------------|
| Free | `free` | No | No |
| Dokkit | `premium` | Yes | Yes — entitlement only |
| Trusted tester | `trusted_tester` | Yes | Yes — entitlement only |

Teams tables exist (T0). PR 10 makes the repo the source of truth for their shape and
RLS, and adds the read model and the team entitlement. PR 11 adds the create and
invite routes, so the flag is now enforced on the server; no screen reads it yet. Admins never receive RLS paths to
other users’ personal tasks.

### Team entitlement (PR 10)

- `resolveEntitlements().canCreateTeam` is true for a paid account (including the
  past-due grace window).
- `lib/teams/entitlements.ts` sets the provisional plan: one team, five active
  seats. Seats are counted from active memberships plus the owner, who always
  holds one seat even with no membership row; an invite that nobody accepted is
  not a seat.
- Seats stay entitlement-only. No Stripe object is created for a team.
- PR 16 can change the two numbers in `TEAM_PLAN` in one place.

## Env (app)

```
STRIPE_SECRET_KEY=
STRIPE_WEBHOOK_SECRET=
STRIPE_PRICE_MONTHLY=
STRIPE_PRICE_YEARLY=
NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=   # optional until Elements
NEXT_PUBLIC_APP_URL=https://app.dokkit.space
# Leave NEXT_PUBLIC_PLAN_GATES_OPEN unset: the billing gate is ON by default.
```

## Pricing and gate

- Monthly: NZD $12/month with a 14 day free trial.
- Yearly: NZD $99/year (about 30% off).
- Billing gate is ON by default. Set `NEXT_PUBLIC_PLAN_GATES_OPEN=true` only to
temporarily open every gate without changing billing state.
- Owner bypass: `mkuhtze@gmail.com` (user id
`08939142-f781-44d6-833c-6d1a4f21774d`) always keeps full access and admin
console access in code.
- Trial ended or lapsed: Pro writes lock, existing data stays readable and
never deleted, capture to Today is never blocked. The billing page shows the
calm upgrade screen with both prices.

## Stripe

1. Create Product + monthly Price (NZD 12.00) → `STRIPE_PRICE_MONTHLY`
2. Add yearly Price (NZD 99.00) → `STRIPE_PRICE_YEARLY`
3. Webhook → `https://<app>/api/billing/webhook`
   - `checkout.session.completed`
   - `customer.subscription.created|updated|deleted`
   - `invoice.paid`, `invoice.payment_failed`
4. Enable Customer Portal (invoices, cancel, payment method)

## Apply migration

Run `supabase/migrations/20260925_billing_and_teams.sql` in Supabase SQL editor.

## npm

```bash
npm install stripe
```

Use a Stripe API version compatible with the installed SDK (adjust `apiVersion` in `lib/billing/stripe.ts` if needed).

## Permission rules

See [TEAMS_PERMISSION_MATRIX.md](./TEAMS_PERMISSION_MATRIX.md) before building team
jobs or task offers. It fixes who reads what, and what stays private.

## Next phases

- B3: Gate Meetings UI with `resolveEntitlements`
- B4: dokkit-site pricing page
- T1–T4: team invite, capabilities, team jobs, task offers
- T5: seat billing
