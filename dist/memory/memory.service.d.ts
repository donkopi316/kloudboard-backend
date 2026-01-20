import { SupabaseService } from '../supabase/supabase.service';
export declare class MemoryService {
    private supabaseService;
    constructor(supabaseService: SupabaseService);
    getActiveMemories(userId: string, accessToken?: string): Promise<{
        memories: any[];
    }>;
    getPendingMemories(userId: string, accessToken?: string): Promise<{
        memories: any[];
    }>;
    deleteMemory(memoryId: string, userId: string, accessToken?: string): Promise<{
        success: boolean;
    }>;
    approveMemory(memoryId: string, userId: string, accessToken?: string): Promise<{
        success: boolean;
    }>;
    rejectMemory(memoryId: string, userId: string, accessToken?: string): Promise<{
        success: boolean;
    }>;
    approveAllMemories(projectId: string, userId: string, accessToken?: string): Promise<{
        success: boolean;
        approved: number;
    }>;
    private verifyProjectAccess;
}
//# sourceMappingURL=memory.service.d.ts.map