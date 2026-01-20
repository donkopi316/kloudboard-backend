import {
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';
import { SupabaseService } from '../../supabase/supabase.service';

@Injectable()
export class SupabaseAuthGuard implements CanActivate {
  constructor(private supabaseService: SupabaseService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const authHeader = request.headers?.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedException('No authorization token provided');
    }

    const token = authHeader.replace('Bearer ', '').trim();

    if (!token) {
      throw new UnauthorizedException('Invalid authorization token');
    }

    const maxRetries = 2;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const supabase = await this.supabaseService.getAuthenticatedClient(token);
        
        const getUserPromise = supabase.auth.getUser(token);
        const timeoutPromise = new Promise<never>((_, reject) => {
          setTimeout(() => reject(new Error('Authentication timeout')), 45000);
        });

        const result = await Promise.race([
          getUserPromise,
          timeoutPromise,
        ]);

        const { data: { user }, error } = result;

        if (error || !user) {
          throw new UnauthorizedException('Invalid or expired token');
        }

        request.user = {
          ...user,
          userId: user.id,
          email: user.email,
        };

        return true;
      } catch (error: any) {
        if (error instanceof UnauthorizedException) {
          throw error;
        }
        
        const isNetworkError = 
          error?.message?.includes('timeout') ||
          error?.message?.includes('fetch failed') ||
          error?.message?.includes('Authentication timeout') ||
          error?.message?.includes('getaddrinfo') ||
          error?.code === 'UND_ERR_CONNECT_TIMEOUT' ||
          error?.code === 'TIMEOUT' ||
          error?.cause?.code === 'UND_ERR_CONNECT_TIMEOUT' ||
          error?.cause?.code === 'EAI_AGAIN' ||
          error?.cause?.code === 'ENOTFOUND' ||
          error?.cause?.syscall === 'getaddrinfo';

        if (attempt < maxRetries && isNetworkError) {
          await new Promise(resolve => setTimeout(resolve, 2000 * Math.pow(2, attempt)));
          continue;
        }

        if (!isNetworkError && process.env.NODE_ENV === 'development') {
          console.warn(`[SupabaseAuthGuard] Non-network auth error (attempt ${attempt + 1}/${maxRetries + 1}):`, error?.message || error);
        }
        throw new UnauthorizedException('Authentication failed: Unable to verify token');
      }
    }

    throw new UnauthorizedException('Authentication failed');
  }
}
