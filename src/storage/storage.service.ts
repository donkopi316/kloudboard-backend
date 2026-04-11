import { Injectable } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';

const GB = 1024 * 1024 * 1024;

const FREE_STORAGE_LIMIT = 10 * GB;       // 10 GB total for free plan
const PRO_STORAGE_PER_SEAT = 50 * GB;     // 50 GB per seat on PRO

const EXTRA_STORAGE_PACK = 1024 * 1024 * 1024 * 1024;

export interface StorageQuota {
  limit: number;
  used: number;
  remaining: number;
  percentUsed: number;
  isBlocked: boolean;
  breakdown: {
    fromOwner: number;
    fromMembers: number;
    fromExtraPacks: number;
  };
  extraPacks: number;
}

export interface TeamCounts {
  owners: number;
  members: number;
  guests: number;
}

@Injectable()
export class StorageService {
  constructor(private readonly supabaseService: SupabaseService) { }


  async getStorageQuota(
    projectId: string,
    userId: string,
    accessToken?: string,
  ): Promise<{ quota: StorageQuota; teamCounts: TeamCounts }> {
    try {
      const supabase = accessToken
        ? await this.supabaseService.getAuthenticatedClient(accessToken)
        : this.supabaseService.getClient();

      const { data: members, error: membersError } = await supabase
        .from('project_members')
        .select('role, role_tier')
        .eq('project_id', projectId);

      if (membersError) {
        return this.getDefaultQuota();
      }

      const teamCounts: TeamCounts = {
        owners: 0,
        members: 0,
        guests: 0,
      };

      (members || []).forEach((member: any) => {
        const role = member.role_tier || member.role || 'guest';
        if (role === 'owner' || role === 'Owner') {
          teamCounts.owners++;
        } else if (role === 'member' || role === 'Member') {
          teamCounts.members++;
        } else {
          teamCounts.guests++;
        }
      });

      if (teamCounts.owners === 0 && teamCounts.members === 0) {
        teamCounts.owners = 1;
      }

      // Check if project owner has PRO subscription
      const serviceClient = this.supabaseService.getServiceClient();
      const { data: project } = await serviceClient
        .from('projects')
        .select('user_id')
        .eq('id', projectId)
        .maybeSingle();

      let isPro = false;
      let seatCount = 0;
      if (project?.user_id) {
        const { data: owner } = await serviceClient
          .from('users')
          .select('subscription_status, seat_count')
          .eq('id', project.user_id)
          .maybeSingle();

        isPro = owner?.subscription_status === 'active';
        seatCount = owner?.seat_count ?? 0;
      }

      let usedBytes = 0;
      try {
        const { data: files, error: filesError } = await supabase
          .from('drive_files')
          .select('size')
          .eq('project_id', projectId);

        if (!filesError && files) {
          usedBytes = files.reduce((total: number, file: any) => {
            return total + (file.size || 0);
          }, 0);
        }
      } catch (filesErr: any) {
      }

      // Get storage add-on tier from the project owner's user record (set by Stripe webhook)
      let extraPacks = 0;
      if (project?.user_id) {
        const { data: ownerStorage } = await serviceClient
          .from('users')
          .select('storage_tier')
          .eq('id', project.user_id)
          .maybeSingle();

        if (ownerStorage?.storage_tier) {
          const tierMatch = ownerStorage.storage_tier.match(/^(\d+)tb$/);
          if (tierMatch) {
            extraPacks = parseInt(tierMatch[1], 10);
          }
        }
      }

      const baseStorage = isPro
        ? FREE_STORAGE_LIMIT + Math.max(seatCount, 1) * PRO_STORAGE_PER_SEAT
        : FREE_STORAGE_LIMIT;
      const fromOwner = isPro ? 0 : baseStorage; // for breakdown display
      const fromMembers = isPro ? baseStorage : 0;
      const fromExtraPacks = extraPacks * EXTRA_STORAGE_PACK;

      const limit = baseStorage + fromExtraPacks;
      const remaining = Math.max(0, limit - usedBytes);
      const percentUsed = limit > 0 ? Math.min(100, (usedBytes / limit) * 100) : 0;

      const quota: StorageQuota = {
        limit,
        used: usedBytes,
        remaining,
        percentUsed,
        isBlocked: usedBytes >= limit,
        breakdown: {
          fromOwner,
          fromMembers,
          fromExtraPacks,
        },
        extraPacks,
      };

      return { quota, teamCounts };
    } catch {
      return this.getDefaultQuota();
    }
  }


  private getDefaultQuota(): { quota: StorageQuota; teamCounts: TeamCounts } {
    const defaultLimit = 10 * 1024 * 1024 * 1024;
    return {
      quota: {
        limit: defaultLimit,
        used: 0,
        remaining: defaultLimit,
        percentUsed: 0,
        isBlocked: false,
        breakdown: {
          fromOwner: defaultLimit,
          fromMembers: 0,
          fromExtraPacks: 0,
        },
        extraPacks: 0,
      },
      teamCounts: {
        owners: 1,
        members: 0,
        guests: 0,
      },
    };
  }
}
