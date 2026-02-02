import { Controller, Get, HttpException, HttpStatus } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';

@Controller('api/waitlist-count')
export class WaitlistCountController {
  constructor(private readonly supabaseService: SupabaseService) {}

  @Get()
  async getCount() {
    try {
      const service = this.supabaseService.getServiceClient();
      const { count, error } = await service.from('beta_signups').select('*', { count: 'exact', head: true });
      if (error) throw new HttpException(error.message || 'Failed to get count', HttpStatus.INTERNAL_SERVER_ERROR);
      return { count: count ?? 0 };
    } catch (e) {
      if (e instanceof HttpException) throw e;
      throw new HttpException('Failed to get count', HttpStatus.INTERNAL_SERVER_ERROR);
    }
  }
}
