/** User-facing label for wallet_deposits.method in transaction and admin lists */
export function depositMethodLabel(method: string | undefined | null): string {
  const m = (method ?? '').trim().toLowerCase();
  switch (m) {
    case 'card':
      return 'Card';
    case 'bank_transfer':
      return 'Bank Transfer';
    case 'payout':
      return 'Accrued earnings';
    case 'payout_ledger':
      return 'Payment recorded (Dots)';
    default:
      return m ? m.replace(/_/g, ' ') : 'Deposit';
  }
}
