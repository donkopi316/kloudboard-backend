# Payout funding and defaults

## Default project mode

New projects default to **`payout_mode = accrual`** (freelancer funds accrue in Kloudboard; they withdraw via Dots separately). Existing projects keep their stored mode until changed in the economy UI.

Optional env **`PAYOUT_DEFAULT_MODE`** (`immediate` or `accrual`): when a project row has no valid `payout_mode`, the backend uses this value, then falls back to the product default in `payout-product-defaults.ts`.

## Immediate payout funding

For projects with `payout_mode = immediate`, executing payouts through `POST /api/projects/:projectId/economy/payout-lines/payout` must use a **funded** path:

- **`payment_method: wallet`** (API default when omitted) — debits the owner’s Kloudboard wallet via `WalletService.debitForPayout` before routing to Dots.
- **Card** — use `POST .../payout-lines/payout-with-card` with a completed Stripe payment intent (no wallet debit).

**Unfunded `payment_method: dots`** is **rejected** with `400 Bad Request` for both immediate and accrual modes (unless `PAYOUT_ALLOW_UNFUNDED_DOTS` is set for development).

Dots webhook vs polling sync: see [DOTS_RECONCILIATION.md](./DOTS_RECONCILIATION.md).

## Development escape hatch

Set **`PAYOUT_ALLOW_UNFUNDED_DOTS`** to `1`, `true`, or `yes` to allow execution with `payment_method: dots` without owner funding (e.g. local testing only). Applies to **both** payout modes. Do not enable in production.

## Accrual mode funding

`payout_mode = accrual` uses an early return in `EconomyService.executePayoutLines`. The owner must still use a **funded** path: **`payment_method: wallet`** (debits the owner wallet before freelancer accrual credits) or **`card_direct`** via `POST .../payout-lines/payout-with-card` after a successful Stripe payment intent. Unfunded **`dots`** is blocked by the same guard as immediate mode.

## Freelancer wallet balance

`WalletService.getBalance` counts only **withdrawable** deposit methods: `bank_transfer`, `card`, and `payout` (accrual credits).

When a payment is settled **via Dots** in immediate mode (direct `sendPayout` or after a payout link is claimed), `notifyFreelancerOfPayout` records a **`payout_ledger`** deposit for history / “My Earnings” display. Those rows **do not** increase withdrawable balance, avoiding double-counting against `freelancerWithdrawViaDots`.

## Payout notification email and PDF invoice

`sendPayoutNotificationEmail` retries PDF generation up to **three** times. If generation still fails, the email is **not** sent (returns `invoice_pdf_failed`), except when **`PAYOUT_EMAIL_ALLOW_WITHOUT_INVOICE=1`** is set (emergency ops only; body notes that the invoice could not be attached).

Payment may already be complete in Dots when the email fails. `EconomyService.notifyFreelancerOfPayout` logs at **error** level when `error=invoice_pdf_failed` (includes `projectId` and `payoutLineId` in the message), and **error** level on thrown exceptions; other Resend failures log at **warn**. Alert on these patterns in production (e.g. log drain, Sentry) so ops can follow up with a manual invoice if needed.

## Link-created email

When a Dots payout link is issued (`link_sent`), `createPayoutLink` requests **Dots email delivery** to the freelancer. Kloudboard also sends **`sendPayoutLinkCreatedEmail`** via Resend by default (in addition to in-app `notifyFreelancerPayoutLinkSent`). Copy differs for first-time payout setup vs returning recipients.

Set **`PAYOUT_LINK_SEND_KLOUDBOARD_EMAIL`** to **`0`**, **`false`**, **`no`**, or **`off`** to **skip** the Kloudboard link-created email and avoid duplicate mail; ensure freelancers still receive Dots’ email (current integration always uses email delivery on the Dots side). When unset or any other value, Kloudboard email is **enabled**.
