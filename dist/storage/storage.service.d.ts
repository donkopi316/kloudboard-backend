import { SupabaseService } from '../supabase/supabase.service';
export interface StorageQuota {
    limit: number;
    used: number;
    remaining: number;
    percentUsed: number;
    isBlocked: boolean;
    breakdown: {
        fromOwner: number;
        fromAdmins: number;
        fromFreelancers: number;
        fromExtraPacks: number;
    };
    extraPacks: number;
}
export interface TeamCounts {
    owners: number;
    admins: number;
    freelancers: number;
    guests: number;
}
export declare class StorageService {
    private readonly supabaseService;
    constructor(supabaseService: SupabaseService);
    getStorageQuota(projectId: string, userId: string, accessToken?: string): Promise<{
        quota: StorageQuota;
        teamCounts: TeamCounts;
    }>;
    private getDefaultQuota;
}
//# sourceMappingURL=storage.service.d.ts.map