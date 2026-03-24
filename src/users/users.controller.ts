import {
  Controller,
  Get,
  Patch,
  Body,
  Query,
  UseGuards,
  Request,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard';
import { SupabaseService } from '../supabase/supabase.service';

function hasAvailabilityOnboarding(profileOnboarding: unknown): boolean {
  if (!profileOnboarding || typeof profileOnboarding !== 'object') {
    return false;
  }
  const po = profileOnboarding as Record<string, unknown>;
  const tz = po.timezone;
  if (typeof tz !== 'string' || !tz.trim()) {
    return false;
  }
  const av = po.availability;
  if (!av || typeof av !== 'object' || Array.isArray(av)) {
    return false;
  }
  return Object.keys(av as Record<string, unknown>).length > 0;
}

/**
 * Profile onboarding (timezone, availability, role, team_size, use_case, payout).
 * Frontend calls PATCH /users/profile-onboarding with this payload after profile + schedule steps.
 */
@Controller('api/users')
@UseGuards(SupabaseAuthGuard)
export class UsersController {
  constructor(private readonly supabaseService: SupabaseService) {}

  /**
   * Dashboard "Getting Started" checklist completion ids (user + optional project scope).
   */
  @Get('onboarding-checklist')
  async onboardingChecklist(
    @Request() req: { user?: { userId?: string } },
    @Query('projectId') projectIdRaw?: string,
  ) {
    const userId = req.user?.userId;
    if (!userId) {
      return { completed_items: [] as string[] };
    }

    const completed: string[] = ['account_created', 'profile_setup'];
    const projectId = projectIdRaw?.trim();

    const service = this.supabaseService.getServiceClient();

    try {
      const [profileResult, linkedResult] = await Promise.all([
        service
          .from('users')
          .select(
            'bank_details_completed_at, payout_method, payout_details, profile_onboarding',
          )
          .eq('id', userId)
          .maybeSingle(),
        service
          .from('user_app_ach_linked')
          .select('user_id')
          .eq('user_id', userId)
          .maybeSingle(),
      ]);

      const profile = profileResult.data;
      const profileError = profileResult.error;

      if (
        !profileError &&
        hasAvailabilityOnboarding(
          (profile as { profile_onboarding?: unknown } | null)?.profile_onboarding,
        )
      ) {
        completed.push('set_availability');
      }

      const hasBankCompleted =
        !profileError && !!(profile as { bank_details_completed_at?: string } | null)?.bank_details_completed_at;
      const payoutMethod = (profile as { payout_method?: string } | null)?.payout_method;
      const payoutDetails = (profile as { payout_details?: unknown } | null)?.payout_details;
      const hasPayoutPreference =
        !!payoutMethod ||
        (profile &&
          typeof payoutDetails === 'object' &&
          payoutDetails !== null &&
          Object.keys(payoutDetails as object).length > 0);

      const linkedRow = linkedResult.data;
      const linkedError = linkedResult.error;

      if (hasBankCompleted || hasPayoutPreference) {
        completed.push('add_payout');
      } else if (!linkedError && linkedRow) {
        completed.push('add_payout');
      }
    } catch {
      // keep user-level defaults only
    }

    if (projectId) {
      try {
        const trimmedId = projectId.trim();

        const [projectResult, membersResult, filesResult] = await Promise.all([
          service
            .from('projects')
            .select('id')
            .eq('id', trimmedId)
            .maybeSingle(),
          service
            .from('project_members')
            .select('*', { count: 'exact', head: true })
            .eq('project_id', trimmedId),
          service
            .from('drive_files')
            .select('*', { count: 'exact', head: true })
            .eq('project_id', trimmedId)
            .eq('type', 'file')
            .eq('trashed', false),
        ]);

        const project = projectResult.data;
        const projectError = projectResult.error;

        if (!projectError && project) {
          completed.push('project_created');

          const membersCount = membersResult.count;
          const membersError = membersResult.error;

          if (!membersError && membersCount != null && membersCount >= 2) {
            completed.push('invite_member');
          }

          const filesCount = filesResult.count;
          const filesError = filesResult.error;

          if (!filesError && filesCount != null && filesCount >= 1) {
            completed.push('upload_asset');
          }
        }
      } catch {
        // keep completed as built so far
      }
    }

    return { completed_items: completed };
  }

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
