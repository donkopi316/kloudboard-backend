import { Controller, Post, Body, UseGuards, Request, HttpException, HttpStatus } from '@nestjs/common';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard';
import { SupabaseService } from '../supabase/supabase.service';

@Controller('api/onboarding/answers')
@UseGuards(SupabaseAuthGuard)
export class OnboardingController {
  constructor(private readonly supabaseService: SupabaseService) {}

  @Post()
  async saveAnswers(
    @Request() req: any,
    @Body() body: {
      userId?: string;
      projectId?: string;
      usageType?: unknown;
      contentFormats?: unknown;
      platforms?: unknown;
      teamSize?: unknown;
      tools?: unknown;
      paymentMethods?: unknown;
    },
  ) {
    const userId = body.userId || req.user?.userId;
    const projectId = body.projectId;
    if (!userId || !projectId) {
      throw new HttpException('userId and projectId are required', HttpStatus.BAD_REQUEST);
    }
    try {
      const service = this.supabaseService.getServiceClient();
      const { error } = await service.from('onboarding_answers').upsert(
        {
          user_id: userId,
          project_id: projectId,
          usage_type: body.usageType,
          content_formats: body.contentFormats,
          platforms: body.platforms,
          team_size: body.teamSize,
          tools: body.tools,
          payment_methods: body.paymentMethods,
        },
        { onConflict: 'user_id' },
      );
      if (error) throw new HttpException(error.message || 'Failed to save answers', HttpStatus.INTERNAL_SERVER_ERROR);
      return { success: true };
    } catch (e) {
      if (e instanceof HttpException) throw e;
      throw new HttpException('Failed to save answers', HttpStatus.INTERNAL_SERVER_ERROR);
    }
  }
}
