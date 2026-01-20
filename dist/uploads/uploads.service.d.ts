import { SupabaseService } from '../supabase/supabase.service';
import { B2Service } from '../storage/b2.service';
export declare class UploadsService {
    private supabaseService;
    private b2Service;
    constructor(supabaseService: SupabaseService, b2Service: B2Service);
    uploadAvatar(userId: string, file: any): Promise<{
        success: boolean;
        url: string;
        key: string;
    }>;
}
//# sourceMappingURL=uploads.service.d.ts.map