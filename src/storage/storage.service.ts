import { Injectable } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';

const STORAGE_PER_ROLE = {
  owner: 10 * 1024 * 1024 * 1024,
  member: 10 * 1024 * 1024 * 1024,
  guest: 0,
} as const;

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

      let extraPacks = 0;
      try {
        const { data: packs, error: packsError } = await supabase
          .from('storage_packs')
          .select('count')
          .eq('project_id', projectId)
          .single();

        if (!packsError && packs) {
          extraPacks = packs.count || 0;
        }
      } catch (packsErr: any) {
        extraPacks = 0;
      }

      const fromOwner = teamCounts.owners * STORAGE_PER_ROLE.owner;
      const fromMembers = teamCounts.members * STORAGE_PER_ROLE.member;
      const fromExtraPacks = extraPacks * EXTRA_STORAGE_PACK;

      const limit = fromOwner + fromMembers + fromExtraPacks;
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
