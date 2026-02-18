import {
  Controller,
  Get,
  Post,
  Put,
  Body,
  Query,
  UseGuards,
  Request,
  HttpException,
  HttpStatus,
  BadRequestException,
} from '@nestjs/common';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard';
import { SupabaseService } from '../supabase/supabase.service';
import {
  DotsService,
  type DotsCompliancePayload,
  type DotsPayoutMethodParams,
} from '../dots/dots.service';

@Controller('api/onboarding')
@UseGuards(SupabaseAuthGuard)
export class OnboardingFreelancerController {
  constructor(
    private readonly supabaseService: SupabaseService,
    private readonly dotsService: DotsService,
  ) {}

  /**
   * Returns whether the current user needs freelancer onboarding (name, avatar, bank details)
   * and which steps are complete. Frontend uses this to show the 4-step modal on the invite page.
   */
  @Get('freelancer-status')
  async getFreelancerStatus(
    @Request() req: any,
    @Query('token') token?: string,
  ) {
    const userId = req.user?.userId;
    if (!userId) {
      throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
    }

    const supabase = this.supabaseService.getServiceClient();
    const { data: user, error } = await supabase
      .from('users')
      .select('full_name, avatar_url, bank_details_completed_at')
      .eq('id', userId)
      .maybeSingle();

    if (error) {
      throw new HttpException(
        error.message || 'Failed to load user',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }

    const fullName =
      ((user?.full_name as string)?.trim() ||
        (req.user as { user_metadata?: { full_name?: string } })?.user_metadata?.full_name?.trim() ||
        '') as string;
    const hasValidName =
      fullName.length > 0 &&
      !/\d/.test(fullName) &&
      fullName.split(/\s+/).filter(Boolean).length >= 2;
    const hasAvatar = !!((user?.avatar_url as string)?.trim());
    const hasBankDetails = !!(user?.bank_details_completed_at as string | null);

    const steps = {
      name: hasValidName,
      avatar: hasAvatar,
      bankDetails: hasBankDetails,
    };
    const needsOnboarding = !steps.name || !steps.bankDetails;

    return {
      needsOnboarding,
      steps,
      invitationToken: token?.trim() || undefined,
    };
  }

  /**
   * Mark bank details as completed for the current user (e.g. after they finish the Dots flow in another tab).
   * Use this when the Dots webhook is not reachable (e.g. localhost). Idempotent.
   */
  @Post('mark-bank-done')
  async markBankDone(@Request() req: any) {
    const userId = req.user?.userId;
    if (!userId) {
      throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
    }
    const supabase = this.supabaseService.getServiceClient();
    const { error } = await supabase
      .from('users')
      .update({ bank_details_completed_at: new Date().toISOString() })
      .eq('id', userId);
    if (error) {
      throw new HttpException(
        error.message || 'Failed to update',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
    return { ok: true };
  }

  /**
   * White-label: Create or ensure Dots recipient user for the current user. Idempotent.
   */
  @Post('dots-recipient')
  async createDotsRecipient(
    @Request() req: any,
    @Body() body: { phoneNumber?: string; countryCode?: string },
  ) {
    const userId = req.user?.userId;
    const email = req.user?.email;
    if (!userId || !email) {
      throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
    }
    const supabase = this.supabaseService.getServiceClient();
    const { data: userRow, error: fetchError } = await supabase
      .from('users')
      .select('full_name, dots_user_id')
      .eq('id', userId)
      .maybeSingle();
    if (fetchError) {
      throw new HttpException(
        fetchError.message || 'Failed to load user',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
    const existingDotsUserId = (userRow?.dots_user_id as string)?.trim();
    if (existingDotsUserId) {
      return { ok: true, dotsUserId: existingDotsUserId };
    }
    const meta = (req.user as { user_metadata?: { full_name?: string } })?.user_metadata;
    const fullName =
      (userRow?.full_name as string)?.trim() ||
      meta?.full_name?.trim() ||
      '';
    const [firstName, ...lastParts] = fullName.split(/\s+/).filter(Boolean);
    const lastName = lastParts.join(' ') || '';
    try {
      const dotsUserId = await this.dotsService.createRecipientUser({
        firstName: firstName || 'User',
        lastName: lastName || '',
        email,
        phoneNumber: typeof body?.phoneNumber === 'string' ? body.phoneNumber : undefined,
        countryCode: typeof body?.countryCode === 'string' ? body.countryCode : undefined,
        externalId: userId,
      });
      const { error: updateError } = await supabase
        .from('users')
        .update({ dots_user_id: dotsUserId })
        .eq('id', userId);
      if (updateError) {
        throw new HttpException(
          updateError.message || 'Failed to save Dots user id',
          HttpStatus.INTERNAL_SERVER_ERROR,
        );
      }
      return { ok: true, dotsUserId };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to create recipient';
      throw new HttpException(message, HttpStatus.BAD_REQUEST, { cause: err });
    }
  }

  /**
   * White-label: Send verification code via SMS to the Dots user's phone. Required before compliance.
   */
  @Post('dots-send-verification-token')
  async sendDotsVerificationToken(@Request() req: any) {
    const userId = req.user?.userId;
    if (!userId) {
      throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
    }
    const supabase = this.supabaseService.getServiceClient();
    const { data: userRow, error: fetchError } = await supabase
      .from('users')
      .select('dots_user_id')
      .eq('id', userId)
      .maybeSingle();
    if (fetchError) {
      throw new HttpException(
        fetchError.message || 'Failed to load user',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
    const dotsUserId = (userRow?.dots_user_id as string)?.trim();
    if (!dotsUserId) {
      throw new BadRequestException(
        'Complete the previous step (recipient) first.',
      );
    }
    try {
      await this.dotsService.sendVerificationToken(dotsUserId);
      return { ok: true };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to send verification code';
      throw new HttpException(message, HttpStatus.BAD_REQUEST, { cause: err });
    }
  }

  /**
   * White-label: Verify the Dots user with the code received via SMS.
   */
  @Post('dots-verify')
  async verifyDotsUser(
    @Request() req: any,
    @Body() body: { code?: string },
  ) {
    const userId = req.user?.userId;
    if (!userId) {
      throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
    }
    const code = typeof body?.code === 'string' ? body.code.trim() : '';
    if (!code) {
      throw new BadRequestException('Verification code is required.');
    }
    const supabase = this.supabaseService.getServiceClient();
    const { data: userRow, error: fetchError } = await supabase
      .from('users')
      .select('dots_user_id')
      .eq('id', userId)
      .maybeSingle();
    if (fetchError) {
      throw new HttpException(
        fetchError.message || 'Failed to load user',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
    const dotsUserId = (userRow?.dots_user_id as string)?.trim();
    if (!dotsUserId) {
      throw new BadRequestException(
        'Complete the previous step (recipient) first.',
      );
    }
    try {
      await this.dotsService.verifyUser(dotsUserId, code);
      return { ok: true };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Verification failed';
      throw new HttpException(message, HttpStatus.BAD_REQUEST, { cause: err });
    }
  }

  /**
   * White-label: Submit compliance (W-9 or W-8BEN) for the current user's Dots recipient.
   */
  @Put('dots-compliance')
  async submitDotsCompliance(
    @Request() req: any,
    @Body() body: DotsCompliancePayload,
  ) {
    const userId = req.user?.userId;
    if (!userId) {
      throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
    }
    const supabase = this.supabaseService.getServiceClient();
    const { data: userRow, error: fetchError } = await supabase
      .from('users')
      .select('dots_user_id, email')
      .eq('id', userId)
      .maybeSingle();
    if (fetchError) {
      throw new HttpException(
        fetchError.message || 'Failed to load user',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
    const dotsUserId = (userRow?.dots_user_id as string)?.trim();
    if (!dotsUserId) {
      throw new BadRequestException(
        'Complete the previous step (recipient) first.',
      );
    }
    if (body.type === 'w9' && typeof body.taxId === 'string' && body.taxId.trim()) {
      const tinDigits = body.taxId.trim().replace(/\D/g, '');
      if (tinDigits.length !== 9) {
        throw new BadRequestException(
          `SSN/EIN must be exactly 9 digits (you entered ${tinDigits.length} digits).`,
        );
      }
    }
    try {
      const userEmail = (userRow?.email as string)?.trim();
      await this.dotsService.submitCompliance(dotsUserId, body, userEmail);
      return { ok: true };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to submit compliance';
      throw new HttpException(message, HttpStatus.BAD_REQUEST, { cause: err });
    }
  }

  /**
   * White-label: Add bank payout method for the current user's Dots recipient.
   * On success sets bank_details_completed_at.
   */
  @Put('dots-payout-method')
  async addDotsPayoutMethod(
    @Request() req: any,
    @Body() body: DotsPayoutMethodParams,
  ) {
    const userId = req.user?.userId;
    if (!userId) {
      throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
    }
    const supabase = this.supabaseService.getServiceClient();
    const { data: userRow, error: fetchError } = await supabase
      .from('users')
      .select('dots_user_id')
      .eq('id', userId)
      .maybeSingle();
    if (fetchError) {
      throw new HttpException(
        fetchError.message || 'Failed to load user',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
    const dotsUserId = (userRow?.dots_user_id as string)?.trim();
    if (!dotsUserId) {
      throw new BadRequestException(
        'Complete recipient and compliance steps first.',
      );
    }
    try {
      await this.dotsService.addPayoutMethod(dotsUserId, body);
      const { error: updateError } = await supabase
        .from('users')
        .update({ bank_details_completed_at: new Date().toISOString() })
        .eq('id', userId);
      if (updateError) {
        throw new HttpException(
          updateError.message || 'Failed to update bank status',
          HttpStatus.INTERNAL_SERVER_ERROR,
        );
      }
      return { ok: true };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to add payout method';
      throw new HttpException(message, HttpStatus.BAD_REQUEST, { cause: err });
    }
  }

  /**
   * Create a compliance + manage-payouts Dots flow for the current user.
   * Use for non-US users to complete tax form and bank via Dots' hosted flow.
   */
  @Post('create-compliance-payouts-flow')
  async createComplianceAndPayoutsFlow(
    @Request() req: any,
    @Body() body: { redirectUrl?: string },
  ) {
    const userId = req.user?.userId;
    if (!userId) {
      throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
    }
    const supabase = this.supabaseService.getServiceClient();
    const { data: userRow, error: fetchError } = await supabase
      .from('users')
      .select('dots_user_id')
      .eq('id', userId)
      .maybeSingle();
    if (fetchError) {
      throw new HttpException(
        fetchError.message || 'Failed to load user',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
    const dotsUserId = (userRow?.dots_user_id as string)?.trim();
    if (!dotsUserId) {
      throw new BadRequestException(
        'Complete recipient and verification steps first.',
      );
    }
    try {
      const result = await this.dotsService.createComplianceAndPayoutsFlow({
        dotsUserId,
        kloudUserId: userId,
        redirectUrl: typeof body?.redirectUrl === 'string' ? body.redirectUrl : undefined,
      });
      return { flowId: result.flowId, url: result.url };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to create setup link';
      throw new HttpException(message, HttpStatus.BAD_REQUEST, { cause: err });
    }
  }

  /**
   * Create a manage-payouts-only Dots flow for the current user.
   * Use for non-US users (e.g. Canada) where ACH is not supported.
   * Dots shows country-appropriate payout options (Local Bank Transfer, Wire, PayPal, etc.).
   */
  @Post('create-manage-payouts-flow')
  async createManagePayoutsFlow(
    @Request() req: any,
    @Body() body: { redirectUrl?: string },
  ) {
    const userId = req.user?.userId;
    if (!userId) {
      throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
    }
    const supabase = this.supabaseService.getServiceClient();
    const { data: userRow, error: fetchError } = await supabase
      .from('users')
      .select('dots_user_id')
      .eq('id', userId)
      .maybeSingle();
    if (fetchError) {
      throw new HttpException(
        fetchError.message || 'Failed to load user',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
    const dotsUserId = (userRow?.dots_user_id as string)?.trim();
    if (!dotsUserId) {
      throw new BadRequestException(
        'Complete recipient and compliance steps first.',
      );
    }
    try {
      const result = await this.dotsService.createManagePayoutsFlow({
        dotsUserId,
        kloudUserId: userId,
        redirectUrl: typeof body?.redirectUrl === 'string' ? body.redirectUrl : undefined,
      });
      return { flowId: result.flowId, url: result.url };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to create bank setup link';
      throw new HttpException(message, HttpStatus.BAD_REQUEST, { cause: err });
    }
  }

  /**
   * Create a Dots flow (onboard + compliance + manage-payouts) for the current user.
   * Returns the URL to open in iframe or redirect. Optional redirectUrl for after flow completion.
   * Kept for non-onboarding use; onboarding step 3 now uses white-label endpoints (dots-recipient, dots-compliance, dots-payout-method).
   */
  @Post('create-dots-flow')
  async createDotsFlow(
    @Request() req: any,
    @Body() body: { redirectUrl?: string },
  ) {
    const userId = req.user?.userId;
    const email = req.user?.email;
    if (!userId || !email) {
      throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
    }

    const supabase = this.supabaseService.getServiceClient();
    const { data: userRow } = await supabase
      .from('users')
      .select('full_name')
      .eq('id', userId)
      .maybeSingle();
    const meta = (req.user as { user_metadata?: { full_name?: string } })?.user_metadata;
    const fullName =
      (userRow?.full_name as string)?.trim() ||
      meta?.full_name?.trim() ||
      '';
    const [firstName, ...lastParts] = fullName.split(/\s+/).filter(Boolean);
    const lastName = lastParts.join(' ') || '';

    try {
      const result = await this.dotsService.createFlow({
        userId,
        email,
        firstName: firstName || 'User',
        lastName: lastName || '',
        redirectUrl: typeof body?.redirectUrl === 'string' ? body.redirectUrl : undefined,
      });
      return { flowId: result.flowId, url: result.url };
    } catch (err) {
      const rawMessage = err instanceof Error ? err.message : 'Failed to create payment setup link';
      console.error('[create-dots-flow]', rawMessage, err instanceof Error && (err as Error & { cause?: unknown }).cause);
      const friendlyMessage =
        'Payment setup is temporarily unavailable. You can skip this step and complete it later.';
      throw new HttpException(
        friendlyMessage,
        HttpStatus.SERVICE_UNAVAILABLE,
        { cause: err },
      );
    }
  }
}
