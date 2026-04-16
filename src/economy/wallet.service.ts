import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Stripe from 'stripe';
import { SupabaseService } from '../supabase/supabase.service';
import { DotsService } from '../dots/dots.service';

export type DepositMethod = 'bank_transfer' | 'card' | 'payout' | 'payout_ledger';

/** Deposit methods that count toward withdrawable balance (excludes ledger-only Dots-settled rows). */
export const WITHDRAWABLE_DEPOSIT_METHODS: DepositMethod[] = ['bank_transfer', 'card', 'payout'];

/**
 * Dots deposit errors that indicate server/env misconfiguration (wrong app id, UUID, etc.).
 * These should be 400 so ops can distinguish from transient 500s.
 */
function isDotsDepositConfigurationError(message: string): boolean {
  if (!message) return false;
  if (message.includes('Dots deposit requires the app UUID')) return true;
  if (message.includes('not the publishable key')) return true;
  if (/invalid uuid/i.test(message)) return true;
  return false;
}

/** Dots returned 5xx or generic "unknown error" — upstream / provider issue, not our DB. */
function isDotsDepositUpstreamError(message: string): boolean {
  if (!message) return false;
  if (/unknown error occurred/i.test(message)) return true;
  if (/Dots deposit failed \((?:500|502|503|504)\)/.test(message)) return true;
  return false;
}

export interface CreateDepositParams {
  amountCents: number;
  /** Owner add-funds only; freelancer accrual uses service inserts on `wallet_deposits`. */
  method: 'bank_transfer' | 'card';
  note?: string;
}

export interface DepositRecord {
  id: string;
  user_id: string;
  amount_cents: number;
  method: string;
  note: string | null;
  status: string;
  created_at: string;
  dots_transfer_id?: string | null;
}

export interface FundingSourceRecord {
  id: string;
  user_id: string;
  type: string;
  display_name: string | null;
  last4: string | null;
  metadata: unknown;
  created_at: string;
}

export interface CreateWithdrawalParams {
  amountCents: number;
  note?: string;
}

export interface WithdrawalRecord {
  id: string;
  user_id: string;
  amount_cents: number;
  note: string | null;
  status: string;
  created_at: string;
  dots_transfer_id?: string | null;
}

export interface PayoutDebitRecord {
  id: string;
  user_id: string;
  amount_cents: number;
  payout_line_id: string;
  project_id: string;
  created_at: string;
  freelancer_name?: string | null;
}

@Injectable()
export class WalletService {
  private readonly logger = new Logger(WalletService.name);
  private readonly stripe: Stripe | null;

  constructor(
    private readonly supabaseService: SupabaseService,
    private readonly dotsService: DotsService,
    private readonly configService: ConfigService,
  ) {
    const secretKey = this.configService.get<string>('STRIPE_SECRET_KEY')?.trim();
    this.stripe = secretKey ? new Stripe(secretKey) : null;
  }

  /**
   * Create a wallet deposit request (add funds). For both bank_transfer and card, calls Dots
   * deposit API so the deposit appears on the dots.dev dashboard (bank uses ACH; card is
   * recorded the same way for ledger visibility).
   */
  async createDeposit(userId: string, params: CreateDepositParams, accessToken?: string): Promise<DepositRecord> {
    if (!params.amountCents || params.amountCents <= 0) {
      throw new BadRequestException('Amount must be a positive number');
    }
    const method = params.method === 'bank_transfer' || params.method === 'card' ? params.method : 'bank_transfer';

    if (method === 'bank_transfer') {
      const linked = await this.isAppAchLinkedForUser(userId);
      if (!linked) {
        throw new BadRequestException(
          'No payment method registered. Link your app bank account before adding funds via bank transfer.',
        );
      }
    }

    const supabase = accessToken
      ? await this.supabaseService.getAuthenticatedClient(accessToken)
      : this.supabaseService.getClient();

    const { data, error } = await supabase
      .from('wallet_deposits')
      .insert({
        user_id: userId,
        amount_cents: params.amountCents,
        method,
        note: params.note?.trim() || null,
        status: 'pending',
      })
      .select('id, user_id, amount_cents, method, note, status, created_at, dots_transfer_id')
      .single();

    if (error) {
      throw new InternalServerErrorException(`Failed to create deposit: ${error.message}`);
    }

    const record = data as DepositRecord;

    try {
      const { transferId, status } = await this.dotsService.depositToAppWallet(
        params.amountCents,
        record.id,
      );
      if (status === 'skipped') {
        // Org keys not set: deposit recorded locally only; no Dots API call.
        record.status = 'pending';
      } else {
        // Mirror Dots status more closely: only treat explicit "completed" as completed.
        // "created" or "pending" remain pending until a later sync updates them.
        const nextStatus = status === 'completed' ? 'completed' : 'pending';
        const { error: updateError } = await supabase
          .from('wallet_deposits')
          .update({
            dots_transfer_id: transferId || null,
            status: nextStatus,
          })
          .eq('id', record.id);
        if (updateError) {
          this.logger.error(
            `Failed to persist wallet deposit status for ${record.id}: ${updateError.message}`,
          );
          throw new InternalServerErrorException(
            `Deposit recorded with Dots but failed to update database: ${updateError.message}`,
          );
        }
        record.dots_transfer_id = transferId || null;
        record.status = nextStatus;
      }
    } catch (dotsErr: unknown) {
      const errMessage = dotsErr instanceof Error ? dotsErr.message : 'Deposit failed';
      this.logger.error(`Wallet deposit Dots API error: ${errMessage}`);
      await supabase
        .from('wallet_deposits')
        .update({ status: 'failed' })
        .eq('id', record.id);
      record.status = 'failed';
      const message = errMessage.includes('Dots deposit failed') ? errMessage : `Deposit failed: ${errMessage}`;
      if (/no payment method registered|payment method.*registered/i.test(errMessage)) {
        throw new BadRequestException(message);
      }
      if (isDotsDepositConfigurationError(errMessage)) {
        throw new BadRequestException(
          'Dots ACH is misconfigured on the server: set DOTS_APP_ID to your Dots app UUID (Dashboard → App, not pk_dev_/pk_live_). ' +
            'Set DOTS_ORG_CLIENT_ID and DOTS_ORG_API_KEY for org API access. ' +
            `Detail: ${message}`,
        );
      }
      if (isDotsDepositUpstreamError(errMessage)) {
        throw new BadGatewayException(
          'The payment provider (Dots) could not complete this deposit. ' +
            'In the Dots dashboard, confirm this app has a bank account linked for the app wallet and that DOTS_ORG_CLIENT_ID / DOTS_ORG_API_KEY belong to the same Dots organization as this app. ' +
            'Retry later or contact Dots support if it persists. ' +
            `Detail: ${message}`,
        );
      }
      throw new InternalServerErrorException(message);
    }

    return record;
  }

  /**
   * Create a Stripe PaymentIntent for a card-funded wallet deposit. Returns client_secret for frontend confirmCardPayment.
   * Requires STRIPE_SECRET_KEY. Amount is in cents.
   */
  async createPaymentIntentForCardDeposit(
    userId: string,
    amountCents: number,
  ): Promise<{ clientSecret: string; paymentIntentId: string }> {
    if (!this.stripe) {
      throw new BadRequestException(
        'Card payments are not configured. Set STRIPE_SECRET_KEY to enable card deposits.',
      );
    }
    if (!amountCents || amountCents < 100) {
      throw new BadRequestException('Amount must be at least $1.00 (100 cents).');
    }
    const paymentIntent = await this.stripe.paymentIntents.create({
      amount: amountCents,
      currency: 'usd',
      automatic_payment_methods: { enabled: true },
      metadata: { wallet_deposit_user_id: userId, suppress_receipt: 'true' },
    });
    const clientSecret = paymentIntent.client_secret;
    const paymentIntentId = paymentIntent.id;
    if (!clientSecret || !paymentIntentId) {
      throw new InternalServerErrorException('Stripe did not return client_secret or id');
    }
    return { clientSecret, paymentIntentId };
  }

  /**
   * After the client has confirmed the PaymentIntent with Stripe, create the wallet_deposits row and credit the user.
   * Verifies the PaymentIntent is succeeded and amount matches.
   */
  async createDepositFromStripePaymentIntent(
    userId: string,
    paymentIntentId: string,
    note?: string,
  ): Promise<DepositRecord> {
    if (!this.stripe) {
      throw new BadRequestException('Card payments are not configured.');
    }
    const paymentIntent = await this.stripe.paymentIntents.retrieve(paymentIntentId);
    if (paymentIntent.metadata?.wallet_deposit_user_id !== userId) {
      throw new BadRequestException('PaymentIntent does not belong to this user.');
    }
    if (paymentIntent.status !== 'succeeded') {
      throw new BadRequestException(
        `Payment not completed (status: ${paymentIntent.status}). Confirm the payment on the client first.`,
      );
    }
    const amountCents = paymentIntent.amount;
    const supabase = this.supabaseService.getServiceClient();

    const { data, error } = await supabase
      .from('wallet_deposits')
      .insert({
        user_id: userId,
        amount_cents: amountCents,
        method: 'card',
        note: note?.trim() || null,
        status: 'completed',
      })
      .select('id, user_id, amount_cents, method, note, status, created_at, dots_transfer_id')
      .single();

    if (error) {
      this.logger.error(`Stripe deposit insert failed: ${error.message}`);
      throw new InternalServerErrorException(`Failed to record deposit: ${error.message}`);
    }
    this.logger.log(`Wallet card deposit created depositId=${(data as DepositRecord).id} paymentIntentId=${paymentIntentId}`);
    return data as DepositRecord;
  }

  /**
   * Verify that a Stripe PaymentIntent has succeeded and belongs to the given user.
   * Does NOT create a wallet deposit — used for card-direct payout where funds
   * go straight to the freelancer without touching the owner's wallet.
   */
  async verifyStripePaymentIntent(
    userId: string,
    paymentIntentId: string,
  ): Promise<{ succeeded: boolean; amountCents: number }> {
    if (!this.stripe) {
      throw new BadRequestException('Card payments are not configured.');
    }
    const paymentIntent = await this.stripe.paymentIntents.retrieve(paymentIntentId);
    if (paymentIntent.metadata?.wallet_deposit_user_id !== userId) {
      throw new BadRequestException('PaymentIntent does not belong to this user.');
    }
    return {
      succeeded: paymentIntent.status === 'succeeded',
      amountCents: paymentIntent.amount,
    };
  }

  /**
   * Create a wallet withdrawal (transfer money out). Calls Dots withdraw API so it appears on dots.dev Transfers dashboard.
   */
  async createWithdrawal(userId: string, params: CreateWithdrawalParams, accessToken?: string): Promise<WithdrawalRecord> {
    if (!params.amountCents || params.amountCents <= 0) {
      throw new BadRequestException('Amount must be a positive number');
    }
    const supabase = accessToken
      ? await this.supabaseService.getAuthenticatedClient(accessToken)
      : this.supabaseService.getClient();

    const { data, error } = await supabase
      .from('wallet_withdrawals')
      .insert({
        user_id: userId,
        amount_cents: params.amountCents,
        note: params.note?.trim() || null,
        status: 'pending',
      })
      .select('id, user_id, amount_cents, note, status, created_at, dots_transfer_id')
      .single();

    if (error) {
      throw new InternalServerErrorException(`Failed to create withdrawal: ${error.message}`);
    }

    const record = data as WithdrawalRecord;

    // Call Dots API in background so the HTTP response returns quickly; status will be updated via sync or next load.
    this.dotsService
      .withdrawFromAppWallet(params.amountCents, record.id)
      .then(async ({ transferId, status }) => {
        if (status === 'skipped') {
          await supabase
            .from('wallet_withdrawals')
            .update({ status: 'completed' })
            .eq('id', record.id);
        } else {
          // Match deposit semantics: only explicit "completed" is done. "created"/"pending"
          // stay pending until a later sync confirms completion — otherwise we'd mark funds
          // as sent before Dots has actually processed the transfer.
          const completedStatus = status === 'completed' ? 'completed' : 'pending';
          await supabase
            .from('wallet_withdrawals')
            .update({
              dots_transfer_id: transferId || null,
              status: completedStatus,
            })
            .eq('id', record.id);
        }
      })
      .catch(async (dotsErr: unknown) => {
        const errMessage = dotsErr instanceof Error ? dotsErr.message : 'Withdrawal failed';
        this.logger.error(`Wallet withdrawal Dots API error: ${errMessage}`);
        await supabase
          .from('wallet_withdrawals')
          .update({ status: 'failed' })
          .eq('id', record.id);
      });

    return record;
  }

  /**
   * List wallet withdrawals for the user.
   */
  async getWithdrawals(userId: string, accessToken?: string): Promise<WithdrawalRecord[]> {
    const supabase = accessToken
      ? await this.supabaseService.getAuthenticatedClient(accessToken)
      : this.supabaseService.getClient();

    const { data, error } = await supabase
      .from('wallet_withdrawals')
      .select('id, user_id, amount_cents, note, status, created_at, dots_transfer_id')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });

    if (error) {
      throw new InternalServerErrorException(`Failed to fetch withdrawals: ${error.message}`);
    }
    return (data ?? []) as WithdrawalRecord[];
  }

  /**
   * Delete a wallet deposit. User can only delete their own.
   */
  async deleteDeposit(userId: string, depositId: string, accessToken?: string): Promise<void> {
    const supabase = accessToken
      ? await this.supabaseService.getAuthenticatedClient(accessToken)
      : this.supabaseService.getClient();

    const { error } = await supabase
      .from('wallet_deposits')
      .delete()
      .eq('id', depositId)
      .eq('user_id', userId);

    if (error) {
      throw new InternalServerErrorException(`Failed to delete deposit: ${error.message}`);
    }
  }

  /**
   * Delete a wallet withdrawal. User can only delete their own.
   */
  async deleteWithdrawal(userId: string, withdrawalId: string, accessToken?: string): Promise<void> {
    const supabase = accessToken
      ? await this.supabaseService.getAuthenticatedClient(accessToken)
      : this.supabaseService.getClient();

    const { error } = await supabase
      .from('wallet_withdrawals')
      .delete()
      .eq('id', withdrawalId)
      .eq('user_id', userId);

    if (error) {
      throw new InternalServerErrorException(`Failed to delete withdrawal: ${error.message}`);
    }
  }

  /**
   * Sync status of pending wallet deposits and withdrawals from Dots.
   * Fetches each pending transfer from Dots API and updates our DB when status is completed or failed.
   * Uses service client. Returns counts of updated rows.
   */
  async syncTransferStatus(): Promise<{ depositsUpdated: number; withdrawalsUpdated: number }> {
    const supabase = this.supabaseService.getServiceClient();
    let depositsUpdated = 0;
    let withdrawalsUpdated = 0;

    const { data: pendingDeposits } = await supabase
      .from('wallet_deposits')
      .select('id, dots_transfer_id')
      .eq('status', 'pending')
      .not('dots_transfer_id', 'is', null);

    const mapDotsStatus = (s: string): 'completed' | 'failed' | null => {
      const lower = s.toLowerCase();
      if (lower === 'completed' || lower === 'succeeded' || lower === 'done') return 'completed';
      if (lower === 'failed' || lower === 'cancelled' || lower === 'canceled') return 'failed';
      return null;
    };

    // Fetch all pending deposit statuses from Dots in parallel (was sequential and caused 5–12s latency).
    const depositRows = (pendingDeposits ?? []).filter((r) => r.dots_transfer_id?.trim());
    const depositResults = await Promise.all(
      depositRows.map(async (row) => {
        const tid = row.dots_transfer_id!.trim();
        const transfer = await this.dotsService.getTransfer(tid);
        return { row, transfer };
      }),
    );
    for (const { row, transfer } of depositResults) {
      if (!transfer) continue;
      const mapped = mapDotsStatus(transfer.status);
      if (mapped) {
        const { error } = await supabase.from('wallet_deposits').update({ status: mapped }).eq('id', row.id);
        if (!error) depositsUpdated++;
      }
    }

    const { data: pendingWithdrawals } = await supabase
      .from('wallet_withdrawals')
      .select('id, dots_transfer_id')
      .eq('status', 'pending')
      .not('dots_transfer_id', 'is', null);

    // Fetch all pending withdrawal statuses from Dots in parallel.
    const withdrawalRows = (pendingWithdrawals ?? []).filter((r) => r.dots_transfer_id?.trim());
    const withdrawalResults = await Promise.all(
      withdrawalRows.map(async (row) => {
        const tid = row.dots_transfer_id!.trim();
        const transfer = await this.dotsService.getTransfer(tid);
        return { row, transfer };
      }),
    );
    for (const { row, transfer } of withdrawalResults) {
      if (!transfer) continue;
      const mapped = mapDotsStatus(transfer.status);
      if (mapped) {
        const { error } = await supabase.from('wallet_withdrawals').update({ status: mapped }).eq('id', row.id);
        if (!error) withdrawalsUpdated++;
      }
    }

    if (depositsUpdated > 0 || withdrawalsUpdated > 0) {
      this.logger.log(`Wallet sync transfer status: deposits=${depositsUpdated} withdrawals=${withdrawalsUpdated}`);
    }
    return { depositsUpdated, withdrawalsUpdated };
  }

  /**
   * Update wallet deposit/withdrawal status by Dots transfer id (e.g. from Dots webhook).
   * Maps Dots status to our 'completed' | 'failed'. Returns whether a deposit or withdrawal was updated.
   */
  async updateTransferStatusByDotsTransferId(
    dotsTransferId: string,
    status: string,
  ): Promise<{ depositUpdated: boolean; withdrawalUpdated: boolean }> {
    const supabase = this.supabaseService.getServiceClient();
    const tid = dotsTransferId?.trim();
    if (!tid) return { depositUpdated: false, withdrawalUpdated: false };

    const mapDotsStatus = (s: string): 'completed' | 'failed' | null => {
      const lower = s.toLowerCase();
      if (lower === 'completed' || lower === 'succeeded' || lower === 'done') return 'completed';
      if (lower === 'failed' || lower === 'cancelled' || lower === 'canceled') return 'failed';
      return null;
    };
    const mapped = mapDotsStatus(status);
    if (!mapped) return { depositUpdated: false, withdrawalUpdated: false };

    const { error: depError } = await supabase
      .from('wallet_deposits')
      .update({ status: mapped })
      .eq('dots_transfer_id', tid);
    const { error: wdrawError } = await supabase
      .from('wallet_withdrawals')
      .update({ status: mapped })
      .eq('dots_transfer_id', tid);

    const depositUpdated = !depError;
    const withdrawalUpdated = !wdrawError;
    if (depositUpdated || withdrawalUpdated) {
      this.logger.log(
        `Wallet webhook transfer status: dots_transfer_id=${tid} status=${mapped} deposit=${depositUpdated} withdrawal=${withdrawalUpdated}`,
      );
    }
    return { depositUpdated, withdrawalUpdated };
  }

  /**
   * List all wallet deposits and withdrawals with user display info (for cross-reference with Dots dashboard).
   * Uses service client; call only from admin endpoint.
   */
  async getTransfersWithUsers(): Promise<{
    deposits: Array<DepositRecord & { dots_transfer_id: string | null; user_email?: string | null; user_name?: string | null }>;
    withdrawals: Array<WithdrawalRecord & { dots_transfer_id: string | null; user_email?: string | null; user_name?: string | null }>;
  }> {
    const supabase = this.supabaseService.getServiceClient();

    const [depRes, wdrawRes] = await Promise.all([
      supabase
        .from('wallet_deposits')
        .select('id, user_id, amount_cents, method, note, status, created_at, dots_transfer_id')
        .order('created_at', { ascending: false }),
      supabase
        .from('wallet_withdrawals')
        .select('id, user_id, amount_cents, note, status, created_at, dots_transfer_id')
        .order('created_at', { ascending: false }),
    ]);

    if (depRes.error) throw new InternalServerErrorException(`Failed to fetch deposits: ${depRes.error.message}`);
    if (wdrawRes.error) throw new InternalServerErrorException(`Failed to fetch withdrawals: ${wdrawRes.error.message}`);

    const deposits = (depRes.data ?? []) as (DepositRecord & { dots_transfer_id: string | null })[];
    const withdrawals = (wdrawRes.data ?? []) as (WithdrawalRecord & { dots_transfer_id: string | null })[];

    const userIds = [...new Set([...deposits.map((d) => d.user_id), ...withdrawals.map((w) => w.user_id)])];
    const userMap: Record<string, { email: string | null; full_name: string | null }> = {};

    if (userIds.length > 0) {
      const { data: users } = await supabase.from('users').select('id, email, full_name').in('id', userIds);
      for (const u of users ?? []) {
        userMap[u.id] = { email: u.email ?? null, full_name: u.full_name ?? null };
      }
    }

    const withUser = <T extends { user_id: string }>(row: T & { dots_transfer_id?: string | null }) => {
      const u = userMap[row.user_id];
      return {
        ...row,
        dots_transfer_id: row.dots_transfer_id ?? null,
        user_email: u?.email ?? null,
        user_name: u?.full_name ?? null,
      };
    };

    return {
      deposits: deposits.map(withUser),
      withdrawals: withdrawals.map(withUser),
    };
  }

  /**
   * Get user wallet balance in cents.
   * Balance = sum(completed withdrawable deposits) - sum(completed/pending withdrawals) - sum(payout debits).
   * Excludes `payout_ledger` (Dots-settled earnings shown in history but not withdrawable again).
   */
  async getBalance(userId: string): Promise<number> {
    const service = this.supabaseService.getServiceClient();

    const [depositsRes, withdrawalsRes, debitsRes] = await Promise.all([
      service
        .from('wallet_deposits')
        .select('amount_cents')
        .eq('user_id', userId)
        .eq('status', 'completed')
        .in('method', WITHDRAWABLE_DEPOSIT_METHODS),
      service.from('wallet_withdrawals').select('amount_cents').eq('user_id', userId).in('status', ['completed', 'pending']),
      service.from('wallet_payout_debits').select('amount_cents').eq('user_id', userId),
    ]);

    const deposits = (depositsRes.data ?? []) as { amount_cents: number }[];
    const withdrawals = (withdrawalsRes.data ?? []) as { amount_cents: number }[];
    const debits = (debitsRes.data ?? []) as { amount_cents: number }[];

    const sum = (arr: { amount_cents: number }[]) => arr.reduce((s, r) => s + r.amount_cents, 0);
    return Math.max(0, sum(deposits) - sum(withdrawals) - sum(debits));
  }

  /**
   * Debit user wallet for payout lines (pay from wallet). Caller must have checked balance.
   * Inserts one row per payout line. Uses service client (bypasses RLS).
   */
  async debitForPayout(
    userId: string,
    lines: { id: string; amount_cents: number }[],
    projectId: string,
  ): Promise<void> {
    if (!lines.length) return;
    const service = this.supabaseService.getServiceClient();
    const totalCents = lines.reduce((s, l) => s + l.amount_cents, 0);
    const balance = await this.getBalance(userId);
    if (balance < totalCents) {
      throw new BadRequestException(
        `Insufficient wallet balance. Available: $${(balance / 100).toFixed(2)}, required: $${(totalCents / 100).toFixed(2)}`,
      );
    }
    const rows = lines.map((l) => ({
      user_id: userId,
      amount_cents: l.amount_cents,
      payout_line_id: l.id,
      project_id: projectId,
    }));
    const { error } = await service.from('wallet_payout_debits').insert(rows);
    if (error) {
      throw new InternalServerErrorException(`Failed to debit wallet for payout: ${error.message}`);
    }
  }

  /**
   * List payout debits for the user (for wallet dashboard transaction list).
   * Uses service client to join payout_lines for freelancer_name; filters by user_id.
   */
  async getPayoutDebits(userId: string): Promise<PayoutDebitRecord[]> {
    const service = this.supabaseService.getServiceClient();
    const { data: debits, error: debitsError } = await service
      .from('wallet_payout_debits')
      .select('id, user_id, amount_cents, payout_line_id, project_id, created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });

    if (debitsError) {
      if (debitsError.message?.includes('does not exist') || debitsError.message?.includes('relation')) {
        return [];
      }
      throw new InternalServerErrorException(`Failed to fetch payout debits: ${debitsError.message}`);
    }
    const list = (debits ?? []) as PayoutDebitRecord[];
    if (list.length === 0) return list;
    const lineIds = list.map((d) => d.payout_line_id);
    const { data: lines } = await service
      .from('payout_lines')
      .select('id, freelancer_name')
      .in('id', lineIds);
    const nameByLineId = new Map((lines ?? []).map((l: { id: string; freelancer_name?: string | null }) => [l.id, l.freelancer_name ?? null]));
    list.forEach((d) => {
      d.freelancer_name = nameByLineId.get(d.payout_line_id) ?? null;
    });
    return list;
  }

  /**
   * List wallet deposits for the user (for persistent transaction list on wallet page).
   */
  async getDeposits(userId: string, accessToken?: string): Promise<DepositRecord[]> {
    const supabase = accessToken
      ? await this.supabaseService.getAuthenticatedClient(accessToken)
      : this.supabaseService.getClient();

    const { data, error } = await supabase
      .from('wallet_deposits')
      .select('id, user_id, amount_cents, method, note, status, created_at, dots_transfer_id')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });

    if (error) {
      throw new InternalServerErrorException(`Failed to fetch deposits: ${error.message}`);
    }
    return (data ?? []) as DepositRecord[];
  }

  /**
   * Mark a user's pending deposit as completed (e.g. when Dots dashboard shows completed but sync hasn't updated).
   * Only the deposit owner can do this; only pending deposits can be marked completed.
   */
  async markDepositCompleted(userId: string, depositId: string): Promise<DepositRecord> {
    const supabase = this.supabaseService.getServiceClient();
    const { data: row, error: fetchError } = await supabase
      .from('wallet_deposits')
      .select('id, user_id, amount_cents, method, note, status, created_at, dots_transfer_id')
      .eq('id', depositId)
      .single();

    if (fetchError || !row) {
      throw new NotFoundException('Deposit not found');
    }
    if ((row as { user_id: string }).user_id !== userId) {
      throw new NotFoundException('Deposit not found');
    }
    if ((row as { status: string }).status !== 'pending') {
      throw new BadRequestException('Only pending deposits can be marked as completed');
    }

    const { data: updated, error: updateError } = await supabase
      .from('wallet_deposits')
      .update({ status: 'completed' })
      .eq('id', depositId)
      .eq('user_id', userId)
      .select('id, user_id, amount_cents, method, note, status, created_at, dots_transfer_id')
      .single();

    if (updateError || !updated) {
      throw new InternalServerErrorException(`Failed to update deposit: ${updateError?.message ?? 'unknown'}`);
    }
    return updated as DepositRecord;
  }

  /** List saved funding sources (bank/card) for Add Funds. */
  async getFundingSources(userId: string, accessToken?: string): Promise<FundingSourceRecord[]> {
    const supabase = accessToken
      ? await this.supabaseService.getAuthenticatedClient(accessToken)
      : this.supabaseService.getClient();

    const { data, error } = await supabase
      .from('wallet_funding_sources')
      .select('id, user_id, type, display_name, last4, metadata, created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });

    if (error) {
      const msg = error.message ?? '';
      if (msg.includes('schema cache') || msg.includes('could not find') || msg.includes('does not exist')) {
        throw new InternalServerErrorException(
          'Payment methods table is not set up. Run the migration: supabase/migrations/create_wallet_funding_sources.sql in Supabase SQL Editor, or run: node scripts/apply-wallet-funding-sources-migration.js',
        );
      }
      throw new InternalServerErrorException(`Failed to fetch funding sources: ${error.message}`);
    }
    return (data ?? []) as FundingSourceRecord[];
  }

  /** Add a funding source (bank or card). For bank we store last4 only; never store full account/card. */
  async addFundingSource(
    userId: string,
    params: { type: 'bank' | 'card'; display_name?: string; last4?: string; metadata?: Record<string, unknown> },
    accessToken?: string,
  ): Promise<FundingSourceRecord> {
    const supabase = accessToken
      ? await this.supabaseService.getAuthenticatedClient(accessToken)
      : this.supabaseService.getClient();

    const { data, error } = await supabase
      .from('wallet_funding_sources')
      .insert({
        user_id: userId,
        type: params.type,
        display_name: params.display_name?.trim() || null,
        last4: params.last4?.replace(/\D/g, '').slice(-4) || null,
        metadata: params.metadata ?? null,
      })
      .select('id, user_id, type, display_name, last4, metadata, created_at')
      .single();

    if (error) {
      const msg = error.message ?? '';
      if (msg.includes('schema cache') || msg.includes('could not find') || msg.includes('does not exist')) {
        throw new InternalServerErrorException(
          'Payment methods table is not set up. Run the migration: supabase/migrations/create_wallet_funding_sources.sql in Supabase SQL Editor, or run: node scripts/apply-wallet-funding-sources-migration.js',
        );
      }
      throw new InternalServerErrorException(`Failed to add funding source: ${error.message}`);
    }
    return data as FundingSourceRecord;
  }

  /** Remove a funding source (card or bank). User can only delete their own. */
  async deleteFundingSource(
    userId: string,
    fundingSourceId: string,
    accessToken?: string,
  ): Promise<void> {
    const supabase = accessToken
      ? await this.supabaseService.getAuthenticatedClient(accessToken)
      : this.supabaseService.getClient();

    const { error } = await supabase
      .from('wallet_funding_sources')
      .delete()
      .eq('id', fundingSourceId)
      .eq('user_id', userId);

    if (error) {
      const msg = error.message ?? '';
      if (msg.includes('schema cache') || msg.includes('could not find') || msg.includes('does not exist')) {
        throw new InternalServerErrorException(
          'Payment methods table is not set up. Run the migration: supabase/migrations/create_wallet_funding_sources.sql in Supabase SQL Editor, or run: node scripts/apply-wallet-funding-sources-migration.js',
        );
      }
      throw new InternalServerErrorException(`Failed to remove payment method: ${error.message}`);
    }
  }

  /**
   * Record that this user has completed "Link app bank account" (called after Dots add succeeds).
   * Only this user will see "Connected successfully" from getAppAchStatus.
   */
  async recordAppAchLinked(userId: string): Promise<void> {
    const appId = this.configService.get<string>('DOTS_APP_ID')?.trim();
    if (!appId || !userId) return;
    const supabase = this.supabaseService.getServiceClient();
    const { error } = await supabase
      .from('user_app_ach_linked')
      .upsert(
        { app_id: appId, user_id: userId, linked_at: new Date().toISOString() },
        { onConflict: 'app_id,user_id' },
      );
    if (error) {
      this.logger.warn(`Failed to record user app ACH linked: ${error.message}`);
    }
  }

  /** True if this user has completed "Link app bank account" (per-user connected status). */
  async isAppAchLinkedForUser(userId: string): Promise<boolean> {
    const appId = this.configService.get<string>('DOTS_APP_ID')?.trim();
    if (!appId || !userId) return false;
    const supabase = this.supabaseService.getServiceClient();
    const { data, error } = await supabase
      .from('user_app_ach_linked')
      .select('app_id')
      .eq('app_id', appId)
      .eq('user_id', userId)
      .maybeSingle();
    if (error || !data) return false;
    return true;
  }

  /**
   * Per-user "connected" status: true only if this user has completed the link flow.
   * Other users of the same app do not see "Connected successfully".
   */
  async getAppAchStatus(userId: string): Promise<{ connected: boolean }> {
    const connected = await this.isAppAchLinkedForUser(userId);
    return { connected };
  }

  /**
   * Freelancer withdraws accrued Kloudboard wallet balance to their Dots payout method (sendPayout).
   */
  async freelancerWithdrawViaDots(
    userId: string,
    amountCents: number,
    note?: string,
  ): Promise<WithdrawalRecord> {
    if (!amountCents || amountCents <= 0) {
      throw new BadRequestException('Amount must be a positive number');
    }
    const balance = await this.getBalance(userId);
    if (balance < amountCents) {
      throw new BadRequestException(
        `Insufficient wallet balance. Available: $${(balance / 100).toFixed(2)}, required: $${(amountCents / 100).toFixed(2)}`,
      );
    }
    const service = this.supabaseService.getServiceClient();
    const { data: userRow, error: uerr } = await service
      .from('users')
      .select('dots_user_id, bank_details_completed_at')
      .eq('id', userId)
      .maybeSingle();
    if (uerr || !userRow) {
      throw new BadRequestException('User not found');
    }
    const dotsUserId = (userRow as { dots_user_id?: string | null }).dots_user_id?.trim();
    const bankDone = (userRow as { bank_details_completed_at?: string | null }).bank_details_completed_at;
    if (!dotsUserId || !bankDone) {
      throw new BadRequestException(
        'Complete your payout setup (Dots) before withdrawing.',
      );
    }

    const { data: pendingRow, error: insErr } = await service
      .from('wallet_withdrawals')
      .insert({
        user_id: userId,
        amount_cents: amountCents,
        note: note?.trim() || 'Withdrawal via Dots',
        status: 'pending',
      })
      .select('id, user_id, amount_cents, note, status, created_at, dots_transfer_id')
      .single();

    if (insErr || !pendingRow) {
      throw new InternalServerErrorException(
        `Failed to record withdrawal: ${insErr?.message ?? 'unknown'}`,
      );
    }

    const record = pendingRow as WithdrawalRecord;

    try {
      await this.dotsService.sendPayout({
        dotsUserId,
        amountCents,
        message: note?.trim() || 'Withdrawal from Kloudboard wallet',
      });
      const { data: done, error: updErr } = await service
        .from('wallet_withdrawals')
        .update({ status: 'completed' })
        .eq('id', record.id)
        .eq('user_id', userId)
        .select('id, user_id, amount_cents, note, status, created_at, dots_transfer_id')
        .single();
      if (updErr || !done) {
        this.logger.error(
          `Failed to mark freelancer withdrawal completed: ${updErr?.message ?? 'unknown'}`,
        );
        throw new InternalServerErrorException('Payout sent but failed to update withdrawal record');
      }
      return done as WithdrawalRecord;
    } catch (err) {
      await service
        .from('wallet_withdrawals')
        .update({ status: 'failed' })
        .eq('id', record.id)
        .eq('user_id', userId);
      if (err instanceof BadRequestException || err instanceof InternalServerErrorException) {
        throw err;
      }
      const message = err instanceof Error ? err.message : 'Dots payout failed';
      throw new BadRequestException(message);
    }
  }
}
