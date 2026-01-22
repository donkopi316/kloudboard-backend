import {
  Injectable,
  BadRequestException,
  InternalServerErrorException,
} from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { BetaSignupDto } from './dto/beta-signup.dto';

@Injectable()
export class BetaService {
  constructor(private supabaseService: SupabaseService) { }

  async signup(betaSignupDto: BetaSignupDto) {
    try {
      const supabase = this.supabaseService.getServiceClient();

      const { error } = await supabase.from('beta_signups').insert({
        email: betaSignupDto.email,
        website: betaSignupDto.website,
        team_size: betaSignupDto.teamSize,
        reason: betaSignupDto.reason,
        creator_type: betaSignupDto.creatorType,
        notified: false,
        added_to_resend_general: false,
        created_at: new Date().toISOString(),
      });

      if (error) {
        console.error('Supabase insert error:', error);
        throw new InternalServerErrorException('Failed to save signup');
      }

      return {
        success: true,
        message: 'Thank you for signing up! Check your email for confirmation.',
      };
    } catch (error) {
      if (
        error instanceof BadRequestException ||
        error instanceof InternalServerErrorException
      ) {
        throw error;
      }
      throw new InternalServerErrorException('Internal server error');
    }
  }

  async checkBetaStatus(email: string) {
    try {
      const supabase = this.supabaseService.getServiceClient();

      const { data, error } = await supabase
        .from('beta_signups')
        .select('notified')
        .eq('email', email)
        .maybeSingle();

      if (error) {
        console.error('Error checking beta status:', error);
        throw new InternalServerErrorException('Failed to check beta status');
      }

      if (!data) {
        return { status: 'not_listed' };
      }

      if (data.notified === true) {
        return { status: 'allowed' };
      }

      return { status: 'pending_approval' };
    } catch (error) {
      if (error instanceof InternalServerErrorException) {
        throw error;
      }
      throw new InternalServerErrorException('Failed to check beta status');
    }
  }
}
