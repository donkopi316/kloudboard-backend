import {
  Controller,
  Get,
  Post,
  Delete,
  Param,
  Query,
  Body,
  UseGuards,
  Request,
  HttpException,
  HttpStatus,
  Header,
  Logger,
} from '@nestjs/common';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard';
import { EconomyService } from './economy.service';
import { WalletService } from './wallet.service';
import { extractAccessToken } from '../common/utils/request.util';

@Controller('api/projects/:projectId/economy')
@UseGuards(SupabaseAuthGuard)
export class EconomyController {
  private readonly logger = new Logger(EconomyController.name);

  constructor(
    private economyService: EconomyService,
    private walletService: WalletService,
  ) { }

  @Get('income')
  async getIncome(@Param('projectId') projectId: string, @Request() req: any) {
    const start = Date.now();
    try {
      const accessToken = extractAccessToken(req);

      const result = await this.economyService.getIncome(projectId, req.user.userId, accessToken);
      const duration = Date.now() - start;
      this.logger.log(`[getIncome] projectId=${projectId} durationMs=${duration}`);
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to fetch income';
      const status = error instanceof HttpException ? error.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
      const duration = Date.now() - start;
      this.logger.error(`[getIncome] projectId=${projectId} failed after ${duration}ms: ${message}`);
      throw new HttpException(message, status);
    }
  }

  @Get('expenses')
  async getExpenses(@Param('projectId') projectId: string, @Request() req: any) {
    const start = Date.now();
    try {
      const accessToken = extractAccessToken(req);

      const result = await this.economyService.getExpenses(projectId, req.user.userId, accessToken);
      const duration = Date.now() - start;
      this.logger.log(`[getExpenses] projectId=${projectId} durationMs=${duration}`);
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to fetch expenses';
      const status = error instanceof HttpException ? error.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
      const duration = Date.now() - start;
      this.logger.error(`[getExpenses] projectId=${projectId} failed after ${duration}ms: ${message}`);
      throw new HttpException(message, status);
    }
  }

  @Get('recurring-costs')
  async getRecurringCosts(@Param('projectId') projectId: string, @Request() req: any) {
    const start = Date.now();
    try {
      const accessToken = extractAccessToken(req);

      const result = await this.economyService.getRecurringCosts(projectId, req.user.userId, accessToken);
      const duration = Date.now() - start;
      this.logger.log(`[getRecurringCosts] projectId=${projectId} durationMs=${duration}`);
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to fetch recurring costs';
      const status = error instanceof HttpException ? error.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
      const duration = Date.now() - start;
      this.logger.error(`[getRecurringCosts] projectId=${projectId} failed after ${duration}ms: ${message}`);
      throw new HttpException(message, status);
    }
  }

  @Delete('income/:incomeId')
  async deleteIncome(
    @Param('projectId') projectId: string,
    @Param('incomeId') incomeId: string,
    @Request() req: any,
  ) {
    try {
      const accessToken = extractAccessToken(req);

      return await this.economyService.deleteIncome(incomeId, req.user.userId, accessToken);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to delete income';
      const status = error instanceof HttpException ? error.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
      throw new HttpException(message, status);
    }
  }

  @Delete('expenses/:expenseId')
  async deleteExpense(
    @Param('projectId') projectId: string,
    @Param('expenseId') expenseId: string,
    @Request() req: any,
  ) {
    try {
      const accessToken = extractAccessToken(req);

      return await this.economyService.deleteExpense(expenseId, req.user.userId, accessToken);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to delete expense';
      const status = error instanceof HttpException ? error.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
      throw new HttpException(message, status);
    }
  }

  @Get('overview')
  @Header('Cache-Control', 'no-store, no-cache, must-revalidate')
  async getOverview(@Param('projectId') projectId: string, @Request() req: any) {
    try {
      const accessToken = extractAccessToken(req);

      return await this.economyService.getOverview(projectId, req.user.userId, accessToken);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to fetch overview';
      const status = error instanceof HttpException ? error.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
      throw new HttpException(message, status);
    }
  }

  @Get('generate-recurring')
  async getGenerateRecurring(
    @Param('projectId') projectId: string,
    @Query('days') days: string,
    @Request() req: any,
  ) {
    try {
      const accessToken = extractAccessToken(req);

      const daysNum = days ? parseInt(days, 10) : 30;
      return await this.economyService.getGenerateRecurring(projectId, req.user.userId, accessToken, daysNum);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to fetch recurring payouts';
      const status = error instanceof HttpException ? error.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
      throw new HttpException(message, status);
    }
  }

  @Post('generate-recurring')
  async postGenerateRecurring(
    @Param('projectId') projectId: string,
    @Request() req: any,
  ) {
    try {
      const accessToken = extractAccessToken(req);

      return await this.economyService.postGenerateRecurring(projectId, req.user.userId, accessToken);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to generate recurring payouts';
      const status = error instanceof HttpException ? error.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
      throw new HttpException(message, status);
    }
  }

  @Get('payout-lines')
  @Header('Cache-Control', 'no-store, no-cache, must-revalidate')
  async getPayoutLines(
    @Param('projectId') projectId: string,
    @Request() req: any,
    @Query('status') status?: string,
    @Query('freelancer_user_id') freelancerUserId?: string,
    @Query('limit') limit?: string,
  ) {
    try {
      const accessToken = extractAccessToken(req);
      const limitNum = limit ? parseInt(limit, 10) : 100;
      return await this.economyService.getPayoutLines(
        projectId,
        req.user.userId,
        accessToken,
        status,
        freelancerUserId,
        limitNum,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to fetch payout lines';
      const status = error instanceof HttpException ? error.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
      throw new HttpException(message, status);
    }
  }

  @Post('payout-lines')
  async createPayoutLine(
    @Param('projectId') projectId: string,
    @Request() req: any,
    @Body() body: { freelancer_user_id: string; amount: number; reason?: string },
  ) {
    try {
      const accessToken = extractAccessToken(req);

      return await this.economyService.createPayoutLine(
        projectId,
        req.user.userId,
        body,
        accessToken,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to create payout line';
      const status = error instanceof HttpException ? error.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
      throw new HttpException(message, status);
    }
  }

  @Post('payout-lines/approve')
  async approvePayoutLines(
    @Param('projectId') projectId: string,
    @Request() req: any,
    @Body() body: { payout_line_ids: string[] },
  ) {
    try {
      const accessToken = extractAccessToken(req);

      return await this.economyService.approvePayoutLines(
        projectId,
        req.user.userId,
        body.payout_line_ids,
        accessToken
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to approve payout lines';
      const status = error instanceof HttpException ? error.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
      throw new HttpException(message, status);
    }
  }

  @Post('payout-lines/deny')
  async denyPayoutLines(
    @Param('projectId') projectId: string,
    @Request() req: any,
    @Body() body: { payout_line_ids: string[] },
  ) {
    try {
      const accessToken = extractAccessToken(req);

      return await this.economyService.denyPayoutLines(
        projectId,
        req.user.userId,
        body.payout_line_ids,
        accessToken
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to deny payout lines';
      const status = error instanceof HttpException ? error.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
      throw new HttpException(message, status);
    }
  }

  @Post('payout-lines/delete')
  async deletePayoutLines(
    @Param('projectId') projectId: string,
    @Request() req: any,
    @Body() body: { payout_line_ids: string[] },
  ) {
    try {
      const accessToken = extractAccessToken(req);

      return await this.economyService.deletePayoutLines(
        projectId,
        req.user.userId,
        body.payout_line_ids,
        accessToken
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to delete payout lines';
      const status = error instanceof HttpException ? error.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
      throw new HttpException(message, status);
    }
  }

  @Post('payout-lines/mark-funding-pending')
  async markPayoutFundingPending(
    @Param('projectId') projectId: string,
    @Request() req: any,
    @Body() body: { payout_line_ids: string[] },
  ) {
    try {
      const accessToken = extractAccessToken(req);
      return await this.economyService.markPayoutLinesFundingPending(
        projectId,
        req.user.userId,
        body.payout_line_ids ?? [],
        accessToken,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to update payout status';
      const status = error instanceof HttpException ? error.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
      throw new HttpException(message, status);
    }
  }

  @Post('payout-lines/payout')
  async executePayoutLines(
    @Param('projectId') projectId: string,
    @Request() req: any,
    @Body() body: { payout_line_ids: string[]; payment_method?: 'wallet' | 'dots' | 'card_direct' },
  ) {
    try {
      const accessToken = extractAccessToken(req);

      return await this.economyService.executePayoutLines(
        projectId,
        req.user.userId,
        body.payout_line_ids,
        accessToken,
        body.payment_method ?? 'wallet',
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to execute payouts';
      const status = error instanceof HttpException ? error.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
      throw new HttpException(message, status);
    }
  }

  @Post('payout-lines/payout-with-card')
  async executePayoutWithCard(
    @Param('projectId') projectId: string,
    @Request() req: any,
    @Body() body: { payout_line_ids: string[]; payment_intent_id: string },
  ) {
    try {
      const accessToken = extractAccessToken(req);

      if (!body.payment_intent_id?.trim()) {
        throw new HttpException('payment_intent_id is required', HttpStatus.BAD_REQUEST);
      }

      const verification = await this.walletService.verifyStripePaymentIntent(
        req.user.userId,
        body.payment_intent_id.trim(),
      );

      if (!verification.succeeded) {
        throw new HttpException(
          'Card payment not completed. Confirm the payment first.',
          HttpStatus.BAD_REQUEST,
        );
      }

      const sumLineCents = await this.economyService.sumPayoutLineAmountsCentsForIds(
        projectId,
        body.payout_line_ids,
      );
      if (sumLineCents.sumCents !== verification.amountCents) {
        throw new HttpException(
          `Card payment amount does not match payout total. Expected $${(sumLineCents.sumCents / 100).toFixed(2)}, payment was $${(verification.amountCents / 100).toFixed(2)}.`,
          HttpStatus.BAD_REQUEST,
        );
      }

      return await this.economyService.executePayoutLines(
        projectId,
        req.user.userId,
        body.payout_line_ids,
        accessToken,
        'card_direct',
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to execute card payout';
      const status = error instanceof HttpException ? error.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
      throw new HttpException(message, status);
    }
  }

  @Get('payout-lines/:payoutLineId/claim-url')
  async getPayoutLineClaimUrl(
    @Param('projectId') projectId: string,
    @Param('payoutLineId') payoutLineId: string,
    @Request() req: any,
  ) {
    try {
      const accessToken = extractAccessToken(req);
      return await this.economyService.getPayoutLineClaimUrl(
        projectId,
        req.user.userId,
        payoutLineId,
        accessToken,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to get claim URL';
      const status = error instanceof HttpException ? error.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
      throw new HttpException(message, status);
    }
  }

}
