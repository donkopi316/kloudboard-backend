import {
  Controller,
  Patch,
  Body,
  UseGuards,
  Request,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard';
import { SupabaseService } from '../supabase/supabase.service';

/**
 * Profile onboarding (timezone, availability, role, team_size, use_case, payout).
 * Frontend calls PATCH /users/profile-onboarding with this payload after profile + schedule steps.
 */
@Controller('api/users')
@UseGuards(SupabaseAuthGuard)
export class UsersController {
  constructor(private readonly supabaseService: SupabaseService) {}

  @Patch('profile-onboarding')
  async profileOnboarding(
    @Request() req: any,
    @Body()
    body: {
      timezone?: string;
      availability?: Record<string, { enabled: boolean; start: string; end: string }>;
      role?: string;
      team_size?: string;
      use_case?: string;
      payout_method?: string;
      payout_details?: Record<string, string>;
    },
  ) {
    const userId = req.user?.userId;
    if (!userId) {
      throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
    }

    const supabase = this.supabaseService.getServiceClient();
    const updatePayload: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };

    const profileData: Record<string, unknown> = {};
    if (body.timezone !== undefined) profileData.timezone = body.timezone;
    if (body.availability !== undefined) profileData.availability = body.availability;
    if (body.role !== undefined) profileData.role = body.role;
    if (body.team_size !== undefined) profileData.team_size = body.team_size;
    if (body.use_case !== undefined) profileData.use_case = body.use_case;
    if (Object.keys(profileData).length > 0) {
      updatePayload.profile_onboarding = profileData;
    }

    if (body.payout_method !== undefined)
      updatePayload.payout_method = body.payout_method;
    if (body.payout_details !== undefined && typeof body.payout_details === 'object')
      updatePayload.payout_details = body.payout_details;

    const { error } = await supabase
      .from('users')
      .update(updatePayload)
      .eq('id', userId);

    if (error) {
      const message =
        error.message || 'Failed to save profile onboarding';
      const isColumnMissing =
        message.includes('column') &&
        (message.includes('does not exist') || message.includes('undefined'));
      throw new HttpException(
        isColumnMissing
          ? 'Database schema may be missing columns. Run migrations (e.g. add_users_profile_onboarding.sql).'
          : message,
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
    return { ok: true };
  }
}
