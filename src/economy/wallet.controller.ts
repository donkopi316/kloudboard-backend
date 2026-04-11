import { Controller, Get, Post, Patch, Delete, Body, UseGuards, Request, Param, HttpException, HttpStatus, Header } from '@nestjs/common';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard';
import { WalletService } from './wallet.service';
import { DotsService } from '../dots/dots.service';
import { extractAccessToken } from '../common/utils/request.util';
import { depositMethodLabel } from './wallet-deposit-labels.util';

@Controller('api/wallet')
@UseGuards(SupabaseAuthGuard)
export class WalletController {
  constructor(
    private readonly walletService: WalletService,
    private readonly dotsService: DotsService,
  ) {}

  @Get('transactions')
  @Header('Cache-Control', 'no-store')
  async getTransactions(@Request() req: any) {
    const accessToken = extractAccessToken(req);
    const userId = req.user?.userId;
    if (!userId) {
      throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
    }

    // Try to sync from Dots, but don't fail the whole endpoint if Dots
    // is not configured or temporarily unavailable.
    try {
      await this.walletService.syncTransferStatus();
    } catch (e: any) {
      // eslint-disable-next-line no-console
      console.warn('[WalletController] syncTransferStatus failed:', e?.message ?? e);
    }

    try {
      const [deposits, withdrawals, payoutDebits] = await Promise.all([
        this.walletService.getDeposits(userId, accessToken),
        this.walletService.getWithdrawals(userId, accessToken),
        this.walletService.getPayoutDebits(userId),
      ]);
      const depositTx = deposits.map((d) => {
        const channel = depositMethodLabel(d.method);
        return {
          id: d.id,
          type: 'deposit' as const,
          amount: d.amount_cents / 100,
          amount_cents: d.amount_cents,
          description: d.note ? `${d.note} (${channel})` : `Deposit via ${channel}`,
          date: d.created_at,
          status: (d.status ?? '').toLowerCase(),
          method: d.method,
        };
      });
      const withdrawalTx = withdrawals.map((w) => ({
        id: w.id,
        type: 'withdrawal' as const,
        amount: w.amount_cents / 100,
        amount_cents: w.amount_cents,
        description: w.note?.trim() || 'Withdrawal to bank account',
        date: w.created_at,
        status: (w.status ?? '').toLowerCase(),
      }));
      const payoutTx = payoutDebits.map((p) => ({
        id: p.id,
        type: 'payout' as const,
        amount: p.amount_cents / 100,
        amount_cents: p.amount_cents,
        description: p.freelancer_name ? `Payout to ${p.freelancer_name}` : 'Payout',
        date: p.created_at,
        status: 'completed',
      }));
      const transactions = [...depositTx, ...withdrawalTx, ...payoutTx].sort(
        (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
      );
      return { transactions };
    } catch (error: any) {
      // If something goes wrong loading transactions, return an empty list
      // instead of throwing so the frontend does not fall back to mock data.
      // eslint-disable-next-line no-console
      console.error('[WalletController] getTransactions failed:', error?.message ?? error);
      return { transactions: [] };
    }
  }

  @Get('admin/transfers')
  async getTransfersWithUsers(@Request() req: any) {
    try {
      if (!req.user?.userId) {
        throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
      }
      const { deposits, withdrawals } = await this.walletService.getTransfersWithUsers();
      return {
        deposits: deposits.map((d) => ({
          id: d.id,
          dots_transfer_id: d.dots_transfer_id,
          amount_cents: d.amount_cents,
          method: d.method,
          method_label: depositMethodLabel(d.method),
          status: d.status,
          created_at: d.created_at,
          user_email: d.user_email,
          user_name: d.user_name,
        })),
        withdrawals: withdrawals.map((w) => ({
          id: w.id,
          dots_transfer_id: w.dots_transfer_id,
          amount_cents: w.amount_cents,
          status: w.status,
          created_at: w.created_at,
          user_email: w.user_email,
          user_name: w.user_name,
        })),
      };
    } catch (error: any) {
      const message = error?.message ?? 'Failed to load transfers';
      const status = error?.status ?? error?.getStatus?.() ?? HttpStatus.INTERNAL_SERVER_ERROR;
      throw new HttpException(message, status);
    }
  }

  @Get('sync-status')
  @Header('Cache-Control', 'no-store')
  async syncTransferStatus(@Request() req: any) {
    try {
      if (!req.user?.userId) {
        throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
      }
      const result = await this.walletService.syncTransferStatus();
      return {
        success: true,
        depositsUpdated: result.depositsUpdated,
        withdrawalsUpdated: result.withdrawalsUpdated,
      };
    } catch (error: any) {
      const message = error?.message ?? 'Failed to sync transfer status';
      const status = error?.status ?? error?.getStatus?.() ?? HttpStatus.INTERNAL_SERVER_ERROR;
      throw new HttpException(message, status);
    }
  }

  @Patch('deposits/:id/complete')
  async markDepositComplete(@Request() req: any, @Param('id') id: string) {
    try {
      const userId = req.user?.userId;
      if (!userId) {
        throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
      }
      if (!id?.trim()) {
        throw new HttpException('Deposit id is required', HttpStatus.BAD_REQUEST);
      }
      const deposit = await this.walletService.markDepositCompleted(userId, id.trim());
      return { success: true, deposit };
    } catch (error: any) {
      const message = error?.message ?? 'Failed to mark deposit as completed';
      const status = error?.status ?? error?.getStatus?.() ?? HttpStatus.INTERNAL_SERVER_ERROR;
      throw new HttpException(message, status);
    }
  }

  @Delete('deposits/:id')
  async deleteDeposit(@Request() req: any, @Param('id') id: string) {
    try {
      const accessToken = extractAccessToken(req);
      const userId = req.user?.userId;
      if (!userId) {
        throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
      }
      if (!id?.trim()) {
        throw new HttpException('Deposit id is required', HttpStatus.BAD_REQUEST);
      }
      await this.walletService.deleteDeposit(userId, id.trim(), accessToken);
      return { success: true };
    } catch (error: any) {
      const message = error?.message ?? 'Failed to delete deposit';
      const status = error?.status ?? error?.getStatus?.() ?? HttpStatus.INTERNAL_SERVER_ERROR;
      throw new HttpException(message, status);
    }
  }

  @Delete('withdrawals/:id')
  async deleteWithdrawal(@Request() req: any, @Param('id') id: string) {
    try {
      const accessToken = extractAccessToken(req);
      const userId = req.user?.userId;
      if (!userId) {
        throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
      }
      if (!id?.trim()) {
        throw new HttpException('Withdrawal id is required', HttpStatus.BAD_REQUEST);
      }
      await this.walletService.deleteWithdrawal(userId, id.trim(), accessToken);
      return { success: true };
    } catch (error: any) {
      const message = error?.message ?? 'Failed to delete withdrawal';
      const status = error?.status ?? error?.getStatus?.() ?? HttpStatus.INTERNAL_SERVER_ERROR;
      throw new HttpException(message, status);
    }
  }

  @Get('funding-sources')
  async getFundingSources(@Request() req: any) {
    try {
      const accessToken = extractAccessToken(req);
      const userId = req.user?.userId;
      if (!userId) {
        throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
      }
      const sources = await this.walletService.getFundingSources(userId, accessToken);
      return { funding_sources: sources };
    } catch (error: any) {
      const message = error?.message ?? 'Failed to load payment methods';
      const status = error?.status ?? error?.getStatus?.() ?? HttpStatus.INTERNAL_SERVER_ERROR;
      throw new HttpException(message, status);
    }
  }

  @Delete('funding-sources/:id')
  async deleteFundingSource(@Request() req: any, @Param('id') id: string) {
    try {
      const accessToken = extractAccessToken(req);
      const userId = req.user?.userId;
      if (!userId) {
        throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
      }
      if (!id?.trim()) {
        throw new HttpException('Funding source id is required', HttpStatus.BAD_REQUEST);
      }
      await this.walletService.deleteFundingSource(userId, id.trim(), accessToken);
      return { success: true };
    } catch (error: any) {
      const message = error?.message ?? 'Failed to remove payment method';
      const status = error?.status ?? error?.getStatus?.() ?? HttpStatus.INTERNAL_SERVER_ERROR;
      throw new HttpException(message, status);
    }
  }

  @Post('funding-sources')
  async addFundingSource(
    @Request() req: any,
    @Body()
    body: {
      type: 'bank' | 'card';
      display_name?: string;
      last4?: string;
      routing_number?: string;
      account_number?: string;
      account_type?: string;
      account_holder_name?: string;
    },
  ) {
    try {
      const accessToken = extractAccessToken(req);
      const userId = req.user?.userId;
      if (!userId) {
        throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
      }
      if (body?.type !== 'bank' && body?.type !== 'card') {
        throw new HttpException('type must be bank or card', HttpStatus.BAD_REQUEST);
      }

      if (body.type === 'bank') {
        const accountNumber = String(body.account_number ?? '').replace(/\D/g, '');
        const last4 = accountNumber.slice(-4);
        const displayName =
          body.display_name?.trim() || (last4 ? `Bank ••••${last4}` : 'Bank account');
        const record = await this.walletService.addFundingSource(
          userId,
          {
            type: 'bank',
            display_name: displayName,
            last4: last4 || undefined,
            metadata: body.account_holder_name
              ? { account_type: body.account_type || 'checking' }
              : undefined,
          },
          accessToken,
        );
        return { funding_source: record };
      }

      const last4 = String(body.last4 ?? '').replace(/\D/g, '').slice(-4);
      const displayName =
        body.display_name?.trim() || (last4 ? `Card ••••${last4}` : 'Card');
      const record = await this.walletService.addFundingSource(
        userId,
        { type: 'card', display_name: displayName, last4: last4 || undefined },
        accessToken,
      );
      return { funding_source: record };
    } catch (error: any) {
      const message = error?.message ?? 'Failed to add payment method';
      const status = error?.status ?? error?.getStatus?.() ?? HttpStatus.INTERNAL_SERVER_ERROR;
      throw new HttpException(message, status);
    }
  }

  @Post('app-ach-account')
  async addAppAchAccount(
    @Request() req: any,
    @Body()
    body: {
      routing_number: string;
      account_number: string;
      account_type: 'checking' | 'savings';
      account_holder_name: string;
    },
  ) {
    try {
      if (!body?.routing_number?.trim() || !body?.account_number?.trim() || !body?.account_holder_name?.trim()) {
        throw new HttpException(
          'Please fill in the account holder name, routing number, and account number.',
          HttpStatus.BAD_REQUEST,
        );
      }
      const userId = req.user?.userId;
      if (!userId) {
        throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
      }
      const result = await this.dotsService.addAppAchAccount({
        routingNumber: body.routing_number.trim(),
        accountNumber: body.account_number.trim(),
        accountType: body.account_type === 'savings' ? 'savings' : 'checking',
        accountHolderName: body.account_holder_name.trim(),
      });
      await this.walletService.recordAppAchLinked(userId);
      return { success: true, id: result?.id };
    } catch (error: any) {
      const message = error?.message ?? 'Failed to link app bank account';
      let status = error?.status ?? error?.getStatus?.();
      if (status == null) {
        const msg = typeof message === 'string' ? message : '';
        if (msg.includes('(404)') || msg.includes('(405)')) status = HttpStatus.BAD_GATEWAY;
        else if (msg.includes('(422)')) status = HttpStatus.UNPROCESSABLE_ENTITY;
        else status = HttpStatus.INTERNAL_SERVER_ERROR;
      }
      throw new HttpException(message, status);
    }
  }

  @Get('app-ach-account/status')
  @Header('Cache-Control', 'no-store')
  async getAppAchAccountStatus(@Request() req: any) {
    try {
      const userId = req.user?.userId;
      if (!userId) {
        throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
      }
      return await this.walletService.getAppAchStatus(userId);
    } catch (error: any) {
      const message = error?.message ?? 'Failed to check app bank account status';
      const status = error?.status ?? error?.getStatus?.() ?? HttpStatus.INTERNAL_SERVER_ERROR;
      throw new HttpException(message, status);
    }
  }

  @Post('freelancer-withdraw-dots')
  async freelancerWithdrawDots(
    @Request() req: any,
    @Body() body: { amount: number; note?: string },
  ) {
    try {
      const userId = req.user?.userId;
      if (!userId) {
        throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
      }
      const amount = Number(body?.amount);
      if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) {
        throw new HttpException('Amount must be a positive number', HttpStatus.BAD_REQUEST);
      }
      const amountCents = Math.round(amount * 100);
      const record = await this.walletService.freelancerWithdrawViaDots(
        userId,
        amountCents,
        body?.note,
      );
      return {
        success: true,
        transaction: {
          id: record.id,
          type: 'withdrawal',
          amount: record.amount_cents / 100,
          amount_cents: record.amount_cents,
          description: record.note?.trim() || 'Withdrawal to your payout method (Dots)',
          date: record.created_at,
          status: record.status,
        },
      };
    } catch (error: any) {
      const message = error?.message ?? 'Withdrawal failed';
      const status = error?.status ?? error?.getStatus?.() ?? HttpStatus.INTERNAL_SERVER_ERROR;
      throw new HttpException(message, status);
    }
  }

  @Post('withdraw')
  async withdraw(
    @Request() req: any,
    @Body() body: { amount: number; note?: string },
  ) {
    try {
      const accessToken = extractAccessToken(req);
      const userId = req.user?.userId;
      if (!userId) {
        throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
      }
      const amount = Number(body?.amount);
      if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) {
        throw new HttpException('Amount must be a positive number', HttpStatus.BAD_REQUEST);
      }
      const amountCents = Math.round(amount * 100);
      const record = await this.walletService.createWithdrawal(
        userId,
        { amountCents, note: body?.note },
        accessToken,
      );
      return {
        success: true,
        transaction: {
          id: record.id,
          type: 'withdrawal',
          amount: record.amount_cents / 100,
          amount_cents: record.amount_cents,
          description: record.note?.trim() || 'Withdrawal to bank account',
          date: record.created_at,
          status: record.status,
        },
      };
    } catch (error: any) {
      const message = error?.message ?? 'Withdrawal failed';
      const status = error?.status ?? error?.getStatus?.() ?? HttpStatus.INTERNAL_SERVER_ERROR;
      throw new HttpException(message, status);
    }
  }

  @Post('create-card-payment-intent')
  async createCardPaymentIntent(
    @Request() req: any,
    @Body() body: { amount: number },
  ) {
    try {
      const userId = req.user?.userId;
      if (!userId) {
        throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
      }
      const amount = Number(body?.amount);
      if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) {
        throw new HttpException('Amount must be a positive number', HttpStatus.BAD_REQUEST);
      }
      const amountCents = Math.round(amount * 100);
      const { clientSecret, paymentIntentId } =
        await this.walletService.createPaymentIntentForCardDeposit(userId, amountCents);
      return { client_secret: clientSecret, payment_intent_id: paymentIntentId };
    } catch (error: any) {
      const message = error?.message ?? 'Failed to create payment intent';
      const status = error?.status ?? error?.getStatus?.() ?? HttpStatus.INTERNAL_SERVER_ERROR;
      throw new HttpException(message, status);
    }
  }

  @Post('confirm-card-deposit')
  async confirmCardDeposit(
    @Request() req: any,
    @Body() body: { payment_intent_id: string; note?: string },
  ) {
    try {
      const userId = req.user?.userId;
      if (!userId) {
        throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
      }
      const paymentIntentId = body?.payment_intent_id?.trim();
      if (!paymentIntentId) {
        throw new HttpException('payment_intent_id is required', HttpStatus.BAD_REQUEST);
      }
      const record = await this.walletService.createDepositFromStripePaymentIntent(
        userId,
        paymentIntentId,
        body?.note,
      );
      return {
        success: true,
        transaction: {
          id: record.id,
          amount: record.amount_cents / 100,
          amount_cents: record.amount_cents,
          method: record.method,
          note: record.note,
          status: record.status,
          created_at: record.created_at,
        },
      };
    } catch (error: any) {
      const message = error?.message ?? 'Failed to confirm card deposit';
      const status = error?.status ?? error?.getStatus?.() ?? HttpStatus.INTERNAL_SERVER_ERROR;
      throw new HttpException(message, status);
    }
  }

  @Post('deposit')
  async deposit(
    @Request() req: any,
    @Body() body: { amount: number; method: 'bank_transfer' | 'card'; note?: string },
  ) {
    try {
      const accessToken = extractAccessToken(req);
      const userId = req.user?.userId;
      if (!userId) {
        throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
      }

      const amount = Number(body?.amount);
      if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) {
        throw new HttpException('Amount must be a positive number', HttpStatus.BAD_REQUEST);
      }

      const amountCents = Math.round(amount * 100);
      const method = body?.method === 'card' ? 'card' : 'bank_transfer';

      const record = await this.walletService.createDeposit(
        userId,
        { amountCents, method, note: body?.note },
        accessToken,
      );

      return {
        success: true,
        transaction: {
          id: record.id,
          amount: record.amount_cents / 100,
          amount_cents: record.amount_cents,
          method: record.method,
          note: record.note,
          status: record.status,
          created_at: record.created_at,
          ...(record.dots_transfer_id && { dots_transfer_id: record.dots_transfer_id }),
        },
      };
    } catch (error: any) {
      const message = error?.message ?? 'Deposit failed';
      const status = error?.status ?? error?.getStatus?.() ?? HttpStatus.INTERNAL_SERVER_ERROR;
      throw new HttpException(message, status);
    }
  }
}
