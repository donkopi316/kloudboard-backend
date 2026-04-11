import { Logger } from '@nestjs/common';
import { DotsService } from '../dots/dots.service';

export type PayoutLineForDotsRouting = {
  id: string;
  amount: number;
  currency?: string;
  freelancer_email: string;
  freelancer_name?: string | null;
  freelancer_user_id?: string | null;
};

export type FreelancerDotsInfo = {
  dots_user_id: string | null;
  bank_details_completed_at: string | null;
  email: string | null;
};

export type ImmediateDotsLinkResult = {
  lineId: string;
  dotsPayoutLinkId: string;
  url?: string | null;
};

/**
 * Dots payout routing for **immediate** project mode (after wallet/card debits when applicable).
 *
 * **Fallback policy:** `sendPayout` targets an onboarded Dots user directly. If that call fails
 * (network/API/user state), we **explicitly** create a payout link so the freelancer can still
 * claim — this is Kloudboard’s retry path and is separate from any internal behavior Dots may
 * apply inside `sendPayout` for edge cases.
 */
export async function routeImmediateDotsPayoutLines(params: {
  lines: PayoutLineForDotsRouting[];
  projectName: string;
  freelancerDotsMap: Map<string, FreelancerDotsInfo>;
  dotsService: DotsService;
  log?: Logger;
}): Promise<{
  directPaidLineIds: string[];
  linkSentLineIds: string[];
  linkResults: ImmediateDotsLinkResult[];
}> {
  const { lines, projectName, freelancerDotsMap, dotsService, log } = params;

  const directPaidLineIds: string[] = [];
  const linkSentLineIds: string[] = [];
  const linkResults: ImmediateDotsLinkResult[] = [];

  for (const line of lines) {
    const amountCents = Math.round(Number(line.amount) * 100);
    const freelancerInfo = line.freelancer_user_id
      ? freelancerDotsMap.get(line.freelancer_user_id)
      : null;

    const isReturningFreelancer =
      freelancerInfo?.dots_user_id?.trim() && freelancerInfo?.bank_details_completed_at;

    if (isReturningFreelancer) {
      try {
        await dotsService.sendPayout({
          dotsUserId: freelancerInfo!.dots_user_id!,
          amountCents,
          message: `Payment of $${(amountCents / 100).toFixed(2)} from ${projectName}`,
        });
        directPaidLineIds.push(line.id);
      } catch (err) {
        log?.warn(
          `[routeImmediateDotsPayoutLines] sendPayout failed for ${line.id}, falling back to payout link: ${err instanceof Error ? err.message : err}`,
        );
        const result = await dotsService.createPayoutLink({
          amountCents,
          currency: line.currency ?? 'USD',
          recipientEmail: line.freelancer_email.trim(),
          recipientFirstName: line.freelancer_name ?? undefined,
        });
        linkResults.push({ lineId: line.id, dotsPayoutLinkId: result.id, url: result.url ?? null });
        linkSentLineIds.push(line.id);
      }
    } else {
      const result = await dotsService.createPayoutLink({
        amountCents,
        currency: line.currency ?? 'USD',
        recipientEmail: line.freelancer_email.trim(),
        recipientFirstName: line.freelancer_name ?? undefined,
      });
      linkResults.push({ lineId: line.id, dotsPayoutLinkId: result.id, url: result.url ?? null });
      linkSentLineIds.push(line.id);
    }
  }

  return { directPaidLineIds, linkSentLineIds, linkResults };
}
