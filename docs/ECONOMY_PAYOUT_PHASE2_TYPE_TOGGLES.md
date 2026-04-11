# Phase 2 — Type-specific payout toggles (pending product spec)

**Funding (immediate mode):** See [PAYOUT_FUNDING.md](./PAYOUT_FUNDING.md). Immediate payouts require wallet or card funding; unfunded `dots` is rejected unless `PAYOUT_ALLOW_UNFUNDED_DOTS` is set for development.

**Dots webhooks:** See [DOTS_RECONCILIATION.md](./DOTS_RECONCILIATION.md).

This initiative is **blocked on stakeholder agreement**. Do not ship admin UI or API validation for per-type rules until the matrix below is approved.

## Dimensions to decide

- **Payout mode** — Already exists at project level (`payout_mode` / immediate vs accrual). Confirm whether “types” (one-off vs recurring vs bonus) need **additional** flags or derive from existing `payout_lines.metadata`.
- **Item categories** — Which user-visible “types” exist (task completion, recurring schedule, manual bonus) and which combinations are valid with each payout mode.
- **Partner behavior** — Whether some types must always use Dots direct pay vs payout link for compliance.

## Deliverables after spec

- Admin surface (likely Team / Economy) for allowed combinations.
- API validation when creating or executing payout lines.
- Migration strategy for existing rows if rules change.
