import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { ConfigService } from '@nestjs/config';
import { SupabaseService } from '../supabase/supabase.service';
import { DotsService } from '../dots/dots.service';
import { EmailService } from '../email/email.service';

@Injectable()
export class PayoutLinkRemindersService {
  private readonly logger = new Logger(PayoutLinkRemindersService.name);

  constructor(
    private readonly supabaseService: SupabaseService,
    private readonly dotsService: DotsService,
    private readonly emailService: EmailService,
    private readonly configService: ConfigService,
  ) {}

  /** Hourly: send Kloudboard reminder emails for payout links that remain unclaimed past the configured delay. */
  @Cron('0 * * * *', { timeZone: 'UTC' })
  async runHourly(): Promise<void> {
    try {
      await this.processUnclaimedReminders();
    } catch (err) {
      this.logger.warn(
        'processUnclaimedReminders failed:',
        err instanceof Error ? err.message : err,
      );
    }
  }

  async processUnclaimedReminders(): Promise<void> {
    const hoursRaw = this.configService.get<string>('PAYOUT_LINK_UNCLAIMED_REMINDER_HOURS');
    const hours = Math.max(1, Number(hoursRaw ?? '72') || 72);
    const maxReminders = Math.max(
      1,
      Number(this.configService.get<string>('PAYOUT_LINK_MAX_REMINDERS') ?? '1') || 1,
    );
    const thresholdMs = hours * 60 * 60 * 1000;
    const cutoffIso = new Date(Date.now() - thresholdMs).toISOString();

    const service = this.supabaseService.getServiceClient();
    const { data: rows, error } = await service
      .from('payout_lines')
      .select(
        'id, freelancer_email, freelancer_name, amount, currency, dots_payout_link_id, link_sent_at, unclaimed_reminder_count, project_id',
      )
      .eq('status', 'link_sent')
      .not('dots_payout_link_id', 'is', null)
      .not('link_sent_at', 'is', null)
      .lt('link_sent_at', cutoffIso)
      .lt('unclaimed_reminder_count', maxReminders);

    if (error) {
      this.logger.warn('payout_lines query failed:', error.message);
      return;
    }
    if (!rows?.length) return;

    for (const row of rows) {
      const r = row as {
        id: string;
        freelancer_email?: string | null;
        freelancer_name?: string | null;
        amount: number;
        currency?: string | null;
        dots_payout_link_id: string;
        link_sent_at: string;
        unclaimed_reminder_count?: number | null;
        project_id: string;
      };
      const count = r.unclaimed_reminder_count ?? 0;
      if (count >= maxReminders) continue;
      if (!r.freelancer_email?.trim()) continue;

      const { data: proj } = await service
        .from('projects')
        .select('name')
        .eq('id', r.project_id)
        .maybeSingle();
      const projectName = (proj?.name as string) ?? 'Project';

      let linkUrl: string | undefined;
      try {
        const pl = await this.dotsService.getPayoutLink(r.dots_payout_link_id);
        linkUrl = pl.url;
      } catch {
        /* optional */
      }

      const amountStr = new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: r.currency ?? 'USD',
      }).format(Number(r.amount));

      const result = await this.emailService.sendPayoutLinkUnclaimedReminderEmail({
        to: r.freelancer_email.trim(),
        recipientName: r.freelancer_name?.trim() || undefined,
        amount: amountStr,
        projectName,
        payoutLineId: r.id,
        dotsLinkUrl: linkUrl,
        projectId: r.project_id,
      });

      if (result.success) {
        const { error: updErr } = await service
          .from('payout_lines')
          .update({
            unclaimed_reminder_sent_at: new Date().toISOString(),
            unclaimed_reminder_count: count + 1,
          })
          .eq('id', r.id)
          .eq('status', 'link_sent');
        if (updErr) {
          this.logger.warn(`Failed to update reminder fields for ${r.id}:`, updErr.message);
        }
      }
    }
  }
}
