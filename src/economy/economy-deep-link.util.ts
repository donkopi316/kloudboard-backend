/**
 * Path-only deep links for Economy (must match frontend ECONOMY_DEEP_LINK).
 */
export function buildEconomyPath(projectId: string, payoutLineId?: string): string {
  const q = new URLSearchParams();
  q.set('projectId', projectId);
  if (payoutLineId?.trim()) {
    q.set('payoutLineId', payoutLineId.trim());
  }
  return `/economy?${q.toString()}`;
}

export function buildEconomyAbsoluteUrl(
  appBaseUrl: string | undefined,
  projectId: string,
  payoutLineId?: string,
): string {
  const base = (appBaseUrl ?? 'http://localhost:3000').replace(/\/$/, '');
  return `${base}${buildEconomyPath(projectId, payoutLineId)}`;
}
