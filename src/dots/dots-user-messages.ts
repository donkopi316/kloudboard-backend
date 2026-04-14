/**
 * Turns raw Dots API error text into short messages suitable for HTTP responses and toasts.
 */
export function formatDotsPayoutApiError(status: number, rawMessage: string): string {
  const msg = (rawMessage ?? '').trim();
  const lower = msg.toLowerCase();

  if (
    (status === 403 || status === 400) &&
    lower.includes('wallet balance is insufficient')
  ) {
    if (lower.includes('funding_source') || lower.includes('funding source')) {
      return (
        'There is not enough money in your payout account for this amount. ' +
        'Add funds in your Dots dashboard, or set up bank (ACH) funding there so payouts can pull from your bank when the balance is low.'
      );
    }
    return (
      'There is not enough money in your payout account for this amount. ' +
      'Add funds in your Dots dashboard, then try again.'
    );
  }

  if ((status === 401 || status === 403) && !lower.includes('wallet balance')) {
    return 'This payout could not be authorized. Check your payment account in Dots, then try again.';
  }

  if (lower.includes('dots is not configured') || lower.includes('dots_client_id')) {
    return 'Payouts are not fully configured yet. An administrator needs to set up the payment connection.';
  }

  if (lower.includes('dotsuserid is required') || lower.includes('dots_user_id is required')) {
    return 'Recipient payout details are incomplete.';
  }

  const cleaned = msg
    .replace(/^Dots (create payout link|send payout|get payout link) failed \(\d+\):\s*/i, '')
    .trim();

  if (cleaned && cleaned.length < 400 && !/^[{\[]/.test(cleaned)) {
    return cleaned;
  }

  return 'Something went wrong while sending this payout. Please try again.';
}
