/**
 * Documented product defaults for payout flows (align with stakeholder decisions).
 * Change behavior via DB (`projects.payout_mode`) and env (`PAYOUT_LINK_*`), not by editing these constants alone.
 */
export const PAYOUT_PRODUCT_DEFAULTS = {
  /** Default when `projects.payout_mode` is null */
  PROJECT_PAYOUT_MODE: 'immediate' as const,
  /** First reminder after N hours in `link_sent` */
  UNCLAIMED_REMINDER_HOURS_DEFAULT: 72,
  /** Max Kloudboard reminder emails per payout line */
  MAX_UNCLAIMED_REMINDERS_DEFAULT: 1,
} as const;
