import {
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
  ServiceUnavailableException,
  InternalServerErrorException,
} from '@nestjs/common';
import { SupabaseService } from '../../supabase/supabase.service';

interface CachedUser {
  user: any;
  expiresAt: number;
}

@Injectable()
export class SupabaseAuthGuard implements CanActivate {
  private userCache = new Map<string, CachedUser>();
  private readonly CACHE_TTL = 30000; // 30 seconds

  constructor(private supabaseService: SupabaseService) { }

  private getCachedUser(token: string): any | null {
    const cached = this.userCache.get(token);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.user;
    }
    if (cached) {
      this.userCache.delete(token);
    }
    return null;
  }

  private setCachedUser(token: string, user: any): void {
    this.userCache.set(token, {
      user,
      expiresAt: Date.now() + this.CACHE_TTL,
    });
  }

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

    // Check cache first
    const cachedUser = this.getCachedUser(token);
    if (cachedUser) {
      request.user = {
        ...cachedUser,
        userId: cachedUser.id,
        email: cachedUser.email,
      };
      return true;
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

        // Cache the user
        this.setCachedUser(token, user);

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

        if (isNetworkError) {
          throw new ServiceUnavailableException('Authentication service temporarily unavailable');
        }

        if (process.env.NODE_ENV === 'development') {
          console.warn(
            `[SupabaseAuthGuard] Non-network auth error (attempt ${attempt + 1}/${maxRetries + 1}):`,
            error?.message || error,
          );
        }

        throw new InternalServerErrorException('Authentication failed: Unable to verify token');
      }
    }

    throw new InternalServerErrorException('Authentication failed');
  }
}
