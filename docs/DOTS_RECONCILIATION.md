# Dots payout link reconciliation

## Webhooks (primary)

Dots notifies Kloudboard via Svix-signed HTTP webhooks under [`EconomyDotsWebhookController`](../src/economy/economy-dots-webhook.controller.ts):

- **`POST /api/webhooks/dots/payout-link-claimed`** — when a freelancer claims a payout link, the handler resolves `payout_link_id` from the payload and calls `EconomyService.markPayoutLinesAsPaidByDotsLinkId`. That update is **idempotent** for matching `dots_payout_link_id` and `link_sent` rows.

Configure **`DOTS_WEBHOOK_SECRET`** for Svix verification.

## Polling sync (backfill / cron)

`EconomyService.syncLinkSentPayoutsFromDots(projectId)` loads `link_sent` rows, calls Dots `GET /payout-links/:id`, and transitions lines to **paid** or **denied** from Dots status. Use when webhooks were missed or for maintenance.

## Local / unsigned testing

Without `DOTS_WEBHOOK_SECRET`, webhooks require **`DOTS_ALLOW_UNSIGNED_WEBHOOKS=true`** (or `1`) to accept raw JSON bodies. In **production**, unsigned webhooks are rejected unless that escape hatch is set (not recommended).

See also [PAYOUT_FUNDING.md](./PAYOUT_FUNDING.md) for immediate-mode funding rules.
