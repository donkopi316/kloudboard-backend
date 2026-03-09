import {
  Injectable,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';

interface AccessCacheEntry {
  result: { isOwner: boolean; isMember: boolean };
  expiry: number;
}

@Injectable()
export class ChatAccessService {
  private accessCache = new Map<string, AccessCacheEntry>();
  private readonly ACCESS_CACHE_TTL_MS = 60_000; // 60 seconds

  constructor(private supabaseService: SupabaseService) { }

  async verifyProjectAccess(
    projectId: string,
    userId: string,
  ): Promise<{ isOwner: boolean; isMember: boolean }> {
    const cacheKey = `${projectId}:${userId}`;
    const cached = this.accessCache.get(cacheKey);
    
    if (cached && Date.now() < cached.expiry) {
      return cached.result;
    }

    const supabase = this.supabaseService.getServiceClient();

    const { data: project } = await supabase
      .from('projects')
      .select('user_id')
      .eq('id', projectId)
      .maybeSingle();

    if (!project) {
      throw new NotFoundException('Project not found');
    }

    const isOwner = project.user_id === userId;

    if (isOwner) {
      const result = { isOwner: true, isMember: true };
      this.accessCache.set(cacheKey, {
        result,
        expiry: Date.now() + this.ACCESS_CACHE_TTL_MS,
      });
      return result;
    }

    const { data: member } = await supabase
      .from('project_members')
      .select('id')
      .eq('project_id', projectId)
      .eq('user_id', userId)
      .maybeSingle();

    if (!member) {
      throw new ForbiddenException('You do not have access to this project');
    }

    const result = { isOwner: false, isMember: true };
    this.accessCache.set(cacheKey, {
      result,
      expiry: Date.now() + this.ACCESS_CACHE_TTL_MS,
    });
    return result;
  }

  clearAccessCache(projectId?: string, userId?: string): void {
    if (projectId && userId) {
      this.accessCache.delete(`${projectId}:${userId}`);
    } else if (projectId) {
      for (const key of this.accessCache.keys()) {
        if (key.startsWith(`${projectId}:`)) {
          this.accessCache.delete(key);
        }
      }
    } else {
      this.accessCache.clear();
    }
  }
}
