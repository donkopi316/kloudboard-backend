import { Controller, Post, Get, Body, HttpException, HttpStatus } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';

@Controller('api/waitlist')
export class WaitlistController {
  constructor(private readonly supabaseService: SupabaseService) {}

  @Post()
  async signup(
    @Body() body: { email?: string; creatorType?: string; website?: string; teamSize?: string; reason?: string },
  ) {
    const email = (body.email || '').trim().toLowerCase();
    if (!email || !email.includes('@')) {
      throw new HttpException('Email is required', HttpStatus.BAD_REQUEST);
    }
    try {
      const service = this.supabaseService.getServiceClient();
      const { error } = await service.from('beta_signups').insert({
        email,
        creator_type: body.creatorType?.trim() || null,
        website: body.website?.trim() || null,
        team_size: body.teamSize?.trim() || null,
        reason: body.reason?.trim() || null,
        notified: false,
        added_to_resend_general: false,
        created_at: new Date().toISOString(),
      });
      if (error) {
        if (error.code === '23505') throw new HttpException('Email already registered', HttpStatus.CONFLICT);
        throw new HttpException(error.message || 'Failed to sign up', HttpStatus.INTERNAL_SERVER_ERROR);
      }
      return { success: true };
    } catch (e) {
      if (e instanceof HttpException) throw e;
      throw new HttpException('Failed to sign up', HttpStatus.INTERNAL_SERVER_ERROR);
    }
  }
}
