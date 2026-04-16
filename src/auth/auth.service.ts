import {
  Injectable,
  BadRequestException,
  UnauthorizedException,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { SupabaseService } from '../supabase/supabase.service';
import { SignUpDto } from './dto/sign-up.dto';
import { SignInDto } from './dto/sign-in.dto';
import { AuthResponseDto } from './dto/auth-response.dto';

@Injectable()
export class AuthService {
  constructor(
    private config: ConfigService,
    private supabaseService: SupabaseService,
    private jwtService: JwtService,
  ) { }

  async signUp(signUpDto: SignUpDto): Promise<AuthResponseDto> {
    try {
      const supabase = this.supabaseService.getClient();

      const frontendBase = (
        this.config.get<string>('FRONTEND_URL') ||
        this.config.get<string>('NEXT_PUBLIC_BASE_URL') ||
        'http://localhost:3000'
      )
        .replace(/\/api\/?$/, '')
        .replace(/\/$/, '');

      const { data, error } = await supabase.auth.signUp({
        email: signUpDto.email,
        password: signUpDto.password,
        options: {
          emailRedirectTo: `${frontendBase}/auth/callback`,
        },
      });

      if (error) {
        console.error('[AUTH SERVICE] Signup error:', error);
        throw new BadRequestException(error?.message || 'Sign up failed');
      }

      return {
        success: true,
        message:
          'Sign up successful. Please check your email to confirm your account.',
        data: {
          user: {
            id: data.user?.id || '',
            email: data.user?.email || '',
            user_metadata: data.user?.user_metadata || {},
          },
        },
      };
    } catch (error: any) {
      const isNetworkError =
        error?.code === 'UND_ERR_CONNECT_TIMEOUT' ||
        error?.code === 'TIMEOUT' ||
        error?.cause?.code === 'UND_ERR_CONNECT_TIMEOUT' ||
        error?.cause?.code === 'EAI_AGAIN' ||
        error?.cause?.code === 'ENOTFOUND' ||
        error?.message?.includes('timeout') ||
        error?.message?.includes('fetch failed') ||
        error?.message?.includes('getaddrinfo') ||
        error?.cause?.syscall === 'getaddrinfo';

      if (isNetworkError) {
        throw new HttpException(
          {
            statusCode: 503,
            message: 'Unable to connect to authentication service. Please check your internet connection and try again.',
            error: 'Service Unavailable',
          },
          HttpStatus.SERVICE_UNAVAILABLE,
        );
      }

      if (!(error instanceof BadRequestException)) {
        console.error('[AUTH SERVICE] Signup failed:', error);
      }
      throw new BadRequestException(
        error instanceof BadRequestException ? error.message : 'Sign up failed',
      );
    }
  }

  async signIn(signInDto: SignInDto): Promise<AuthResponseDto> {
    try {
      const supabase = this.supabaseService.getClient();

      const { data, error } = await supabase.auth.signInWithPassword({
        email: signInDto.email,
        password: signInDto.password,
      });

      if (error) {
        const code = (error as any)?.code;
        const msg = (error as any)?.message ?? '';
        if (code === 'email_not_confirmed' || msg?.toLowerCase().includes('email not confirmed')) {
          throw new UnauthorizedException('Please check your email and confirm your account before signing in.');
        }
        if (code === 'invalid_credentials' || msg?.toLowerCase().includes('invalid login credentials')) {
          throw new UnauthorizedException('Invalid email or password');
        }
        throw new UnauthorizedException(msg || 'Invalid email or password');
      }

      if (!data.session || !data.user?.id || !data.user?.email) {
        throw new UnauthorizedException('Invalid email or password');
      }

      return {
        success: true,
        message: 'Sign in successful',
        data: {
          user: {
            id: data.user.id,
            email: data.user.email,
            user_metadata: data.user?.user_metadata || {},
          },
          session: {
            access_token: data.session.access_token,
            refresh_token: data.session.refresh_token,
            expires_in: data.session.expires_in,
          },
        },
      };
    } catch (error: any) {
      const isNetworkError =
        error?.code === 'UND_ERR_CONNECT_TIMEOUT' ||
        error?.code === 'TIMEOUT' ||
        error?.cause?.code === 'UND_ERR_CONNECT_TIMEOUT' ||
        error?.cause?.code === 'EAI_AGAIN' ||
        error?.cause?.code === 'ENOTFOUND' ||
        error?.message?.includes('timeout') ||
        error?.message?.includes('fetch failed') ||
        error?.message?.includes('getaddrinfo') ||
        error?.name === 'AbortError' ||
        error?.cause?.syscall === 'getaddrinfo';

      if (isNetworkError) {
        throw new HttpException(
          {
            statusCode: 503,
            message: 'Unable to connect to authentication service. Please check your internet connection and try again.',
            error: 'Service Unavailable',
          },
          HttpStatus.SERVICE_UNAVAILABLE,
        );
      }

      if (error instanceof UnauthorizedException) {
        throw error;
      }
      console.error('[AUTH SERVICE] Sign in error:', error);
      throw new UnauthorizedException(
        error?.message || 'Sign in failed',
      );
    }
  }

  async getMe(data: any): Promise<AuthResponseDto> {
    try {
      const userId = data.user?.userId || data.user?.id;
      const userEmail = data.user?.email;

      if (!userId || !userEmail) {
        throw new UnauthorizedException('User not authenticated');
      }

      return {
        success: true,
        data: {
          user: {
            id: userId,
            email: userEmail,
            user_metadata: {
              ...(data.user.user_metadata || {}),
              betaData: data.betaData,
            },
          },
        },
      };
    } catch (error) {
      if (error instanceof UnauthorizedException) {
        throw error;
      }
      console.error('[AUTH SERVICE] getMe error:', error);
      throw new UnauthorizedException('Failed to get user profile');
    }
  }

  async refreshToken(refreshToken: string): Promise<AuthResponseDto> {
    try {
      const supabase = this.supabaseService.getClient();

      const { data, error } = await supabase.auth.refreshSession({
        refresh_token: refreshToken,
      });

      if (error || !data.session || !data.user?.id || !data.user?.email) {
        throw new UnauthorizedException('Invalid refresh token');
      }

      return {
        success: true,
        message: 'Token refreshed successfully',
        data: {
          user: {
            id: data.user.id,
            email: data.user.email,
            user_metadata: data.user?.user_metadata || {},
          },
          session: {
            access_token: data.session.access_token,
            refresh_token: data.session.refresh_token,
            expires_in: data.session.expires_in,
          },
        },
      };
    } catch (error) {
      throw new UnauthorizedException(
        error instanceof UnauthorizedException
          ? error.message
          : 'Token refresh failed',
      );
    }
  }

  async signOut(authHeader?: string): Promise<AuthResponseDto> {
    try {
      const supabase = this.supabaseService.getClient();

      const { error } = await supabase.auth.signOut();

      if (error) {
        throw new BadRequestException(error.message || 'Sign out failed');
      }

      return {
        success: true,
        message: 'Sign out successful',
      };
    } catch (error) {
      throw new BadRequestException(
        error instanceof BadRequestException
          ? error.message
          : 'Sign out failed',
      );
    }
  }

  async exchangeCodeForSession(code: string): Promise<AuthResponseDto> {
    try {
      const supabase = this.supabaseService.getClient();

      const { data, error } = await supabase.auth.exchangeCodeForSession(code);

      if (error || !data.session || !data.user) {
        throw new BadRequestException(
          error?.message || 'Failed to exchange code for session',
        );
      }

      return {
        success: true,
        message: 'Session established',
        data: {
          user: {
            id: data.user.id || '',
            email: data.user.email || '',
            user_metadata: data.user?.user_metadata || {},
          },
          session: {
            access_token: data.session.access_token,
            refresh_token: data.session.refresh_token,
            expires_in: data.session.expires_in,
          },
        },
      };
    } catch (error) {
      console.error('[AUTH SERVICE] Code exchange failed:', error);
      throw new BadRequestException(
        error instanceof BadRequestException
          ? error.message
          : 'Code exchange failed',
      );
    }
  }

  async checkEmailExists(email: string): Promise<{ exists: boolean }> {
    const service = this.supabaseService.getServiceClient();

    // Use service role to query auth.users directly via SQL function
    const { data, error } = await service.rpc('check_email_exists', {
      lookup_email: email,
    });

    if (!error && typeof data === 'boolean') {
      return { exists: data };
    }

    // Fallback: check public.users table
    if (error) {
      console.warn('[AUTH SERVICE] check_email_exists RPC failed:', error.message);
    }
    const { data: publicUser } = await service
      .from('users')
      .select('id')
      .eq('email', email)
      .maybeSingle();
    return { exists: !!publicUser };
  }

  async syncFullNameToPayoutLines(userId: string, fullName: string): Promise<void> {
    const service = this.supabaseService.getServiceClient();

    // Persist full_name to users so backfills (e.g. payout modal) show the current profile name
    const { error: userError } = await service
      .from('users')
      .update({ full_name: fullName })
      .eq('id', userId);

    if (userError) {
      console.warn('[AUTH SERVICE] Failed to sync full_name to users:', userError.message);
    }

    const { error: payoutError } = await service
      .from('payout_lines')
      .update({ freelancer_name: fullName })
      .eq('freelancer_user_id', userId);

    if (payoutError) {
      console.warn('[AUTH SERVICE] Failed to sync full_name to payout_lines:', payoutError.message);
    }
  }
}