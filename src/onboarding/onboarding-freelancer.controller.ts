import {
  Controller,
  Get,
  Post,
  Put,
  Patch,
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
  ) { }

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
   * Save alternate payout preference (PayPal, Venmo, Cash App) for the current user.
   * Requires users.payout_method and users.payout_details (jsonb) columns; sets bank_details_completed_at so onboarding considers payout step done.
   */
  @Patch('payout-preference')
  async savePayoutPreference(
    @Request() req: any,
    @Body() body: { payout_method: string; payout_details?: Record<string, string> },
  ) {
    const userId = req.user?.userId;
    if (!userId) {
      throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
    }
    const method = (body?.payout_method || '').trim().toLowerCase();
    if (!['paypal', 'venmo', 'cashapp'].includes(method)) {
      throw new BadRequestException('payout_method must be one of: paypal, venmo, cashapp');
    }
    const details = body?.payout_details && typeof body.payout_details === 'object' ? body.payout_details : {};
    const supabase = this.supabaseService.getServiceClient();
    const { error } = await supabase
      .from('users')
      .update({
        payout_method: method,
        payout_details: details,
        bank_details_completed_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', userId);
    if (error) {
      throw new HttpException(
        error.message || 'Failed to save payout preference',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
    return { ok: true };
  }

  /**
   * White-label: Create or ensure Dots recipient user for the current user.
   * When the user submits a different country than the one stored (e.g. US after NO),
   * we create a new Dots user so the dashboard shows the correct country (e.g. US).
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
    const requestedCountry =
      typeof body?.countryCode === 'string' && body.countryCode.trim()
        ? body.countryCode.trim().toUpperCase().slice(0, 2)
        : undefined;
    const supabase = this.supabaseService.getServiceClient();
    const { data: userRow, error: fetchError } = await supabase
      .from('users')
      .select('full_name, dots_user_id, dots_recipient_country')
      .eq('id', userId)
      .maybeSingle();
    if (fetchError) {
      throw new HttpException(
        fetchError.message || 'Failed to load user',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
    const existingDotsUserId = (userRow?.dots_user_id as string)?.trim();
    const storedCountry = (userRow?.dots_recipient_country as string)?.trim()?.toUpperCase() || null;

    // If we already have a Dots user id, treat this as an idempotent "ensure" call.
    // Dots does not allow creating a second user with the same email, so we should
    // never attempt to create a new recipient when one already exists. If the user
    // changes their country, we simply update our own stored country so the UI can
    // reflect it, while continuing to use the same Dots user.
    if (existingDotsUserId) {
      if (requestedCountry && requestedCountry !== storedCountry) {
        const { error: countryUpdateError } = await supabase
          .from('users')
          .update({
            dots_recipient_country: requestedCountry,
            updated_at: new Date().toISOString(),
          })
          .eq('id', userId);
        if (countryUpdateError) {
          throw new HttpException(
            countryUpdateError.message || 'Failed to update recipient country',
            HttpStatus.INTERNAL_SERVER_ERROR,
          );
        }
      }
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
      const updatePayload: { dots_user_id: string; dots_recipient_country?: string } = {
        dots_user_id: dotsUserId,
      };
      if (requestedCountry) {
        updatePayload.dots_recipient_country = requestedCountry;
      }
      const { error: updateError } = await supabase
        .from('users')
        .update(updatePayload)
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

      // If Dots reports that the email is already in use, try to look up the
      // existing Dots user by email and link it to this Supabase user instead
      // of treating it as a hard error. This situation commonly occurs when
      // the user previously completed onboarding in another flow or test
      // environment but our local users.dots_user_id column was never set.
      if (message && /email is already in use/i.test(message)) {
        try {
          const existingId = await this.dotsService.findUserIdByEmail(email);
          if (existingId) {
            const updatePayload: { dots_user_id: string; dots_recipient_country?: string } = {
              dots_user_id: existingId,
            };
            if (requestedCountry) {
              updatePayload.dots_recipient_country = requestedCountry;
            }
            const { error: linkError } = await supabase
              .from('users')
              .update({
                ...updatePayload,
                updated_at: new Date().toISOString(),
              })
              .eq('id', userId);
            if (linkError) {
              throw new HttpException(
                linkError.message || 'Failed to link existing Dots user',
                HttpStatus.INTERNAL_SERVER_ERROR,
              );
            }
            return { ok: true, dotsUserId: existingId };
          }
        } catch (linkErr) {
          const linkMsg =
            linkErr instanceof Error ? linkErr.message : 'Failed to link existing Dots user';
          throw new HttpException(linkMsg, HttpStatus.BAD_REQUEST, {
            cause: linkErr as any,
          });
        }
      }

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
        .update({
          bank_details_completed_at: new Date().toISOString(),
          payout_method: 'bank',
          payout_details: null,
        })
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
   * White-label: Add PayPal payout method for the current user's Dots recipient.
   * Requires recipient + compliance to be done first (same as bank). On success sets bank_details_completed_at.
   */
  @Put('dots-payout-method-paypal')
  async addDotsPayPalPayoutMethod(
    @Request() req: any,
    @Body() body: { paypalEmail: string },
  ) {
    const userId = req.user?.userId;
    if (!userId) {
      throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
    }
    const email = (body?.paypalEmail || '').trim();
    if (!email) {
      throw new BadRequestException('paypalEmail is required');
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
      await this.dotsService.addPayPalPayoutMethod(dotsUserId, { email });
      const updatePayload: Record<string, unknown> = {
        bank_details_completed_at: new Date().toISOString(),
        payout_method: 'paypal',
        payout_details: { paypalEmail: email },
      };
      const { error: updateError } = await supabase
        .from('users')
        .update(updatePayload)
        .eq('id', userId);
      if (updateError) {
        throw new HttpException(
          updateError.message || 'Failed to update status',
          HttpStatus.INTERNAL_SERVER_ERROR,
        );
      }
      return { ok: true };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to add PayPal payout method';
      throw new HttpException(message, HttpStatus.BAD_REQUEST, { cause: err });
    }
  }

  /**
   * White-label: Add Venmo payout method for the current user's Dots recipient.
   * Requires recipient + compliance to be done first (same as bank/PayPal). On success sets bank_details_completed_at.
   */
  @Put('dots-payout-method-venmo')
  async addDotsVenmoPayoutMethod(
    @Request() req: any,
    @Body() body: { venmoPhone: string },
  ) {
    const userId = req.user?.userId;
    if (!userId) {
      throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
    }
    const phone = (body?.venmoPhone || '').replace(/\D/g, '').trim();
    if (!phone || phone.length < 10) {
      throw new BadRequestException('A valid Venmo phone number is required');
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
      await this.dotsService.addVenmoPayoutMethod(dotsUserId, {
        phone: phone.length === 10 ? `1${phone}` : phone,
      });
      const updatePayload: Record<string, unknown> = {
        bank_details_completed_at: new Date().toISOString(),
        payout_method: 'venmo',
        payout_details: { venmoPhone: body?.venmoPhone?.trim() || phone },
      };
      const { error: updateError } = await supabase
        .from('users')
        .update(updatePayload)
        .eq('id', userId);
      if (updateError) {
        throw new HttpException(
          updateError.message || 'Failed to update status',
          HttpStatus.INTERNAL_SERVER_ERROR,
        );
      }
      return { ok: true };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to add Venmo payout method';
      throw new HttpException(message, HttpStatus.BAD_REQUEST, { cause: err });
    }
  }

  /**
   * White-label: Add Cash App payout method for the current user's Dots recipient.
   * Requires recipient + compliance to be done first (same as bank/PayPal/Venmo). On success sets bank_details_completed_at and payout preference.
   */
  @Put('dots-payout-method-cashapp')
  async addDotsCashAppPayoutMethod(
    @Request() req: any,
    @Body() body: { cashTag: string },
  ) {
    const userId = req.user?.userId;
    if (!userId) {
      throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
    }
    const raw = (body?.cashTag || '').trim();
    if (!raw) {
      throw new BadRequestException('cashTag is required');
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
      await this.dotsService.addCashAppPayoutMethod(dotsUserId, { cashtag: raw });
      const updatePayload: Record<string, unknown> = {
        bank_details_completed_at: new Date().toISOString(),
        payout_method: 'cashapp',
        payout_details: { cashTag: raw },
      };
      const { error: updateError } = await supabase
        .from('users')
        .update(updatePayload)
        .eq('id', userId);
      if (updateError) {
        throw new HttpException(
          updateError.message || 'Failed to update status',
          HttpStatus.INTERNAL_SERVER_ERROR,
        );
      }
      return { ok: true };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to add Cash App payout method';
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
