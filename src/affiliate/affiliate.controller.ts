import { Controller, Get, HttpException, HttpStatus, Post, Request, UseGuards } from '@nestjs/common';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard';
import { AffiliateService } from './affiliate.service';

@Controller('api/affiliate')
@UseGuards(SupabaseAuthGuard)
export class AffiliateController {
  constructor(private readonly affiliateService: AffiliateService) {}

  @Get('me')
  async getMyAffiliateStatus(@Request() req: any) {
    return this.affiliateService.getAffiliateStatus(req.user.email);
  }

  @Post('enroll')
  async enroll(@Request() req: any) {
    const result = await this.affiliateService.enrollPromoter(req.user.userId, req.user.email);
    if (result.error) {
      throw new HttpException({ error: result.error }, HttpStatus.INTERNAL_SERVER_ERROR);
    }
    return { promoter: result.promoter };
  }
}
