# Phase 3 — Full in-app payout flow (partner review)

Replacing hosted partner steps with a fully native UX is a **separate initiative** from Phase 1 deep links. Before scheduling engineering work, review the current payment partner (Dots) capabilities and constraints.

## Checklist

- [ ] **Embedded or hosted flows** — What flows must remain on the partner’s domain for KYC / compliance?
- [ ] **Webhooks** — Which events are authoritative for `link_sent`, `paid`, `denied`, and how they map to `payout_lines.status`.
- [ ] **Payout links** — Lifecycle (expiry, resend), and whether claim URLs can be retrieved in-app via API (see `getPayoutLineClaimUrl`).
- [ ] **Direct pay** — Requirements for saved payout methods and idempotency.
- [ ] **Sandbox / test** — How to run end-to-end tests without production money movement.

## Outcome

Document go/no-go for “native-first” UX and a minimal vertical slice (e.g. first-time recipient onboarding) if approved.
